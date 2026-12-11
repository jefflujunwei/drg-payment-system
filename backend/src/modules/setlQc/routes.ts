import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { getDb, fromJson, toJson, nowStr } from '../../db/adapter';
import { requireAuth, recordAuditLog } from '../../middleware/authMiddleware';
import { predictDrgGroup, compareSettlementMethods, buildMoreCombosForCase } from '../../engines/drgGrouper';
import { runQcForCase } from '../../engines/qcEngine';
import { generateExcelBuffer, generateSetlListPdfBuffer } from '../../engines/docGenerator';

const router = Router();

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ============================================================================
// 一、清单自动生成（含血液透析患者自动生成）(Item 33)
// ============================================================================
router.post('/generate', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { includeHemodialysis = true } = req.body || {};
    const missingCases = await db.query<any>(
      `SELECT c.* FROM case_record c LEFT JOIN setl_list sl ON sl.case_id = c.id
       WHERE c.year_tag = '2026' AND sl.id IS NULL AND (c.case_stage IN ('discharged','submitted') OR (? = 1 AND c.hemodialysis_flag = 1)) LIMIT 25`,
      [includeHemodialysis ? 1 : 0]
    );

    const firstNode = await db.queryOne<any>('SELECT * FROM setl_workflow_node WHERE enabled = 1 ORDER BY seq_no ASC LIMIT 1');
    const now = nowStr();
    const dueTime = nowStr(new Date(Date.now() + Number(firstNode?.sla_hours || 24) * 3600 * 1000));
    const createdIds: string[] = [];
    let hemoCount = 0;

    for (const c of missingCases) {
      const slId = `SL_${c.setl_id}`;
      const qc = await runQcForCase(c.id, 'setl');
      await db.execute(
        `INSERT INTO setl_list (id,setl_id,case_id,medcasno,psn_name,campus_code,dept_code,dept_name,doctor_code,doctor_name,drg_code,drg_name,rw,total_fee,est_surplus,case_type,clr_way,is_hemodialysis,is_read,is_doubtful,emr_inconsistent,missing_surgery_flag,missing_surgery_hint,audit_status,current_node_seq,current_node_name,assignee_code,assignee_name,due_time,solidified_version,archive_status,upload_status,before_drg_code,before_rw,before_surplus,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,0,0,NULL,'pending',?,?,?,?,?,1,'unarchived','not_uploaded',?,?,?,?,?)`,
        [
          slId, c.setl_id, c.id, c.medcasno, c.psn_name, c.campus_code, c.dscg_dept_code, c.dscg_dept_name,
          c.doctor_code, c.doctor_name, c.drg_code, c.drg_name, c.rw, c.total_fee, c.surplus_amt, c.case_type, c.clr_way,
          c.hemodialysis_flag, qc.majorCount > 0 ? 1 : 0, firstNode?.seq_no || 1, firstNode?.node_name || '病案编码初审',
          firstNode?.assignee_code || 'drg_test', firstNode?.assignee_name || '软测业务测试员', dueTime,
          c.drg_code, c.rw, c.surplus_amt, now, now,
        ]
      );
      createdIds.push(slId);
      if (Number(c.hemodialysis_flag) === 1) hemoCount++;
    }

    await recordAuditLog(req, 'setl_qc', 'auto_generate', null, { generatedCount: createdIds.length, hemoCount });
    res.json({
      code: 200,
      msg: createdIds.length > 0 ? `成功自动生成并质检 ${createdIds.length} 份结算清单（含血液透析 ${hemoCount} 份）` : '当前已出院及血透病例均已生成结算清单，全量质检已完成',
      data: { generatedCount: createdIds.length, hemodialysisCount: hemoCount, createdIds },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 二、清单审核列表（自定义分类、4大审核箱：待审核/审核通过/审核退回/超时未审核、自定义分页与导出）(Items 36–40)
// ============================================================================
async function querySetlLists(query: any) {
  const db = getDb();
  let sql = `SELECT sl.*, c.readm_31days_flag, c.prev_case_id, c.act_ipt_days, c.adm_time, c.dscg_time, c.main_diag_code, c.main_diag_name, c.main_oper_code, c.main_oper_name,
    (SELECT COUNT(*) FROM qc_issue q WHERE q.case_id = sl.case_id AND q.domain = 'setl' AND q.status = 'open') AS qc_issue_count
    FROM setl_list sl JOIN case_record c ON sl.case_id = c.id WHERE 1=1`;
  const params: any[] = [];
  if (query.tab && query.tab !== 'all') {
    sql += ' AND sl.audit_status = ?';
    params.push(String(query.tab));
  }
  if (query.isRead !== undefined && query.isRead !== '' && query.isRead !== 'all') {
    sql += ' AND sl.is_read = ?';
    params.push(Number(query.isRead));
  }
  if (query.readm31 === '1' || query.readm31 === 'true') {
    sql += ' AND c.readm_31days_flag = 1';
  }
  if (query.isDoubtful === '1' || query.isDoubtful === 'true') {
    sql += ' AND sl.is_doubtful = 1';
  }
  if (query.emrInconsistent === '1' || query.emrInconsistent === 'true') {
    sql += ' AND sl.emr_inconsistent = 1';
  }
  if (query.isHemodialysis === '1' || query.isHemodialysis === 'true') {
    sql += ' AND sl.is_hemodialysis = 1';
  }
  if (query.deptCode) {
    sql += ' AND sl.dept_code = ?';
    params.push(String(query.deptCode));
  }
  if (query.keyword) {
    sql += ' AND (sl.psn_name LIKE ? OR sl.medcasno LIKE ? OR sl.setl_id LIKE ? OR sl.drg_code LIKE ?)';
    params.push(`%${query.keyword}%`, `%${query.keyword}%`, `%${query.keyword}%`, `%${query.keyword}%`);
  }
  sql += ' ORDER BY sl.updated_at DESC';
  return db.query<any>(sql, params);
}

router.get('/lists', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const all = await querySetlLists(req.query);
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize || 15)));
    const tabCounts = await db.query<any>('SELECT audit_status, COUNT(*) AS cnt FROM setl_list GROUP BY audit_status');
    const counts: Record<string, number> = { pending: 0, approved: 0, rejected: 0, overdue: 0 };
    for (const tc of tabCounts) counts[tc.audit_status] = Number(tc.cnt);

    res.json({
      code: 200,
      data: {
        counts,
        list: all.slice((page - 1) * pageSize, page * pageSize),
        total: all.length,
        page,
        pageSize,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/lists/export', requireAuth, async (req, res, next) => {
  try {
    const rows = await querySetlLists(req.query);
    const buf = await generateExcelBuffer('医保结算清单导出', [
      { header: '结算ID', key: 'setl_id', width: 16 },
      { header: '病案号', key: 'medcasno', width: 15 },
      { header: '患者姓名', key: 'psn_name', width: 12 },
      { header: '科室', key: 'dept_name', width: 16 },
      { header: '主诊医生', key: 'doctor_name', width: 12 },
      { header: 'DRG组', key: 'drg_code', width: 10 },
      { header: 'RW', key: 'rw', width: 8 },
      { header: '总费用', key: 'total_fee', width: 12 },
      { header: '预计结余', key: 'est_surplus', width: 12 },
      { header: '审核状态', key: 'audit_status', width: 12 },
      { header: '当前审核节点', key: 'current_node_name', width: 14 },
    ], rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="setl-lists-export.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

// Item 34, 41: 清单详情 + 费用分布占比 + 质控规则结果 + 历史固化快照 + 关联上次再入院病例
router.get('/lists/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [id]);
    if (!sl) {
      res.status(404).json({ code: 404, msg: '结算清单不存在' });
      return;
    }
    // Mark as read automatically when viewed
    await db.execute('UPDATE setl_list SET is_read = 1 WHERE id = ?', [id]);

    const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [sl.case_id]);
    const diags = await db.query<any>("SELECT * FROM case_diag WHERE case_id = ? AND source_doc = 'setl' ORDER BY sort_no ASC", [sl.case_id]);
    const opers = await db.query<any>("SELECT * FROM case_oper WHERE case_id = ? AND source_doc = 'setl' ORDER BY sort_no ASC", [sl.case_id]);
    const fees = await db.query<any>('SELECT * FROM case_fee_item WHERE case_id = ?', [sl.case_id]);
    const snapshots = await db.query<any>('SELECT * FROM setl_list_snapshot WHERE setl_list_id = ? ORDER BY version_no DESC', [id]);
    const qc = await runQcForCase(sl.case_id, 'setl');
    const prevCase = c?.prev_case_id ? await db.queryOne<any>('SELECT id, medcasno, adm_time, dscg_time, main_diag_name, drg_code, total_fee FROM case_record WHERE id = ?', [c.prev_case_id]) : null;

    const totalFee = Number(c?.total_fee || sl.total_fee || 1);
    const feeDistribution = [
      { name: '药品费', amount: Number(c?.drug_fee || 0), ratio: round2((Number(c?.drug_fee || 0) / totalFee) * 100) },
      { name: '耗材费', amount: Number(c?.consumable_fee || 0), ratio: round2((Number(c?.consumable_fee || 0) / totalFee) * 100) },
      { name: '检查检验费', amount: Number(c?.exam_lab_fee || 0), ratio: round2((Number(c?.exam_lab_fee || 0) / totalFee) * 100) },
      { name: '医疗服务费', amount: Number(c?.medical_service_fee || 0), ratio: round2((Number(c?.medical_service_fee || 0) / totalFee) * 100) },
      { name: '护理费', amount: Number(c?.nursing_fee || 0), ratio: round2((Number(c?.nursing_fee || 0) / totalFee) * 100) },
      { name: '中医及其他', amount: round2(Number(c?.tcm_fee || 0) + Number(c?.other_fee || 0)), ratio: round2(((Number(c?.tcm_fee || 0) + Number(c?.other_fee || 0)) / totalFee) * 100) },
    ];

    res.json({
      code: 200,
      data: {
        setlList: { ...sl, is_read: 1 },
        caseInfo: c,
        prevReadmCase: prevCase,
        diags,
        opers,
        fees,
        feeDistribution,
        qc,
        snapshots: snapshots.map((s) => ({ ...s, snapshot: fromJson(s.snapshot_json, {}) })),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Update flags (已读/疑问/疑似手术缺漏标记)
router.put('/lists/:id/flags', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { is_read, is_doubtful, missing_surgery_flag, missing_surgery_hint } = req.body || {};
    await db.execute(
      `UPDATE setl_list SET is_read = COALESCE(?, is_read), is_doubtful = COALESCE(?, is_doubtful), missing_surgery_flag = COALESCE(?, missing_surgery_flag), missing_surgery_hint = COALESCE(?, missing_surgery_hint), updated_at = ? WHERE id = ?`,
      [is_read ?? null, is_doubtful ?? null, missing_surgery_flag ?? null, missing_surgery_hint ?? null, nowStr(), id]
    );
    res.json({ code: 200, msg: '清单标记已更新' });
  } catch (err) {
    next(err);
  }
});

// Edit & save settlement list diagnoses/surgeries (Item 37, 39, 40)
router.put('/lists/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { diags = [], opers = [], clr_way, adjust_type = '人工审核调整', remark = '' } = req.body || {};
    const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [id]);
    if (!sl) {
      res.status(404).json({ code: 404, msg: '结算清单不存在' });
      return;
    }
    const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [sl.case_id]);
    const mainDiag = diags.find((d: any) => Number(d.is_main) === 1) || diags[0];
    const drg = await predictDrgGroup({
      mainDiagCode: mainDiag?.diag_code || c.main_diag_code,
      otherDiagCodes: diags.filter((d: any) => d !== mainDiag).map((d: any) => d.diag_code),
      operCodes: opers.map((o: any) => o.oper_code),
      totalFee: Number(sl.total_fee),
      iptDays: Number(c?.act_ipt_days || 7),
    });

    const now = nowStr();
    await db.transaction(async () => {
      if (diags.length > 0) {
        await db.execute("DELETE FROM case_diag WHERE case_id = ? AND source_doc = 'setl'", [sl.case_id]);
        for (let i = 0; i < diags.length; i++) {
          const d = diags[i];
          await db.execute(
            `INSERT INTO case_diag (id,case_id,source_doc,inout_diag_type,diag_type,is_main,sort_no,diag_code,diag_name,adm_cond_type,cc_level) VALUES (?,?,'setl','2','1',?,?,?,?,?,?)`,
            [`CD_${uuid().slice(0, 8)}`, sl.case_id, Number(d.is_main) === 1 || i === 0 ? 1 : 0, i + 1, d.diag_code, d.diag_name || d.diag_code, '1', d.cc_level || 'NONE']
          );
        }
      }
      if (Array.isArray(opers)) {
        await db.execute("DELETE FROM case_oper WHERE case_id = ? AND source_doc = 'setl'", [sl.case_id]);
        for (let i = 0; i < opers.length; i++) {
          const o = opers[i];
          await db.execute(
            `INSERT INTO case_oper (id,case_id,source_doc,is_main,sort_no,oper_code,oper_name,oper_date,anst_way,oper_dr_name,oper_level) VALUES (?,?,'setl',?,?,?,?,?,?,?,?)`,
            [`CO_${uuid().slice(0, 8)}`, sl.case_id, Number(o.is_main) === 1 || i === 0 ? 1 : 0, i + 1, o.oper_code, o.oper_name || o.oper_code, o.oper_date || c.adm_time.slice(0, 10), '1', sl.doctor_name, '三级']
          );
        }
      }
      await db.execute(
        `UPDATE setl_list SET drg_code = ?, drg_name = ?, rw = ?, est_surplus = ?, clr_way = COALESCE(?, clr_way), adjust_type = ?, adjust_summary = ?, updated_at = ? WHERE id = ?`,
        [drg.drgCode, drg.drgName, drg.rw, drg.surplusAmt, clr_way ?? null, adjust_type, remark || `调整后入组 ${drg.drgCode}，预计结余 ¥${drg.surplusAmt}`, now, id]
      );
    });

    res.json({ code: 200, msg: '结算清单已保存并重新质控分组', data: { drg } });
  } catch (err) {
    next(err);
  }
});

// Item 35: 模拟分组/模拟质控（支持地区政策多种结算方式切换）
router.post('/lists/:id/simulate', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { mainDiagCode, otherDiagCodes = [], operCodes = [] } = req.body || {};
    const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [id]);
    if (!sl) {
      res.status(404).json({ code: 404, msg: '结算清单不存在' });
      return;
    }
    const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [sl.case_id]);
    const setlDiags = [
      { diag_code: mainDiagCode, diag_name: mainDiagCode, is_main: 1 },
      ...otherDiagCodes.map((code: string) => ({ diag_code: code, diag_name: code, is_main: 0 })),
    ];
    const setlOpers = operCodes.map((code: string, idx: number) => ({ oper_code: code, oper_name: code, is_main: idx === 0 ? 1 : 0 }));

    const [settlementComparison, qc] = await Promise.all([
      compareSettlementMethods({
        mainDiagCode,
        otherDiagCodes,
        operCodes,
        totalFee: Number(sl.total_fee),
        iptDays: Number(c?.act_ipt_days || 7),
        tcmFee: Number(c?.tcm_fee || 0),
      }),
      runQcForCase(sl.case_id, 'setl', { setlDiags, setlOpers }),
    ]);

    res.json({ code: 200, data: { settlementComparison, qc } });
  } catch (err) {
    next(err);
  }
});

