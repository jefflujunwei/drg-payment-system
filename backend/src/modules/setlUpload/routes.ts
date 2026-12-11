import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { getDb, fromJson, toJson, nowStr } from '../../db/adapter';
import { requireAuth, recordAuditLog } from '../../middleware/authMiddleware';
import {
  nhsaSignIn,
  nhsaUploadSetlList,
  nhsaUpdateSetlStatus,
  nhsaQuerySetlResult,
} from '../../engines/mockNhsaGateway';
import { generateSetlListPdfBuffer } from '../../engines/docGenerator';

const router = Router();

// ============================================================================
// 一、医保上报管理 (Items 52–59)
// ============================================================================

// Items 52, 53: 清单上传可视化界面 + 多条件搜索（姓名/住院号/病案号/医生/主诊断/主手术）
router.get('/list', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const {
      uploadStatus,
      campusCode,
      psnName,
      iptNo,
      medcasno,
      doctorName,
      mainDiag,
      mainOper,
      keyword,
      page = 1,
      pageSize = 20,
    } = req.query;

    let sql = `SELECT sl.*, c.ipt_otp_no, c.main_diag_code, c.main_diag_name, c.main_oper_code, c.main_oper_name, c.adm_time, c.dscg_time, camp.name AS campus_name
      FROM setl_list sl
      JOIN case_record c ON sl.case_id = c.id
      LEFT JOIN sys_campus camp ON sl.campus_code = camp.code
      WHERE 1=1`;
    const params: any[] = [];
    if (uploadStatus && uploadStatus !== 'all') { sql += ' AND sl.upload_status = ?'; params.push(String(uploadStatus)); }
    if (campusCode && campusCode !== 'all') { sql += ' AND sl.campus_code = ?'; params.push(String(campusCode)); }
    if (psnName) { sql += ' AND sl.psn_name LIKE ?'; params.push(`%${psnName}%`); }
    if (iptNo) { sql += ' AND c.ipt_otp_no LIKE ?'; params.push(`%${iptNo}%`); }
    if (medcasno) { sql += ' AND sl.medcasno LIKE ?'; params.push(`%${medcasno}%`); }
    if (doctorName) { sql += ' AND sl.doctor_name LIKE ?'; params.push(`%${doctorName}%`); }
    if (mainDiag) { sql += ' AND (c.main_diag_code LIKE ? OR c.main_diag_name LIKE ?)'; params.push(`%${mainDiag}%`, `%${mainDiag}%`); }
    if (mainOper) { sql += ' AND (c.main_oper_code LIKE ? OR c.main_oper_name LIKE ?)'; params.push(`%${mainOper}%`, `%${mainOper}%`); }
    if (keyword) {
      sql += ' AND (sl.psn_name LIKE ? OR sl.medcasno LIKE ? OR c.ipt_otp_no LIKE ? OR sl.doctor_name LIKE ? OR c.main_diag_name LIKE ? OR c.main_oper_name LIKE ?)';
      const kw = `%${keyword}%`;
      params.push(kw, kw, kw, kw, kw, kw);
    }
    sql += ' ORDER BY sl.updated_at DESC';

    const all = await db.query<any>(sql, params);
    const p = Math.max(1, Number(page));
    const ps = Math.min(200, Math.max(1, Number(pageSize)));
    const statusCounts = await db.query<any>('SELECT upload_status, COUNT(*) AS cnt FROM setl_list GROUP BY upload_status');
    const summary: Record<string, number> = { not_uploaded: 0, uploaded: 0, failed: 0, revoked: 0 };
    for (const s of statusCounts) summary[s.upload_status] = Number(s.cnt);

    res.json({ code: 200, data: { summary, list: all.slice((p - 1) * ps, p * ps), total: all.length, page: p, pageSize: ps } });
  } catch (err) {
    next(err);
  }
});