// Item 37: 审核通过（自动分配下一流程节点并固化清单快照）
router.post('/lists/:id/approve', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { remark = '审核通过并固化快照' } = req.body || {};
    const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [id]);
    if (!sl) {
      res.status(404).json({ code: 404, msg: '清单不存在' });
      return;
    }
    const nodes = await db.query<any>('SELECT * FROM setl_workflow_node WHERE enabled = 1 ORDER BY seq_no ASC');
    const nextNode = nodes.find((n) => Number(n.seq_no) > Number(sl.current_node_seq));
    const now = nowStr();
    const newVersion = Number(sl.solidified_version || 0) + 1;

    if (nextNode) {
      await db.execute(
        `UPDATE setl_list SET audit_status = 'pending', current_node_seq = ?, current_node_name = ?, assignee_code = ?, assignee_name = ?, solidified_version = ?, updated_at = ? WHERE id = ?`,
        [nextNode.seq_no, nextNode.node_name, nextNode.assignee_code, nextNode.assignee_name, newVersion, now, id]
      );
    } else {
      await db.execute(
        `UPDATE setl_list SET audit_status = 'approved', solidified_version = ?, updated_at = ? WHERE id = ?`,
        [newVersion, now, id]
      );
    }

    await db.execute(
      `INSERT INTO setl_list_snapshot (id,setl_list_id,version_no,node_name,operator_name,action_type,remark,snapshot_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [`SNAP_${uuid().slice(0, 8)}`, id, newVersion, sl.current_node_name, req.user!.realName, 'approve', remark, toJson({ ...sl, version: newVersion }), now]
    );

    res.json({
      code: 200,
      msg: nextNode ? `已审核通过并固化 v${newVersion}，自动流转至下一节点「${nextNode.node_name}」` : `已终审通过并固化 v${newVersion}`,
      data: { solidifiedVersion: newVersion, nextNode: nextNode?.node_name || '已终审通过', auditStatus: nextNode ? 'pending' : 'approved' },
    });
  } catch (err) {
    next(err);
  }
});

// Item 37: 退回至指定流程节点
router.post('/lists/:id/reject', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { targetNodeSeq = 1, reason = '清单编码存在疑问，退回修改' } = req.body || {};
    const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [id]);
    if (!sl) {
      res.status(404).json({ code: 404, msg: '清单不存在' });
      return;
    }
    const targetNode = await db.queryOne<any>('SELECT * FROM setl_workflow_node WHERE seq_no = ?', [Number(targetNodeSeq)]);
    const now = nowStr();
    await db.execute(
      `UPDATE setl_list SET audit_status = 'rejected', current_node_seq = ?, current_node_name = ?, assignee_code = ?, assignee_name = ?, updated_at = ? WHERE id = ?`,
      [targetNode?.seq_no || 1, targetNode?.node_name || '病案编码初审', targetNode?.assignee_code || 'coder_zhang', targetNode?.assignee_name || '病案室张编码员', now, id]
    );
    await db.execute(
      `INSERT INTO setl_list_snapshot (id,setl_list_id,version_no,node_name,operator_name,action_type,remark,snapshot_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [`SNAP_${uuid().slice(0, 8)}`, id, Number(sl.solidified_version || 0) + 1, sl.current_node_name, req.user!.realName, 'reject', reason, toJson(sl), now]
    );
    res.json({ code: 200, msg: `清单已退回至「${targetNode?.node_name || '病案编码初审'}」` });
  } catch (err) {
    next(err);
  }
});

// Item 39, 40: 重新发起审核
router.post('/lists/:id/resubmit', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const now = nowStr();
    await db.execute("UPDATE setl_list SET audit_status = 'pending', updated_at = ? WHERE id = ?", [now, id]);
    res.json({ code: 200, msg: '已重新发起审核' });
  } catch (err) {
    next(err);
  }
});

// Item 38: 审核通过清单批量勾选撤销
router.post('/lists/batch-revoke', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { ids = [], reason = '批量撤销重审' } = req.body || {};
    const now = nowStr();
    for (const id of ids as string[]) {
      const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [id]);
      if (!sl) continue;
      await db.execute("UPDATE setl_list SET audit_status = 'pending', current_node_seq = 2, current_node_name = '医保办复核', updated_at = ? WHERE id = ?", [now, id]);
      await db.execute(
        `INSERT INTO setl_list_snapshot (id,setl_list_id,version_no,node_name,operator_name,action_type,remark,snapshot_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
        [`SNAP_${uuid().slice(0, 8)}`, id, Number(sl.solidified_version || 0) + 1, '终审撤销', req.user!.realName, 'revoke', reason, toJson(sl), now]
      );
    }
    res.json({ code: 200, msg: `已成功批量撤销 ${ids.length} 份已通过清单` });
  } catch (err) {
    next(err);
  }
});

// Item 37 / 51: 按自定义校验条件自动审核通过
router.post('/lists/auto-approve', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const rule = await db.queryOne<any>('SELECT * FROM setl_auto_approve_rule WHERE enabled = 1 LIMIT 1');
    const pending = await db.query<any>("SELECT sl.*, c.fee_ratio FROM setl_list sl JOIN case_record c ON sl.case_id = c.id WHERE sl.audit_status = 'pending'");
    const now = nowStr();
    const passedIds: string[] = [];

    for (const sl of pending) {
      const qc = await runQcForCase(sl.case_id, 'setl');
      const okMajor = qc.majorCount <= Number(rule?.max_major_issues ?? 0);
      const okGen = qc.generalCount <= Number(rule?.max_general_issues ?? 1);
      const okEmr = Number(rule?.require_emr_consistent ?? 1) === 0 || Number(sl.emr_inconsistent) === 0;
      const ratio = Number(sl.fee_ratio || 1);
      const okRatio = ratio >= Number(rule?.min_fee_ratio ?? 0.4) && ratio <= Number(rule?.max_fee_ratio ?? 2.0);
      if (okMajor && okGen && okEmr && okRatio) {
        const ver = Number(sl.solidified_version || 0) + 1;
        await db.execute("UPDATE setl_list SET audit_status = 'approved', current_node_seq = 3, current_node_name = '自动审核固化', solidified_version = ?, updated_at = ? WHERE id = ?", [ver, now, sl.id]);
        await db.execute(
          `INSERT INTO setl_list_snapshot (id,setl_list_id,version_no,node_name,operator_name,action_type,remark,snapshot_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
          [`SNAP_${uuid().slice(0, 8)}`, sl.id, ver, '自动审核规则引擎', req.user!.realName, 'auto_approve', `符合规则「${rule?.rule_name || '默认规则'}」自动审核通过`, toJson(sl), now]
        );
        passedIds.push(sl.id);
      }
    }

    res.json({ code: 200, msg: `自动审核完成：共 ${passedIds.length} 份清单符合条件并固化通过`, data: { autoApprovedCount: passedIds.length, passedIds } });
  } catch (err) {
    next(err);
  }
});