// Item 54: 手动上报、批量一键上报、失败清单手动重报
router.post('/upload', requireAuth, async (req, res, next) => {
  try {
    const { ids = [], uploadMode = 'batch', forceFail = false } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({ code: 400, msg: '请选择需要上报的结算清单' });
      return;
    }
    const results = [];
    for (const id of ids) {
      const r = await nhsaUploadSetlList(String(id), uploadMode, req.user!.realName, Boolean(forceFail));
      results.push(r);
    }
    const okCnt = results.filter((r) => r.status === 'success').length;
    const failCnt = results.length - okCnt;
    await recordAuditLog(req, 'setl_upload', 'upload_batch', null, { count: ids.length, okCnt, failCnt });
    res.json({
      code: 200,
      msg: `上报完成：成功 ${okCnt} 份，失败 ${failCnt} 份`,
      data: { successCount: okCnt, failCount: failCnt, results },
    });
  } catch (err) {
    next(err);
  }
});

// Item 54: 定时自动上报配置与立即触发
router.get('/schedule', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const row = await db.queryOne<any>('SELECT config_value_json FROM sys_kv_config WHERE config_key = ?', ['setl_upload_schedule']);
    res.json({ code: 200, data: fromJson(row?.config_value_json, { enabled: true, intervalMinutes: 60 }) });
  } catch (err) {
    next(err);
  }
});

router.put('/schedule', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const cfg = req.body || {};
    await db.execute('UPDATE sys_kv_config SET config_value_json = ?, updated_at = ? WHERE config_key = ?', [toJson(cfg), nowStr(), 'setl_upload_schedule']);
    res.json({ code: 200, msg: '定时自动上报策略已保存' });
  } catch (err) {
    next(err);
  }
});

router.post('/schedule/trigger-now', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const ready = await db.query<any>("SELECT id FROM setl_list WHERE audit_status = 'approved' AND upload_status = 'not_uploaded' LIMIT 10");
    const results = [];
    for (const r of ready) {
      results.push(await nhsaUploadSetlList(r.id, 'auto', '定时自动上报服务'));
    }
    const row = await db.queryOne<any>('SELECT config_value_json FROM sys_kv_config WHERE config_key = ?', ['setl_upload_schedule']);
    const cur = fromJson<any>(row?.config_value_json, {});
    cur.lastRunAt = nowStr();
    await db.execute('UPDATE sys_kv_config SET config_value_json = ?, updated_at = ? WHERE config_key = ?', [toJson(cur), nowStr(), 'setl_upload_schedule']);
    res.json({ code: 200, msg: `定时上报执行完毕，共处理 ${results.length} 份已终审清单`, data: { processed: results.length, results } });
  } catch (err) {
    next(err);
  }
});

// Item 55: 未上传清单批量退回至指定审核流程
router.post('/batch-reject', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { ids = [], targetNodeSeq = 1, reason = '上报前核验发现缺漏，退回重审' } = req.body || {};
    const node = await db.queryOne<any>('SELECT * FROM setl_workflow_node WHERE seq_no = ?', [Number(targetNodeSeq)]);
    const now = nowStr();
    let affected = 0;
    for (const id of ids as string[]) {
      const resExec = await db.execute(
        `UPDATE setl_list SET audit_status = 'rejected', current_node_seq = ?, current_node_name = ?, assignee_code = ?, assignee_name = ?, updated_at = ? WHERE id = ? AND upload_status != 'uploaded'`,
        [node?.seq_no || 1, node?.node_name || '病案编码初审', node?.assignee_code || 'coder_zhang', node?.assignee_name || '病案室张编码员', now, id]
      );
      affected += resExec.affectedRows;
      await db.execute(
        `INSERT INTO setl_list_snapshot (id,setl_list_id,version_no,node_name,operator_name,action_type,remark,snapshot_json,created_at) VALUES (?,?,99,'上报前退回',?,'reject',?,?,?)`,
        [`SNAP_${uuid().slice(0, 8)}`, id, req.user!.realName, reason, toJson({ targetNodeSeq }), now]
      );
    }
    res.json({ code: 200, msg: `已批量退回 ${affected} 份未上传清单至「${node?.node_name || '病案编码初审'}」` });
  } catch (err) {
    next(err);
  }
});