// Item 42: 更多组合与疑似手术缺漏提醒/标记
router.get('/lists/:id/more-combos', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [String(req.params.id)]);
    if (!sl) {
      res.status(404).json({ code: 404, msg: '结算清单不存在' });
      return;
    }
    const result = await buildMoreCombosForCase(sl.case_id);
    res.json({ code: 200, data: result });
  } catch (err) {
    next(err);
  }
});

router.post('/lists/:id/custom-combo', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [String(req.params.id)]);
    if (!sl) {
      res.status(404).json({ code: 404, msg: '清单不存在' });
      return;
    }
    const { mainDiagCode, otherDiagCodes = [], operCodes = [] } = req.body || {};
    const drg = await predictDrgGroup({ mainDiagCode, otherDiagCodes, operCodes, totalFee: Number(sl.total_fee) });
    res.json({ code: 200, data: { customCombo: drg, surplusDelta: round2(drg.surplusAmt - Number(sl.est_surplus)) } });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 三、消息中心：批注提醒 (Item 43)
// ============================================================================
router.get('/messages', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const status = req.query.status ? String(req.query.status) : null;
    let sql = `SELECT a.*, c.medcasno, c.psn_name, c.dscg_dept_name FROM qc_annotation a JOIN case_record c ON a.case_id = c.id WHERE 1=1`;
    const params: any[] = [];
    if (status && status !== 'all') { sql += ' AND a.accept_status = ?'; params.push(status); }
    sql += ' ORDER BY a.created_at DESC';
    res.json({ code: 200, data: await db.query<any>(sql, params) });
  } catch (err) {
    next(err);
  }
});