// Item 56: 已上报清单撤销重报
router.post('/revoke-reupload', requireAuth, async (req, res, next) => {
  try {
    const { setlListId, reuploadImmediately = true } = req.body || {};
    if (!setlListId) {
      res.status(400).json({ code: 400, msg: '缺少结算清单ID' });
      return;
    }
    const revokeRes = await nhsaUpdateSetlStatus(String(setlListId), 'revoke', req.user!.realName);
    let uploadRes = null;
    if (reuploadImmediately) {
      uploadRes = await nhsaUploadSetlList(String(setlListId), 'retry', req.user!.realName);
    }
    res.json({
      code: 200,
      msg: reuploadImmediately ? '已完成局端撤销并重新上报成功' : '已完成局端撤销提交',
      data: { revokeRes, uploadRes },
    });
  } catch (err) {
    next(err);
  }
});

// Item 57: 上报日志
router.get('/logs', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { status, apiType, campusCode, limit = 100 } = req.query;
    let sql = 'SELECT * FROM nhsa_upload_log WHERE 1=1';
    const params: any[] = [];
    if (status && status !== 'all') { sql += ' AND status = ?'; params.push(String(status)); }
    if (apiType && apiType !== 'all') { sql += ' AND api_type = ?'; params.push(String(apiType)); }
    if (campusCode && campusCode !== 'all') { sql += ' AND campus_code = ?'; params.push(String(campusCode)); }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    params.push(Math.min(300, Number(limit)));
    const rows = await db.query<any>(sql, params);
    res.json({
      code: 200,
      data: rows.map((r) => ({
        ...r,
        reqPayload: fromJson(r.req_payload_json, {}),
        respPayload: fromJson(r.resp_payload_json, {}),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Item 58: 上报统计（自定义时间范围内上报的结算清单及对应诊断统计）
router.get('/stats', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { startDate = '2026-01-01', endDate = '2026-12-31' } = req.query;
    const byStatus = await db.query<any>(
      `SELECT upload_status, COUNT(*) AS count, ROUND(SUM(total_fee),2) AS totalFee FROM setl_list WHERE created_at >= ? AND created_at <= ? GROUP BY upload_status`,
      [String(startDate), `${endDate} 23:59:59`]
    );
    const byCampus = await db.query<any>(
      `SELECT sl.campus_code, camp.name AS campus_name, COUNT(*) AS total, SUM(CASE WHEN sl.upload_status = 'uploaded' THEN 1 ELSE 0 END) AS uploaded, SUM(CASE WHEN sl.upload_status = 'failed' THEN 1 ELSE 0 END) AS failed FROM setl_list sl LEFT JOIN sys_campus camp ON sl.campus_code = camp.code GROUP BY sl.campus_code, camp.name`
    );
    const byDiag = await db.query<any>(
      `SELECT c.main_diag_code, c.main_diag_name, COUNT(*) AS uploadedCount, ROUND(SUM(sl.total_fee),2) AS totalFee
       FROM setl_list sl JOIN case_record c ON sl.case_id = c.id
       WHERE sl.upload_status = 'uploaded' AND sl.created_at >= ? AND sl.created_at <= ?
       GROUP BY c.main_diag_code, c.main_diag_name ORDER BY uploadedCount DESC LIMIT 15`,
      [String(startDate), `${endDate} 23:59:59`]
    );
    res.json({ code: 200, data: { startDate, endDate, byStatus, byCampus, byDiag } });
  } catch (err) {
    next(err);
  }
});

// Item 59: 清单预览 & PDF 导出（默认模板 & 紧凑模板）
async function loadSetlPreviewDetail(id: string) {
  const db = getDb();
  const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [id]);
  if (!sl) return null;
  const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [sl.case_id]);
  const campus = await db.queryOne<any>('SELECT * FROM sys_campus WHERE code = ?', [sl.campus_code]);
  const diags = await db.query<any>("SELECT * FROM case_diag WHERE case_id = ? AND source_doc = 'setl' ORDER BY sort_no ASC", [sl.case_id]);
  const opers = await db.query<any>("SELECT * FROM case_oper WHERE case_id = ? AND source_doc = 'setl' ORDER BY sort_no ASC", [sl.case_id]);
  const fees = await db.query<any>('SELECT * FROM case_fee_item WHERE case_id = ?', [sl.case_id]);
  return { setlList: sl, caseRecord: c, campus, diags, opers, fees };
}

router.get('/:id/preview', requireAuth, async (req, res, next) => {
  try {
    const detail = await loadSetlPreviewDetail(String(req.params.id));
    if (!detail) {
      res.status(404).json({ code: 404, msg: '结算清单不存在' });
      return;
    }
    res.json({ code: 200, data: detail });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/pdf', requireAuth, async (req, res, next) => {
  try {
    const template = String(req.query.template || 'default') === 'compact' ? 'compact' : 'default';
    const detail = await loadSetlPreviewDetail(String(req.params.id));
    if (!detail) {
      res.status(404).json({ code: 404, msg: '结算清单不存在' });
      return;
    }
    const buf = await generateSetlListPdfBuffer(detail, template);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="setl-${detail.setlList.setl_id}-${template}.pdf"`);
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 二、医保结算清单上报接口（60–64）
// ============================================================================
router.post('/gateway/sign-in', requireAuth, async (req, res, next) => {
  try {
    const campusCode = String(req.body?.campusCode || 'YANGPU');
    const result = await nhsaSignIn(campusCode, req.user!.realName);
    res.json({ code: 200, msg: '医保局端加密签到身份验证成功', data: result });
  } catch (err) {
    next(err);
  }
});

router.post('/gateway/upload', requireAuth, async (req, res, next) => {
  try {
    const { setlListId, forceFail = false } = req.body || {};
    const result = await nhsaUploadSetlList(String(setlListId), 'manual', req.user!.realName, Boolean(forceFail));
    res.json({ code: 200, msg: result.status === 'success' ? '局端信息上传接口调用成功' : `局端返回失败：${result.failReason}`, data: result });
  } catch (err) {
    next(err);
  }
});

router.post('/gateway/update-status', requireAuth, async (req, res, next) => {
  try {
    const { setlListId, action = 'revoke' } = req.body || {};
    const result = await nhsaUpdateSetlStatus(String(setlListId), action === 'submit' ? 'submit' : 'revoke', req.user!.realName);
    res.json({ code: 200, msg: '局端状态修改接口调用成功', data: result });
  } catch (err) {
    next(err);
  }
});

router.post('/gateway/query', requireAuth, async (req, res, next) => {
  try {
    const { setlListId } = req.body || {};
    const result = await nhsaQuerySetlResult(String(setlListId), req.user!.realName);
    res.json({ code: 200, msg: '局端信息查询接口调用成功', data: result });
  } catch (err) {
    next(err);
  }
});

// Item 64: 多院区上报配置（杨浦院区 / 嘉定院区）
router.get('/configs', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    res.json({ code: 200, data: await db.query<any>('SELECT * FROM nhsa_upload_config ORDER BY campus_code ASC') });
  } catch (err) {
    next(err);
  }
});

router.post('/configs', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { campus_code, campus_name, fixmedins_code, fixmedins_name, med_region_code, med_region_name, gateway_url = 'https://nhsa-mock.shanghai.yb.local/fsi/api/v2/setl', encrypt_mode = 'SM2_SM4', app_key = 'AK_CUSTOM', sla_days = 10 } = req.body || {};
    const id = `NUC_${uuid().slice(0, 6).toUpperCase()}`;
    await db.execute(
      `INSERT INTO nhsa_upload_config (id,campus_code,campus_name,fixmedins_code,fixmedins_name,med_region_code,med_region_name,gateway_url,encrypt_mode,app_key,sign_token,sign_expire_at,sla_days,enabled,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,NULL,NULL,?,1,?)`,
      [id, campus_code, campus_name, fixmedins_code, fixmedins_name, med_region_code, med_region_name, gateway_url, encrypt_mode, app_key, sla_days, nowStr()]
    );
    res.json({ code: 200, msg: '院区上报参数已新增', data: { id } });
  } catch (err) {
    next(err);
  }
});

router.put('/configs/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { fixmedins_code, fixmedins_name, med_region_code, med_region_name, gateway_url, encrypt_mode, app_key, sla_days, enabled } = req.body || {};
    await db.execute(
      `UPDATE nhsa_upload_config SET fixmedins_code = COALESCE(?, fixmedins_code), fixmedins_name = COALESCE(?, fixmedins_name), med_region_code = COALESCE(?, med_region_code), med_region_name = COALESCE(?, med_region_name), gateway_url = COALESCE(?, gateway_url), encrypt_mode = COALESCE(?, encrypt_mode), app_key = COALESCE(?, app_key), sla_days = COALESCE(?, sla_days), enabled = COALESCE(?, enabled), updated_at = ? WHERE id = ?`,
      [fixmedins_code ?? null, fixmedins_name ?? null, med_region_code ?? null, med_region_name ?? null, gateway_url ?? null, encrypt_mode ?? null, app_key ?? null, sla_days ?? null, enabled ?? null, nowStr(), id]
    );
    res.json({ code: 200, msg: '多院区上报配置已更新' });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 三、医保结算清单上报服务（65–68）
// ============================================================================

// Item 65: 全流程上传服务总览（时限监控与节点看板）
router.get('/service/overview', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const lists = await db.query<any>('SELECT * FROM setl_list');
    const tickets = await db.query<any>('SELECT * FROM nhsa_upload_ticket');
    const total = lists.length || 1;
    const uploaded = lists.filter((l) => l.upload_status === 'uploaded').length;
    const failed = lists.filter((l) => l.upload_status === 'failed').length;
    const pendingUpload = lists.filter((l) => l.audit_status === 'approved' && l.upload_status === 'not_uploaded').length;
    res.json({
      code: 200,
      data: {
        slaDays: 10,
        totalLists: lists.length,
        uploadedCount: uploaded,
        uploadRate: Math.round((uploaded / total) * 10000) / 100,
        pendingUploadCount: pendingUpload,
        failedCount: failed,
        openTickets: tickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length,
        resolvedTickets: tickets.filter((t) => t.status === 'resolved' || t.status === 'closed').length,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Item 66: 问题自动识别与任务分派至服务工程师
router.get('/service/tickets', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const status = req.query.status ? String(req.query.status) : null;
    const rows = status && status !== 'all'
      ? await db.query<any>('SELECT * FROM nhsa_upload_ticket WHERE status = ? ORDER BY created_at DESC', [status])
      : await db.query<any>('SELECT * FROM nhsa_upload_ticket ORDER BY created_at DESC');
    res.json({ code: 200, data: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/service/tickets', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { setlListId, issueType = 'field_missing', issueDesc = '人工发现上传异常需工程师排查', engineerCode = 'engineer_wang', engineerName = '万达驻场王工程师' } = req.body || {};
    const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [setlListId]);
    if (!sl) {
      res.status(404).json({ code: 404, msg: '清单不存在' });
      return;
    }
    const id = `TKT_${uuid().slice(0, 8).toUpperCase()}`;
    const now = nowStr();
    await db.execute(
      `INSERT INTO nhsa_upload_ticket (id,ticket_no,setl_list_id,setl_id,medcasno,psn_name,issue_type,issue_desc,engineer_code,engineer_name,status,resolution_note,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'open',NULL,?,?)`,
      [id, `UTK${Date.now().toString().slice(-8)}`, sl.id, sl.setl_id, sl.medcasno, sl.psn_name, issueType, issueDesc, engineerCode, engineerName, now, now]
    );
    res.json({ code: 200, msg: `异常工单已分派至 ${engineerName}`, data: { id } });
  } catch (err) {
    next(err);
  }
});

router.put('/service/tickets/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { status, engineerCode, engineerName, resolutionNote } = req.body || {};
    await db.execute(
      `UPDATE nhsa_upload_ticket SET status = COALESCE(?, status), engineer_code = COALESCE(?, engineer_code), engineer_name = COALESCE(?, engineer_name), resolution_note = COALESCE(?, resolution_note), updated_at = ? WHERE id = ?`,
      [status ?? null, engineerCode ?? null, engineerName ?? null, resolutionNote ?? null, nowStr(), id]
    );
    res.json({ code: 200, msg: '工单处理进度已更新' });
  } catch (err) {
    next(err);
  }
});

// Item 67: 重新生成与上传服务（自费转医保 / 医保反交易 / 跨月冲销）
router.post('/service/regenerate', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { setlListId, reasonType = 'self_to_yb', remark = '', uploadAfterRegen = true } = req.body || {};
    const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [setlListId]);
    if (!sl) {
      res.status(404).json({ code: 404, msg: '结算清单不存在' });
      return;
    }
    const reasonLabels: Record<string, string> = {
      self_to_yb: '自费转医保重新生成',
      reverse_tx: '医保反交易重新生成',
      cross_month_offset: '跨月冲销重新生成',
    };
    const label = reasonLabels[reasonType] || reasonType;
    const now = nowStr();
    const newVer = Number(sl.solidified_version || 1) + 1;
    await db.execute(
      `UPDATE setl_list SET regen_reason = ?, solidified_version = ?, upload_status = 'not_uploaded', upload_fail_reason = NULL, updated_at = ? WHERE id = ?`,
      [label, newVer, now, setlListId]
    );
    await db.execute(
      `INSERT INTO setl_list_snapshot (id,setl_list_id,version_no,node_name,operator_name,action_type,remark,snapshot_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [`SNAP_${uuid().slice(0, 8)}`, setlListId, newVer, '重新生成服务', req.user!.realName, 'save', `${label}：${remark}`, toJson(sl), now]
    );

    let uploadRes = null;
    if (uploadAfterRegen) {
      uploadRes = await nhsaUploadSetlList(String(setlListId), 'retry', req.user!.realName);
    }
    res.json({
      code: 200,
      msg: `已完成「${label}」${uploadAfterRegen ? '并成功重新上传至医保局' : ''}`,
      data: { setlListId, regenReason: label, version: newVer, uploadRes },
    });
  } catch (err) {
    next(err);
  }
});

// Item 68: 失败清单问题定位、协调处理与补传服务
router.post('/service/retry-failed', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { ids = [], autoFixBeforeRetry = true } = req.body || {};
    const targets = ids.length > 0
      ? ids.map(String)
      : (await db.query<any>("SELECT id FROM setl_list WHERE upload_status = 'failed'")).map((r) => r.id);

    const now = nowStr();
    const results = [];
    for (const id of targets) {
      if (autoFixBeforeRetry) {
        const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [id]);
        if (sl && !sl.drg_code) {
          await db.execute("UPDATE setl_list SET drg_code = 'HJ15', drg_name = '肝胆疾病内科保守治疗，不伴并发症', rw = 0.78, updated_at = ? WHERE id = ?", [now, id]);
        }
      }
      const r = await nhsaUploadSetlList(id, 'retry', req.user!.realName, false);
      results.push(r);
    }

    res.json({
      code: 200,
      msg: `失败清单补传完成：成功 ${results.filter((r) => r.status === 'success').length}/${results.length} 份`,
      data: { processed: results.length, results },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