router.post('/messages/:id/respond', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { accept = true, reason = '' } = req.body || {};
    const status = accept ? 'accepted' : 'rejected';
    await db.execute(
      `UPDATE qc_annotation SET accept_status = ?, accept_reason = ?, reply_content = COALESCE(reply_content, ?), replied_at = ? WHERE id = ?`,
      [status, reason, reason || (accept ? '已接受批注并整改' : '暂不接受，已附说明'), nowStr(), id]
    );
    res.json({ code: 200, msg: `已${accept ? '接受' : '拒绝'}该整改批注` });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 四、统计分析：清单任务总览 / 清单质量分析 / 清单成就分析 (Items 44–46)
// ============================================================================
router.get('/stats/overview', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const lists = await db.query<any>('SELECT * FROM setl_list');
    const targetRow = await db.queryOne<any>('SELECT config_value_json FROM sys_kv_config WHERE config_key = ?', ['setl_monthly_target']);
    const target = fromJson(targetRow?.config_value_json, { monthlyAuditTarget: 180, dailyAuditTarget: 12 });
    const approved = lists.filter((l) => l.audit_status === 'approved').length;
    const uploaded = lists.filter((l) => l.upload_status === 'uploaded').length;
    const overdue = lists.filter((l) => l.audit_status === 'overdue').length;
    const failed = lists.filter((l) => l.upload_status === 'failed').length;

    res.json({
      code: 200,
      data: {
        totalGenerated: lists.length,
        pendingAudit: lists.filter((l) => l.audit_status === 'pending').length,
        approved,
        rejected: lists.filter((l) => l.audit_status === 'rejected').length,
        overdue,
        archived: lists.filter((l) => l.archive_status === 'archived').length,
        uploaded,
        uploadFailed: failed,
        monthlyAuditTarget: target.monthlyAuditTarget,
        monthlyCompletionRate: round2((approved / Math.max(1, target.monthlyAuditTarget)) * 100),
        dailyAuditTarget: target.dailyAuditTarget,
        dailyCompletionRate: round2((Math.min(approved, target.dailyAuditTarget) / Math.max(1, target.dailyAuditTarget)) * 100),
        pipelineStages: [
          { stage: '自动生成', count: lists.length },
          { stage: '待审核/复核', count: lists.filter((l) => l.audit_status === 'pending').length },
          { stage: '审核通过固化', count: approved },
          { stage: '已归档', count: lists.filter((l) => l.archive_status === 'archived').length },
          { stage: '医保局上报成功', count: uploaded },
        ],
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/stats/quality', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const category = req.query.category ? String(req.query.category) : null;
    const deptCode = req.query.deptCode ? String(req.query.deptCode) : null;
    const byCategory = await db.query<any>(`SELECT category, COUNT(*) AS count FROM qc_issue WHERE domain = 'setl' GROUP BY category ORDER BY count DESC`);
    const byDept = await db.query<any>(
      `SELECT c.dscg_dept_code AS deptCode, c.dscg_dept_name AS deptName, COUNT(i.id) AS count FROM qc_issue i JOIN case_record c ON i.case_id = c.id WHERE i.domain = 'setl' GROUP BY c.dscg_dept_code, c.dscg_dept_name ORDER BY count DESC`
    );
    const trend = await db.query<any>(
      `SELECT SUBSTR(c.adm_time, 1, 7) AS month, COUNT(i.id) AS issueCount FROM qc_issue i JOIN case_record c ON i.case_id = c.id WHERE i.domain = 'setl' GROUP BY SUBSTR(c.adm_time, 1, 7) ORDER BY month ASC`
    );
    let drillSql = `SELECT i.*, c.medcasno, c.psn_name, c.dscg_dept_name, c.doctor_name FROM qc_issue i JOIN case_record c ON i.case_id = c.id WHERE i.domain = 'setl'`;
    const params: any[] = [];
    if (category) { drillSql += ' AND i.category = ?'; params.push(category); }
    if (deptCode) { drillSql += ' AND c.dscg_dept_code = ?'; params.push(deptCode); }
    const drillCases = await db.query<any>(`${drillSql} LIMIT 60`, params);
    res.json({ code: 200, data: { byCategory, byDept, trend, drillCases } });
  } catch (err) {
    next(err);
  }
});

router.get('/stats/quality/export', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.query<any>(
      `SELECT i.rule_code, i.rule_name, i.category, i.severity, c.medcasno, c.psn_name, c.dscg_dept_name, i.message FROM qc_issue i JOIN case_record c ON i.case_id = c.id WHERE i.domain = 'setl'`
    );
    const buf = await generateExcelBuffer('结算清单质量分析', [
      { header: '规则编码', key: 'rule_code', width: 14 },
      { header: '规则名称', key: 'rule_name', width: 28 },
      { header: '问题分类', key: 'category', width: 12 },
      { header: '严重度', key: 'severity', width: 10 },
      { header: '病案号', key: 'medcasno', width: 14 },
      { header: '患者', key: 'psn_name', width: 10 },
      { header: '科室', key: 'dscg_dept_name', width: 14 },
      { header: '问题详情', key: 'message', width: 34 },
    ], rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="setl-quality-analysis.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

router.get('/stats/achievement', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const adjusted = await db.query<any>('SELECT * FROM setl_list WHERE adjust_type IS NOT NULL ORDER BY updated_at DESC');
    const byTypeMap = new Map<string, { adjustType: string; count: number; rwDelta: number; surplusDelta: number }>();
    let totalBeforeRw = 0;
    let totalAfterRw = 0;
    let totalBeforeSurplus = 0;
    let totalAfterSurplus = 0;

    for (const r of adjusted) {
      const bRw = Number(r.before_rw || r.rw);
      const aRw = Number(r.rw);
      const bSur = Number(r.before_surplus || r.est_surplus);
      const aSur = Number(r.est_surplus);
      totalBeforeRw += bRw;
      totalAfterRw += aRw;
      totalBeforeSurplus += bSur;
      totalAfterSurplus += aSur;
      const cur = byTypeMap.get(r.adjust_type) || { adjustType: r.adjust_type, count: 0, rwDelta: 0, surplusDelta: 0 };
      cur.count++;
      cur.rwDelta = round2(cur.rwDelta + (aRw - bRw));
      cur.surplusDelta = round2(cur.surplusDelta + (aSur - bSur));
      byTypeMap.set(r.adjust_type, cur);
    }

    res.json({
      code: 200,
      data: {
        summary: {
          adjustedCount: adjusted.length,
          beforeRw: round2(totalBeforeRw),
          afterRw: round2(totalAfterRw),
          rwGain: round2(totalAfterRw - totalBeforeRw),
          beforeSurplus: round2(totalBeforeSurplus),
          afterSurplus: round2(totalAfterSurplus),
          surplusGain: round2(totalAfterSurplus - totalBeforeSurplus),
        },
        byAdjustType: Array.from(byTypeMap.values()),
        details: adjusted.slice(0, 50),
      },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 五、清单归档 (Item 47)
// ============================================================================
router.get('/archives', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const status = req.query.status ? String(req.query.status) : 'all';
    const sql = status === 'all' ? 'SELECT * FROM setl_list ORDER BY archived_at DESC, updated_at DESC' : 'SELECT * FROM setl_list WHERE archive_status = ? ORDER BY updated_at DESC';
    const rows = status === 'all' ? await db.query<any>(sql) : await db.query<any>(sql, [status]);
    res.json({ code: 200, data: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/archives/batch', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { ids = [] } = req.body || {};
    const now = nowStr();
    for (const id of ids as string[]) {
      await db.execute("UPDATE setl_list SET archive_status = 'archived', archived_at = ?, updated_at = ? WHERE id = ?", [now, now, id]);
    }
    res.json({ code: 200, msg: `已独立电子化归档 ${ids.length} 份结算清单` });
  } catch (err) {
    next(err);
  }
});

router.get('/archives/:id/download', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [id]);
    if (!sl) {
      res.status(404).json({ code: 404, msg: '归档清单不存在' });
      return;
    }
    const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [sl.case_id]);
    const campus = await db.queryOne<any>('SELECT * FROM sys_campus WHERE code = ?', [sl.campus_code]);
    const diags = await db.query<any>("SELECT * FROM case_diag WHERE case_id = ? AND source_doc = 'setl' ORDER BY sort_no ASC", [sl.case_id]);
    const opers = await db.query<any>("SELECT * FROM case_oper WHERE case_id = ? AND source_doc = 'setl' ORDER BY sort_no ASC", [sl.case_id]);
    const fees = await db.query<any>('SELECT * FROM case_fee_item WHERE case_id = ?', [sl.case_id]);
    const pdfBuf = await generateSetlListPdfBuffer({ setlList: sl, caseRecord: c, campus, diags, opers, fees }, 'default');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="archive-${sl.setl_id}.pdf"`);
    res.send(pdfBuf);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 六、系统设置：清单质控规则 & 清单流程设置 (Items 50, 51)
// ============================================================================
router.get('/settings/rules', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const scene = req.query.scene ? String(req.query.scene) : null;
    const rows = scene
      ? await db.query<any>("SELECT * FROM qc_rule WHERE domain = 'setl' AND scene = ? ORDER BY sort_order ASC", [scene])
      : await db.query<any>("SELECT * FROM qc_rule WHERE domain = 'setl' ORDER BY scene ASC, sort_order ASC");
    res.json({ code: 200, data: rows });
  } catch (err) {
    next(err);
  }
});

router.put('/settings/rules/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { rule_name, scene, severity, enabled, description } = req.body || {};
    await db.execute(
      `UPDATE qc_rule SET rule_name = COALESCE(?, rule_name), scene = COALESCE(?, scene), severity = COALESCE(?, severity), enabled = COALESCE(?, enabled), description = COALESCE(?, description), updated_at = ? WHERE id = ?`,
      [rule_name ?? null, scene ?? null, severity ?? null, enabled ?? null, description ?? null, nowStr(), id]
    );
    res.json({ code: 200, msg: '清单质控规则已更新' });
  } catch (err) {
    next(err);
  }
});

router.post('/settings/rules/batch-toggle', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { ids = [], enabled = 1 } = req.body || {};
    const now = nowStr();
    for (const id of ids as string[]) {
      await db.execute('UPDATE qc_rule SET enabled = ?, updated_at = ? WHERE id = ?', [enabled ? 1 : 0, now, id]);
    }
    res.json({ code: 200, msg: `已批量${enabled ? '启用' : '停用'} ${ids.length} 条清单质控规则` });
  } catch (err) {
    next(err);
  }
});

router.get('/settings/workflow', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const nodes = await db.query<any>('SELECT * FROM setl_workflow_node ORDER BY seq_no ASC');
    const autoRules = await db.query<any>('SELECT * FROM setl_auto_approve_rule ORDER BY id ASC');
    res.json({ code: 200, data: { nodes, autoRules } });
  } catch (err) {
    next(err);
  }
});

router.put('/settings/workflow', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { nodes = [] } = req.body || {};
    await db.transaction(async () => {
      for (const n of nodes) {
        await db.execute(
          `UPDATE setl_workflow_node SET node_name = ?, role_code = ?, assignee_code = ?, assignee_name = ?, audit_type = ?, sla_hours = ?, timeout_action = ?, enabled = ? WHERE id = ?`,
          [n.node_name, n.role_code, n.assignee_code, n.assignee_name, n.audit_type, Number(n.sla_hours), n.timeout_action, Number(n.enabled ?? 1), n.id]
        );
      }
    });
    res.json({ code: 200, msg: '结算清单审核流程已更新' });
  } catch (err) {
    next(err);
  }
});

router.post('/settings/auto-approve-rules', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { rule_name, max_major_issues = 0, max_general_issues = 1, require_emr_consistent = 1, max_fee_ratio = 2.0, min_fee_ratio = 0.4, enabled = 1 } = req.body || {};
    const id = `AAR_${uuid().slice(0, 6).toUpperCase()}`;
    await db.execute(
      `INSERT INTO setl_auto_approve_rule (id,rule_name,max_major_issues,max_general_issues,require_emr_consistent,max_fee_ratio,min_fee_ratio,enabled,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [id, rule_name, max_major_issues, max_general_issues, require_emr_consistent, max_fee_ratio, min_fee_ratio, enabled, nowStr()]
    );
    res.json({ code: 200, msg: '自动审核规则已新增', data: { id } });
  } catch (err) {
    next(err);
  }
});

export default router;
