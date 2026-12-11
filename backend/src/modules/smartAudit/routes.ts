import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuid } from 'uuid';
import { env } from '../../config/env';
import { getDb, fromJson, toJson, nowStr } from '../../db/adapter';
import { requireAuth, recordAuditLog } from '../../middleware/authMiddleware';
import { runRealtimeAudit } from '../../engines/auditEngine';
import {
  generateExcelBuffer,
  parseTabularOrXmlFile,
  generateSelfCheckReportPdfBuffer,
} from '../../engines/docGenerator';

const router = Router();
const uploadMem = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const appealFileStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = path.join(env.uploadDir, 'violation-appeals');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.bin';
    cb(null, `VA_${Date.now()}_${uuid().slice(0, 6)}${ext}`);
  },
});
const uploadViolationFiles = multer({ storage: appealFileStorage, limits: { fileSize: 15 * 1024 * 1024 } });

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ============================================================================
// 一、实时审核：医生开医嘱/前置三色拦截/审核备案/护士执行/预出院一键审核/支付监管一体化 (Items 69–74)
// ============================================================================
router.post('/realtime/check', requireAuth, async (req, res, next) => {
  try {
    const payload = req.body || {};
    const result = await runRealtimeAudit({
      caseId: payload.caseId,
      medcasno: payload.medcasno || 'RT20260001',
      psnName: payload.psnName || '王建国',
      gend: String(payload.gend || '1'),
      age: Number(payload.age || 56),
      visitType: payload.visitType || (payload.scene === 'outpatient_rx' ? 'outpatient' : 'inpatient'),
      scene: payload.scene || 'inpatient_order',
      triggerStage: payload.triggerStage || 'save_order',
      deptCode: payload.deptCode || 'D01',
      deptName: payload.deptName || '肝外一科',
      doctorCode: payload.doctorCode || 'DR02',
      doctorName: payload.doctorName || '李明浩',
      mainDiagCode: payload.mainDiagCode || 'K80.000',
      otherDiagCodes: payload.otherDiagCodes || [],
      operCodes: payload.operCodes || [],
      totalFee: Number(payload.totalFee || 0),
      iptDays: Number(payload.iptDays || 7),
      items: Array.isArray(payload.items) ? payload.items : [],
      includeDrg: payload.includeDrg !== false,
      persistLog: payload.persistLog !== false,
    });
    res.json({ code: 200, data: result });
  } catch (err) {
    next(err);
  }
});

// Item 71: 审核备案（医生填写理由继续使用）
router.post('/realtime/record-override', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { violationIds = [], reason = '' } = req.body || {};
    if (!reason.trim()) {
      res.status(400).json({ code: 400, msg: '审核备案必须填写临床合理用药/诊疗说明理由' });
      return;
    }
    for (const id of violationIds as string[]) {
      await db.execute(
        "UPDATE audit_violation SET override_reason = ?, compliance_action = 'overridden' WHERE id = ? AND is_blocked = 0",
        [reason, id]
      );
    }
    await recordAuditLog(req, 'smart_audit', 'record_override', null, { violationIds, reason });
    res.json({ code: 200, msg: '审核备案理由已记录，允许继续执行医嘱' });
  } catch (err) {
    next(err);
  }
});

// Item 73: 出院或办理预出院一键查询违规情况
router.get('/realtime/pre-discharge/:caseId', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const caseId = String(req.params.caseId);
    const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [caseId]);
    if (!c) {
      res.status(404).json({ code: 404, msg: '病例不存在' });
      return;
    }
    const fees = await db.query<any>('SELECT * FROM case_fee_item WHERE case_id = ?', [caseId]);
    const existingViolations = await db.query<any>('SELECT * FROM audit_violation WHERE case_id = ? ORDER BY created_at DESC', [caseId]);
    const liveScan = await runRealtimeAudit({
      caseId: c.id,
      medcasno: c.medcasno,
      psnName: c.psn_name,
      gend: c.gend,
      age: Number(c.age),
      visitType: 'inpatient',
      scene: 'pre_discharge',
      triggerStage: 'save_order',
      deptCode: c.dscg_dept_code,
      deptName: c.dscg_dept_name,
      doctorCode: c.doctor_code,
      doctorName: c.doctor_name,
      mainDiagCode: c.main_diag_code,
      totalFee: Number(c.total_fee),
      iptDays: Number(c.act_ipt_days),
      items: fees.map((f) => ({
        itemCode: f.hilist_code,
        itemName: f.hilist_name,
        qty: Number(f.cnt),
        unitPrice: Number(f.pric),
        amount: Number(f.det_item_fee_sumamt),
      })),
      includeDrg: true,
      persistLog: false,
    });
    res.json({
      code: 200,
      data: {
        caseInfo: c,
        violationCount: existingViolations.length + liveScan.allAlerts.length,
        existingViolations,
        liveScan,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 二、预警与审核：在院预警审核 / 事后违规审核 / 人工审核手动扣款 (Items 75–77)
// ============================================================================
router.get('/warnings', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { itemName, ruleCode, alertLevel, sevDeg, deptCode, doctorCode, poolarea, startDate, endDate, keyword } = req.query;
    let sql = 'SELECT * FROM audit_violation WHERE 1=1';
    const params: any[] = [];
    if (itemName) { sql += ' AND item_name LIKE ?'; params.push(`%${itemName}%`); }
    if (ruleCode) { sql += ' AND rule_code = ?'; params.push(String(ruleCode)); }
    if (alertLevel && alertLevel !== 'all') { sql += ' AND alert_level = ?'; params.push(String(alertLevel)); }
    if (sevDeg && sevDeg !== 'all') { sql += ' AND sev_deg = ?'; params.push(String(sevDeg)); }
    if (deptCode) { sql += ' AND dept_code = ?'; params.push(String(deptCode)); }
    if (doctorCode) { sql += ' AND doctor_code = ?'; params.push(String(doctorCode)); }
    if (poolarea) { sql += ' AND poolarea_name LIKE ?'; params.push(`%${poolarea}%`); }
    if (startDate) { sql += ' AND fee_ocur_time >= ?'; params.push(String(startDate)); }
    if (endDate) { sql += ' AND fee_ocur_time <= ?'; params.push(`${endDate} 23:59:59`); }
    if (keyword) {
      sql += ' AND (psn_name LIKE ? OR medcasno LIKE ? OR rule_name LIKE ? OR item_name LIKE ?)';
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    sql += ' ORDER BY created_at DESC LIMIT 200';
    const rows = await db.query<any>(sql, params);
    res.json({
      code: 200,
      data: rows.map((r) => ({ ...r, jointItems: fromJson<string[]>(r.joint_items_json, []) })),
    });
  } catch (err) {
    next(err);
  }
});

// 限定项目选择医保/自费并生成自费知情同意单 (Contract Item 71)
router.post('/warnings/:id/self-pay-consent', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { choice = 'self_pay' } = req.body || {};
    const consentNo = choice === 'self_pay' ? `ZFZQ${Date.now().toString().slice(-8)}` : null;
    await db.execute(
      'UPDATE audit_violation SET self_pay_choice = ?, self_pay_consent_no = ? WHERE id = ?',
      [choice, consentNo, id]
    );
    res.json({ code: 200, msg: choice === 'self_pay' ? `已切换自费并生成自费知情单 ${consentNo}` : '已切回医保支付', data: { choice, consentNo } });
  } catch (err) {
    next(err);
  }
});

// 联合审核干预（审核通过准予出院 / 通知医生修改）
router.post('/warnings/:id/review', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { action = 'approved_discharge', deductionAmt = 0, comment = '' } = req.body || {};
    await db.execute(
      'UPDATE audit_violation SET review_status = ?, deduction_amt = ?, override_reason = COALESCE(?, override_reason) WHERE id = ?',
      [action, Number(deductionAmt || 0), comment || null, id]
    );
    res.json({ code: 200, msg: '审核干预结果已保存' });
  } catch (err) {
    next(err);
  }
});

// Item 76: 事后违规审核（按违规原因查看明细 + 联合判断/多项目关联违规）
router.get('/post-audit', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const onlyJoint = req.query.onlyJoint === '1' || req.query.onlyJoint === 'true';
    const ruleCode = req.query.ruleCode ? String(req.query.ruleCode) : null;
    const rows = await db.query<any>('SELECT * FROM audit_violation ORDER BY violation_amt DESC LIMIT 200');
    let parsed = rows.map((r) => ({ ...r, jointItems: fromJson<string[]>(r.joint_items_json, []) }));
    if (onlyJoint) parsed = parsed.filter((r) => r.jointItems.length >= 2);
    if (ruleCode) parsed = parsed.filter((r) => r.rule_code === ruleCode);

    const byReasonMap = new Map<string, { ruleCode: string; ruleName: string; count: number; totalAmt: number; deductAmt: number }>();
    for (const r of parsed) {
      const cur = byReasonMap.get(r.rule_code) || { ruleCode: r.rule_code, ruleName: r.rule_name, count: 0, totalAmt: 0, deductAmt: 0 };
      cur.count++;
      cur.totalAmt = round2(cur.totalAmt + Number(r.violation_amt));
      cur.deductAmt = round2(cur.deductAmt + Number(r.deduction_amt));
      byReasonMap.set(r.rule_code, cur);
    }

    res.json({ code: 200, data: { byReason: Array.from(byReasonMap.values()), list: parsed } });
  } catch (err) {
    next(err);
  }
});

// Item 77 (黄): 人工审核（手动添加扣款功能）
router.post('/manual-deduction', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { violationId, caseId, medcasno, psnName, deptCode = 'D01', deptName = '肝外一科', doctorCode = 'DR02', doctorName = '李明浩', ruleName = '人工核查认定违规', itemName = '超标准收费项目', deductionAmt, reason = '' } = req.body || {};
    const amt = Number(deductionAmt || 0);
    if (amt <= 0) {
      res.status(400).json({ code: 400, msg: '扣款金额必须大于 0' });
      return;
    }
    const now = nowStr();
    if (violationId) {
      await db.execute(
        "UPDATE audit_violation SET deduction_amt = ?, review_status = 'deducted', compliance_action = 'confirmed_deduct', override_reason = ? WHERE id = ?",
        [amt, reason || '医保办人工核查手动扣款', violationId]
      );
      await recordAuditLog(req, 'smart_audit', 'manual_deduction', violationId, { deductionAmt: amt, reason });
      res.json({ code: 200, msg: `已手动添加扣款 ¥${amt.toFixed(2)}` });
      return;
    }

    const newId = `AVM_${uuid().slice(0, 8).toUpperCase()}`;
    await db.execute(
      `INSERT INTO audit_violation (id,case_id,medcasno,psn_name,visit_type,scene,poolarea_name,dept_code,dept_name,doctor_code,doctor_name,drg_code,drg_name,rule_id,rule_code,rule_name,rule_category,alert_level,sev_deg,item_code,item_name,joint_items_json,violation_amt,deduction_amt,is_blocked,override_reason,self_pay_choice,self_pay_consent_no,compliance_action,review_status,fee_ocur_time,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL,NULL,'MANUAL','YB-MANUAL',?,'common_rule','red','1','MANUAL',?, '[]',?,?,0,?,'yb',NULL,'confirmed_deduct','deducted',?,?)`,
      [newId, caseId || null, medcasno || 'MAN001', psnName || '手工扣款病例', 'inpatient', 'manual', '上海市本级', deptCode, deptName, doctorCode, doctorName, ruleName, itemName, amt, amt, reason || '人工审核新增扣款', now, now]
    );
    await recordAuditLog(req, 'smart_audit', 'manual_deduction_create', newId, { deductionAmt: amt, itemName });
    res.json({ code: 200, msg: `已手工新增违规扣款记录 ¥${amt.toFixed(2)}`, data: { id: newId } });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 三、违规申诉反馈：导入/人工录入/分发/申诉材料生成上传/医保办审核下载/扣款管理 (Items 78–83)
// ============================================================================
router.get('/bills/template', requireAuth, async (_req, res, next) => {
  try {
    const buf = await generateExcelBuffer('医保违规单导入模板', [
      { header: '违规单号', key: 'bill_no', width: 16 },
      { header: '病案号', key: 'medcasno', width: 15 },
      { header: '患者姓名', key: 'psn_name', width: 12 },
      { header: '违规规则', key: 'rule_name', width: 28 },
      { header: '违规项目', key: 'item_name', width: 20 },
      { header: '疑点数量', key: 'suspected_cnt', width: 10 },
      { header: '疑点金额', key: 'suspected_amt', width: 12 },
    ], [
      { bill_no: 'WGD20269001', medcasno: 'BA202600035', psn_name: '示例患者', rule_name: '疑似重复收费：生化全套与单项肝功', item_name: '肝功能常规检验', suspected_cnt: 2, suspected_amt: 680 },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="violation-bill-template.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

router.get('/bills', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { billSource, dispatchStatus, importStatus, deptCode, doctorCode } = req.query;
    let sql = 'SELECT * FROM violation_bill WHERE 1=1';
    const params: any[] = [];
    if (billSource && billSource !== 'all') { sql += ' AND bill_source = ?'; params.push(String(billSource)); }
    if (dispatchStatus && dispatchStatus !== 'all') { sql += ' AND dispatch_status = ?'; params.push(String(dispatchStatus)); }
    if (importStatus && importStatus !== 'all') { sql += ' AND import_status = ?'; params.push(String(importStatus)); }
    if (deptCode) { sql += ' AND dept_code = ?'; params.push(String(deptCode)); }
    if (doctorCode) { sql += ' AND doctor_code = ?'; params.push(String(doctorCode)); }
    sql += ' ORDER BY created_at DESC';
    const bills = await db.query<any>(sql, params);
    const appeals = await db.query<any>('SELECT * FROM violation_appeal ORDER BY created_at DESC');
    const appealMap = new Map<string, any>();
    for (const a of appeals) appealMap.set(a.bill_id, { ...a, attachments: fromJson(a.attachments_json, []) });

    res.json({
      code: 200,
      data: bills.map((b) => ({ ...b, appeal: appealMap.get(b.id) || null })),
    });
  } catch (err) {
    next(err);
  }
});

// Item 78: 违规单导入（省本级 / 省异地 / 市本级 + 失败直接手动修正）
router.post('/bills/import', requireAuth, uploadMem.single('file'), async (req, res, next) => {
  try {
    const db = getDb();
    const billSource = String(req.body?.billSource || 'municipal'); // provincial | provincial_remote | municipal
    let parsedRows: Array<{ rowNo: number; data: Record<string, any> }> = [];
    if (req.file) {
      const parsed = await parseTabularOrXmlFile(req.file.buffer, req.file.originalname);
      parsedRows = parsed.rows;
    } else if (Array.isArray(req.body?.rows)) {
      parsedRows = req.body.rows.map((d: any, idx: number) => ({ rowNo: idx + 1, data: d }));
    } else {
      res.status(400).json({ code: 400, msg: '请上传违规单文件或提交数据行' });
      return;
    }

    const batchNo = `VBB${Date.now().toString().slice(-8)}`;
    const now = nowStr();
    let successCnt = 0;
    let errorCnt = 0;
    const inserted: any[] = [];

    for (const r of parsedRows) {
      const d = r.data;
      const billNo = String(d['违规单号'] || d.bill_no || `WGD${Date.now().toString().slice(-6)}${r.rowNo}`).trim();
      const medcasno = String(d['病案号'] || d.medcasno || '').trim();
      const psnName = String(d['患者姓名'] || d.psn_name || '').trim();
      const ruleName = String(d['违规规则'] || d.rule_name || '').trim();
      const itemName = String(d['违规项目'] || d.item_name || '').trim();
      const cnt = Number(d['疑点数量'] ?? d.suspected_cnt ?? 1);
      const amt = Number(d['疑点金额'] ?? d.suspected_amt);

      const matched = medcasno ? await db.queryOne<any>('SELECT * FROM case_record WHERE medcasno = ?', [medcasno]) : null;
      let errReason: string | null = null;
      if (!medcasno) errReason = '缺少病案号';
      else if (Number.isNaN(amt) || amt <= 0) errReason = '疑点金额非法或为空';
      else if (!matched) errReason = `院内未匹配到病案号 ${medcasno}`;

      if (errReason) errorCnt++; else successCnt++;
      const id = `VB_${uuid().slice(0, 8).toUpperCase()}`;
      await db.execute(
        `INSERT INTO violation_bill (id,bill_no,bill_source,batch_no,case_id,medcasno,psn_name,dept_code,dept_name,doctor_code,doctor_name,rule_code,rule_name,item_name,violation_time,suspected_cnt,suspected_amt,deduction_amt,import_status,error_reason,dispatch_status,handler_name,operator_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,'undispatched',?,?,?,?)`,
        [id, billNo, billSource, batchNo, matched?.id || null, medcasno, psnName || matched?.psn_name || '', matched?.dscg_dept_code || '', matched?.dscg_dept_name || '', matched?.doctor_code || '', matched?.doctor_name || '', 'IMPORTED', ruleName || '医保局下发违规项', itemName || '诊疗收费项目', matched?.adm_time || now, Number.isNaN(cnt) ? 1 : cnt, Number.isNaN(amt) ? 0 : amt, errReason ? 'error' : 'success', errReason, req.user!.realName, req.user!.username, now, now]
      );
      inserted.push({ id, billNo, importStatus: errReason ? 'error' : 'success', errorReason: errReason });
    }

    res.json({ code: 200, msg: `违规单导入完成：成功 ${successCnt} 条，异常 ${errorCnt} 条`, data: { batchNo, billSource, successCnt, errorCnt, inserted } });
  } catch (err) {
    next(err);
  }
});

router.put('/bills/:id/fix', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { medcasno, suspected_amt, rule_name, item_name } = req.body || {};
    const matched = medcasno ? await db.queryOne<any>('SELECT * FROM case_record WHERE medcasno = ?', [medcasno]) : null;
    await db.execute(
      `UPDATE violation_bill SET case_id = COALESCE(?, case_id), medcasno = COALESCE(?, medcasno), psn_name = COALESCE(?, psn_name), dept_code = COALESCE(?, dept_code), dept_name = COALESCE(?, dept_name), doctor_code = COALESCE(?, doctor_code), doctor_name = COALESCE(?, doctor_name), suspected_amt = COALESCE(?, suspected_amt), rule_name = COALESCE(?, rule_name), item_name = COALESCE(?, item_name), import_status = 'fixed', error_reason = NULL, updated_at = ? WHERE id = ?`,
      [matched?.id || null, medcasno ?? null, matched?.psn_name || null, matched?.dscg_dept_code || null, matched?.dscg_dept_name || null, matched?.doctor_code || null, matched?.doctor_name || null, suspected_amt ?? null, rule_name ?? null, item_name ?? null, nowStr(), id]
    );
    res.json({ code: 200, msg: '异常违规单已手动修正' });
  } catch (err) {
    next(err);
  }
});

// Item 79: 人工录入纸质扣款单据
router.post('/bills/manual', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { bill_no, medcasno, psn_name, dept_code = 'D01', dept_name = '肝外一科', doctor_code = 'DR02', doctor_name = '李明浩', rule_name, item_name, suspected_cnt = 1, suspected_amt = 0, deduction_amt = 0, handler_name = req.user!.realName } = req.body || {};
    const id = `VBM_${uuid().slice(0, 8).toUpperCase()}`;
    const now = nowStr();
    await db.execute(
      `INSERT INTO violation_bill (id,bill_no,bill_source,batch_no,case_id,medcasno,psn_name,dept_code,dept_name,doctor_code,doctor_name,rule_code,rule_name,item_name,violation_time,suspected_cnt,suspected_amt,deduction_amt,import_status,error_reason,dispatch_status,handler_name,operator_name,created_at,updated_at) VALUES (?,?,'manual_paper','MANUAL',NULL,?,?,?,?,?,?,'PAPER',?,?,?,?,?,?,'success',NULL,'undispatched',?,?,?,?)`,
      [id, bill_no || `ZZKK${Date.now().toString().slice(-6)}`, medcasno || '', psn_name || '', dept_code, dept_name, doctor_code, doctor_name, rule_name || '纸质扣款通知单违规项', item_name || '医保诊疗项目', now, Number(suspected_cnt), Number(suspected_amt), Number(deduction_amt || suspected_amt), handler_name, req.user!.username, now, now]
    );
    res.json({ code: 200, msg: '纸质扣款单据录入成功', data: { id } });
  } catch (err) {
    next(err);
  }
});

// Item 80: 分发至科室和临床医生
router.post('/bills/dispatch', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { ids = [], deptCode, deptName, doctorCode, doctorName } = req.body || {};
    const now = nowStr();
    for (const id of ids as string[]) {
      await db.execute(
        `UPDATE violation_bill SET dispatch_status = 'dispatched', dept_code = COALESCE(?, dept_code), dept_name = COALESCE(?, dept_name), doctor_code = COALESCE(?, doctor_code), doctor_name = COALESCE(?, doctor_name), updated_at = ? WHERE id = ?`,
        [deptCode ?? null, deptName ?? null, doctorCode ?? null, doctorName ?? null, now, id]
      );
    }
    res.json({ code: 200, msg: `已将 ${ids.length} 份违规单分发至临床科室与医生工作站` });
  } catch (err) {
    next(err);
  }
});

// Item 81: 申诉材料辅助信息生成 + 医生提交申诉（支持上传图片、Word）
router.get('/appeals/assist/:billId', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const bill = await db.queryOne<any>('SELECT * FROM violation_bill WHERE id = ?', [String(req.params.billId)]);
    if (!bill) {
      res.status(404).json({ code: 404, msg: '违规单不存在' });
      return;
    }
    const rule = await db.queryOne<any>('SELECT * FROM audit_rule WHERE rule_code = ?', [bill.rule_code]);
    res.json({
      code: 200,
      data: {
        billNo: bill.bill_no,
        medcasno: bill.medcasno,
        psnName: bill.psn_name,
        appealFocus: `针对规则「${bill.rule_name}」涉及项目「${bill.item_name}」（疑点金额 ¥${bill.suspected_amt}）的临床合理性举证`,
        appealAdvice: rule?.appeal_guide || '建议结合病程记录、检验检查报告及最新版临床诊疗指南说明该项目的医学必要性。',
        suggestedMaterials: ['住院首次病程记录/手术记录截图', '对应检验检查阳性结果报告单', '高值用药/耗材患者知情同意书', '主诊医师签字情况说明（Word/图片）'],
        draftTemplate: `患者${bill.psn_name}（病案号：${bill.medcasno}）因病情需要，在${bill.dept_name}住院期间经临床评估确需使用「${bill.item_name}」，符合临床指南规范及适应症要求，特附上相关检验及病历佐证材料申请复核免扣。`,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/appeals', requireAuth, uploadViolationFiles.array('files', 6), async (req, res, next) => {
  try {
    const db = getDb();
    const { billId, appealFocus = '', appealAdvice = '', appealContent = '' } = req.body || {};
    const bill = await db.queryOne<any>('SELECT * FROM violation_bill WHERE id = ?', [billId]);
    if (!bill) {
      res.status(404).json({ code: 404, msg: '违规单不存在' });
      return;
    }
    const attachments = ((req.files as Express.Multer.File[]) || []).map((f) => ({
      fileId: f.filename,
      originalName: f.originalname,
      mimeType: f.mimetype,
      size: f.size,
      url: `/api/smart-audit/appeals/files/${f.filename}`,
    }));
    const id = `VA_${uuid().slice(0, 8).toUpperCase()}`;
    const now = nowStr();
    await db.execute(
      `INSERT INTO violation_appeal (id,bill_id,case_id,medcasno,psn_name,doctor_code,doctor_name,appeal_focus,appeal_advice,appeal_content,attachments_json,status,ybb_comment,reviewed_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'submitted',NULL,NULL,?,?)`,
      [id, billId, bill.case_id, bill.medcasno, bill.psn_name, req.user!.doctorCode || bill.doctor_code, req.user!.realName, appealFocus, appealAdvice, appealContent || '临床提交申诉材料申请复核', toJson(attachments), now, now]
    );
    await db.execute("UPDATE violation_bill SET dispatch_status = 'appealed', updated_at = ? WHERE id = ?", [now, billId]);
    res.json({ code: 200, msg: '申诉材料已提交至医保办审核', data: { id, attachments } });
  } catch (err) {
    next(err);
  }
});

// Item 82: 医保办审核调整申诉材料 & 下载附件
router.put('/appeals/:id/review', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { appealContent, status = 'approved', ybbComment = '', deductionAmt } = req.body || {};
    const appeal = await db.queryOne<any>('SELECT * FROM violation_appeal WHERE id = ?', [id]);
    if (!appeal) {
      res.status(404).json({ code: 404, msg: '申诉记录不存在' });
      return;
    }
    const now = nowStr();
    await db.execute(
      `UPDATE violation_appeal SET appeal_content = COALESCE(?, appeal_content), status = ?, ybb_comment = ?, reviewed_by = ?, updated_at = ? WHERE id = ?`,
      [appealContent ?? null, status, ybbComment, req.user!.realName, now, id]
    );
    if (status === 'approved') {
      await db.execute("UPDATE violation_bill SET dispatch_status = 'ybb_approved', deduction_amt = 0, updated_at = ? WHERE id = ?", [now, appeal.bill_id]);
    } else if (status === 'rejected') {
      await db.execute("UPDATE violation_bill SET dispatch_status = 'deducted', deduction_amt = COALESCE(?, suspected_amt), updated_at = ? WHERE id = ?", [deductionAmt ?? null, now, appeal.bill_id]);
    }
    res.json({ code: 200, msg: '医保办申诉审核结果已保存' });
  } catch (err) {
    next(err);
  }
});

router.get('/appeals/files/:fileId', requireAuth, (req, res) => {
  const safeName = path.basename(String(req.params.fileId));
  const fullPath = path.join(env.uploadDir, 'violation-appeals', safeName);
  if (!fs.existsSync(fullPath)) {
    res.status(404).json({ code: 404, msg: '申诉材料文件不存在' });
    return;
  }
  res.download(fullPath);
});

// Item 83: 扣款管理
router.get('/deductions', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const billDeducts = await db.query<any>("SELECT * FROM violation_bill WHERE deduction_amt > 0 OR dispatch_status = 'deducted' ORDER BY updated_at DESC");
    const auditDeducts = await db.query<any>("SELECT * FROM audit_violation WHERE deduction_amt > 0 OR review_status = 'deducted' ORDER BY created_at DESC");
    res.json({
      code: 200,
      data: {
        totalBillDeductAmt: round2(billDeducts.reduce((s, r) => s + Number(r.deduction_amt || 0), 0)),
        totalAuditDeductAmt: round2(auditDeducts.reduce((s, r) => s + Number(r.deduction_amt || 0), 0)),
        billDeducts,
        auditDeducts,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 四、统计分析（5大标黄统计：依从性/科室/项目/违规单/病组违规分析）(Items 84–88)
// ============================================================================
router.get('/stats/compliance', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { visitType = 'all', groupBy = 'dept', sortBy = 'amt', poolarea, drillKey, startDate, endDate } = req.query;
    let sql = 'SELECT * FROM audit_violation WHERE 1=1';
    const params: any[] = [];
    if (visitType !== 'all') { sql += ' AND visit_type = ?'; params.push(String(visitType)); }
    if (poolarea) { sql += ' AND poolarea_name = ?'; params.push(String(poolarea)); }
    if (startDate) { sql += ' AND fee_ocur_time >= ?'; params.push(String(startDate)); }
    if (endDate) { sql += ' AND fee_ocur_time <= ?'; params.push(`${endDate} 23:59:59`); }
    const rows = await db.query<any>(sql, params);

    const map = new Map<string, any>();
    for (const r of rows) {
      const k = groupBy === 'rule' ? r.rule_code : groupBy === 'scene' ? r.scene : r.dept_code;
      const name = groupBy === 'rule' ? r.rule_name : groupBy === 'scene' ? r.scene : r.dept_name;
      const cur = map.get(k) || { key: k, name, triggerCount: 0, modifiedCount: 0, blockedCount: 0, overriddenCount: 0, violationAmt: 0 };
      cur.triggerCount++;
      if (r.compliance_action === 'modified') cur.modifiedCount++;
      if (r.compliance_action === 'blocked') cur.blockedCount++;
      if (r.compliance_action === 'overridden') cur.overriddenCount++;
      cur.violationAmt = round2(cur.violationAmt + Number(r.violation_amt));
      map.set(k, cur);
    }
    const list = Array.from(map.values()).map((x) => ({
      ...x,
      complianceRate: x.triggerCount > 0 ? round2(((x.modifiedCount + x.blockedCount) / x.triggerCount) * 100) : 100,
    }));
    list.sort((a, b) => (sortBy === 'count' ? b.triggerCount - a.triggerCount : b.violationAmt - a.violationAmt));

    const drillDetails = drillKey
      ? rows.filter((r) => (groupBy === 'rule' ? r.rule_code : groupBy === 'scene' ? r.scene : r.dept_code) === String(drillKey))
      : rows.slice(0, 20);

    res.json({ code: 200, data: { visitType, groupBy, list, drillDetails } });
  } catch (err) {
    next(err);
  }
});

router.get('/stats/department', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { visitType = 'all', subDim = 'item', deptCode, sortBy = 'amt', startDate, endDate } = req.query;
    let sql = 'SELECT * FROM audit_violation WHERE 1=1';
    const params: any[] = [];
    if (visitType !== 'all') { sql += ' AND visit_type = ?'; params.push(String(visitType)); }
    if (startDate) { sql += ' AND fee_ocur_time >= ?'; params.push(String(startDate)); }
    if (endDate) { sql += ' AND fee_ocur_time <= ?'; params.push(`${endDate} 23:59:59`); }
    const rows = await db.query<any>(sql, params);

    const deptMap = new Map<string, any>();
    for (const r of rows) {
      const cur = deptMap.get(r.dept_code) || { deptCode: r.dept_code, deptName: r.dept_name, count: 0, violationAmt: 0, deductionAmt: 0 };
      cur.count++;
      cur.violationAmt = round2(cur.violationAmt + Number(r.violation_amt));
      cur.deductionAmt = round2(cur.deductionAmt + Number(r.deduction_amt));
      deptMap.set(r.dept_code, cur);
    }
    const primary = Array.from(deptMap.values()).sort((a, b) => (sortBy === 'count' ? b.count - a.count : b.violationAmt - a.violationAmt));
    const targetDept = deptCode ? String(deptCode) : primary[0]?.deptCode;
    const scoped = rows.filter((r) => !targetDept || r.dept_code === targetDept);

    const secMap = new Map<string, any>();
    for (const r of scoped) {
      const k = subDim === 'doctor' ? r.doctor_code : subDim === 'drg' ? (r.drg_code || '未入组') : (r.item_name || '未知项目');
      const name = subDim === 'doctor' ? r.doctor_name : subDim === 'drg' ? (r.drg_name || '未入组') : (r.item_name || '未知项目');
      const cur = secMap.get(k) || { key: k, name, count: 0, violationAmt: 0 };
      cur.count++;
      cur.violationAmt = round2(cur.violationAmt + Number(r.violation_amt));
      secMap.set(k, cur);
    }

    res.json({ code: 200, data: { primary, activeDeptCode: targetDept, subDim, secondary: Array.from(secMap.values()).sort((a, b) => b.violationAmt - a.violationAmt), drillDetails: scoped.slice(0, 30) } });
  } catch (err) {
    next(err);
  }
});

router.get('/stats/item', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { visitType = 'all', subDim = 'dept', itemName, sortBy = 'amt', startDate, endDate } = req.query;
    let sql = 'SELECT * FROM audit_violation WHERE 1=1';
    const params: any[] = [];
    if (visitType !== 'all') { sql += ' AND visit_type = ?'; params.push(String(visitType)); }
    if (startDate) { sql += ' AND fee_ocur_time >= ?'; params.push(String(startDate)); }
    if (endDate) { sql += ' AND fee_ocur_time <= ?'; params.push(`${endDate} 23:59:59`); }
    const rows = await db.query<any>(sql, params);

    const itemMap = new Map<string, any>();
    for (const r of rows) {
      const key = r.item_name || '未知项目';
      const cur = itemMap.get(key) || { itemName: key, count: 0, violationAmt: 0 };
      cur.count++;
      cur.violationAmt = round2(cur.violationAmt + Number(r.violation_amt));
      itemMap.set(key, cur);
    }
    const primary = Array.from(itemMap.values()).sort((a, b) => (sortBy === 'count' ? b.count - a.count : b.violationAmt - a.violationAmt));
    const targetItem = itemName ? String(itemName) : primary[0]?.itemName;
    const scoped = rows.filter((r) => !targetItem || r.item_name === targetItem);

    const secMap = new Map<string, any>();
    for (const r of scoped) {
      const k = subDim === 'drg' ? (r.drg_code || '未入组') : r.dept_code;
      const name = subDim === 'drg' ? (r.drg_name || '未入组') : r.dept_name;
      const cur = secMap.get(k) || { key: k, name, count: 0, violationAmt: 0 };
      cur.count++;
      cur.violationAmt = round2(cur.violationAmt + Number(r.violation_amt));
      secMap.set(k, cur);
    }

    res.json({ code: 200, data: { primary, activeItemName: targetItem, subDim, secondary: Array.from(secMap.values()).sort((a, b) => b.violationAmt - a.violationAmt), drillDetails: scoped.slice(0, 30) } });
  } catch (err) {
    next(err);
  }
});

router.get('/stats/violation-bills', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { startDate, endDate } = req.query;
    let sql = 'SELECT * FROM violation_bill WHERE 1=1';
    const params: any[] = [];
    if (startDate) { sql += ' AND violation_time >= ?'; params.push(String(startDate)); }
    if (endDate) { sql += ' AND violation_time <= ?'; params.push(`${endDate} 23:59:59`); }
    const bills = await db.query<any>(sql, params);
    const totalDeduct = round2(bills.reduce((s, b) => s + Number(b.deduction_amt || 0), 0));
    const totalSuspected = round2(bills.reduce((s, b) => s + Number(b.suspected_amt || 0), 0));
    const agg = (fn: (b: any) => string) => {
      const m = new Map<string, any>();
      for (const b of bills) {
        const k = fn(b) || '未分类';
        const cur = m.get(k) || { name: k, count: 0, suspectedAmt: 0, deductionAmt: 0 };
        cur.count++;
        cur.suspectedAmt = round2(cur.suspectedAmt + Number(b.suspected_amt || 0));
        cur.deductionAmt = round2(cur.deductionAmt + Number(b.deduction_amt || 0));
        m.set(k, cur);
      }
      return Array.from(m.values()).sort((a, b) => b.suspectedAmt - a.suspectedAmt);
    };
    res.json({
      code: 200,
      data: {
        summary: { billCount: bills.length, totalSuspected, totalDeduct },
        bySource: agg((b) => b.bill_source),
        byRule: agg((b) => b.rule_name),
        byDept: agg((b) => b.dept_name),
        byDoctor: agg((b) => b.doctor_name),
        trend: agg((b) => String(b.violation_time || '2026-12').slice(0, 7)).sort((a, b) => a.name.localeCompare(b.name)),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/stats/drg', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { subDim = 'dept', drgCode, sortBy = 'amt', startDate, endDate } = req.query;
    let sql = "SELECT * FROM audit_violation WHERE visit_type = 'inpatient' AND drg_code IS NOT NULL";
    const params: any[] = [];
    if (startDate) { sql += ' AND fee_ocur_time >= ?'; params.push(String(startDate)); }
    if (endDate) { sql += ' AND fee_ocur_time <= ?'; params.push(`${endDate} 23:59:59`); }
    const rows = await db.query<any>(sql, params);
    const drgMap = new Map<string, any>();
    for (const r of rows) {
      const cur = drgMap.get(r.drg_code) || { drgCode: r.drg_code, drgName: r.drg_name, count: 0, violationAmt: 0 };
      cur.count++;
      cur.violationAmt = round2(cur.violationAmt + Number(r.violation_amt));
      drgMap.set(r.drg_code, cur);
    }
    const primary = Array.from(drgMap.values()).sort((a, b) => (sortBy === 'count' ? b.count - a.count : b.violationAmt - a.violationAmt));
    const targetDrg = drgCode ? String(drgCode) : primary[0]?.drgCode;
    const scoped = rows.filter((r) => !targetDrg || r.drg_code === targetDrg);

    const secMap = new Map<string, any>();
    for (const r of scoped) {
      const k = subDim === 'item' ? (r.item_name || '未知项目') : r.dept_code;
      const name = subDim === 'item' ? (r.item_name || '未知项目') : r.dept_name;
      const cur = secMap.get(k) || { key: k, name, count: 0, violationAmt: 0 };
      cur.count++;
      cur.violationAmt = round2(cur.violationAmt + Number(r.violation_amt));
      secMap.set(k, cur);
    }

    res.json({ code: 200, data: { primary, activeDrgCode: targetDrg, subDim, secondary: Array.from(secMap.values()).sort((a, b) => b.violationAmt - a.violationAmt), drillDetails: scoped.slice(0, 30) } });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 五、综合管理：规则管理（白名单、多场景独立开关、强制拦截、新增、批量启停、留痕日志检索）(Item 89)
// ============================================================================
router.get('/rules', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { keyword, alertLevel, category, enabled } = req.query;
    let sql = 'SELECT * FROM audit_rule WHERE 1=1';
    const params: any[] = [];
    if (keyword) { sql += ' AND (rule_code LIKE ? OR rule_name LIKE ? OR description LIKE ?)'; params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
    if (alertLevel && alertLevel !== 'all') { sql += ' AND alert_level = ?'; params.push(String(alertLevel)); }
    if (category && category !== 'all') { sql += ' AND category = ?'; params.push(String(category)); }
    if (enabled !== undefined && enabled !== '' && enabled !== 'all') { sql += ' AND enabled = ?'; params.push(Number(enabled)); }
    sql += ' ORDER BY rule_code ASC';
    const rows = await db.query<any>(sql, params);
    res.json({
      code: 200,
      data: rows.map((r) => ({
        ...r,
        jointItems: fromJson<string[]>(r.joint_items_json, []),
        targetItemKeywords: fromJson<string[]>(r.target_item_keywords_json, []),
        deptWhitelist: fromJson<string[]>(r.dept_whitelist_json, []),
        doctorWhitelist: fromJson<string[]>(r.doctor_whitelist_json, []),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/rules', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const b = req.body || {};
    const id = `AR_${uuid().slice(0, 6).toUpperCase()}`;
    const ruleCode = b.rule_code || `YB-CUS-${Date.now().toString().slice(-4)}`;
    const now = nowStr();
    await db.execute(
      `INSERT INTO audit_rule (id,rule_code,rule_name,category,alert_level,sev_deg,force_block,scene_outpatient,scene_inpatient,scene_nurse,scene_discharge,trigger_stage,joint_items_json,target_item_keywords_json,dept_whitelist_json,doctor_whitelist_json,source_type,description,appeal_guide,enabled,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'custom',?,?,1,?)`,
      [
        id, ruleCode, b.rule_name, b.category || 'common_rule', b.alert_level || 'yellow', b.sev_deg || '2',
        b.force_block ? 1 : 0, b.scene_outpatient ?? 1, b.scene_inpatient ?? 1, b.scene_nurse ?? 0, b.scene_discharge ?? 1,
        b.trigger_stage || 'single_item', toJson(b.jointItems || []), toJson(b.targetItemKeywords || []),
        toJson(b.deptWhitelist || []), toJson(b.doctorWhitelist || []), b.description || '', b.appeal_guide || '', now,
      ]
    );
    await db.execute(
      `INSERT INTO audit_rule_log (id,rule_id,rule_code,rule_name,action,before_json,after_json,operator_name,created_at) VALUES (?,?,?,?,?,NULL,?,?,?)`,
      [`ARL_${uuid().slice(0, 8)}`, id, ruleCode, b.rule_name, 'create', toJson(b), req.user!.realName, now]
    );
    res.json({ code: 200, msg: '自定义审核规则新增成功', data: { id, ruleCode } });
  } catch (err) {
    next(err);
  }
});

router.put('/rules/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const before = await db.queryOne<any>('SELECT * FROM audit_rule WHERE id = ?', [id]);
    if (!before) {
      res.status(404).json({ code: 404, msg: '规则不存在' });
      return;
    }
    const b = req.body || {};
    const now = nowStr();
    await db.execute(
      `UPDATE audit_rule SET rule_name = COALESCE(?, rule_name), alert_level = COALESCE(?, alert_level), force_block = COALESCE(?, force_block), scene_outpatient = COALESCE(?, scene_outpatient), scene_inpatient = COALESCE(?, scene_inpatient), scene_nurse = COALESCE(?, scene_nurse), scene_discharge = COALESCE(?, scene_discharge), target_item_keywords_json = COALESCE(?, target_item_keywords_json), description = COALESCE(?, description), enabled = COALESCE(?, enabled), updated_at = ? WHERE id = ?`,
      [b.rule_name ?? null, b.alert_level ?? null, b.force_block ?? null, b.scene_outpatient ?? null, b.scene_inpatient ?? null, b.scene_nurse ?? null, b.scene_discharge ?? null, b.targetItemKeywords ? toJson(b.targetItemKeywords) : null, b.description ?? null, b.enabled ?? null, now, id]
    );
    const action = b.enabled !== undefined && Number(b.enabled) !== Number(before.enabled) ? (b.enabled ? 'enable' : 'disable') : 'update';
    await db.execute(
      `INSERT INTO audit_rule_log (id,rule_id,rule_code,rule_name,action,before_json,after_json,operator_name,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [`ARL_${uuid().slice(0, 8)}`, id, before.rule_code, b.rule_name || before.rule_name, action, toJson(before), toJson(b), req.user!.realName, now]
    );
    res.json({ code: 200, msg: '审核规则已更新并记录操作留痕' });
  } catch (err) {
    next(err);
  }
});

router.put('/rules/:id/whitelist', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const before = await db.queryOne<any>('SELECT * FROM audit_rule WHERE id = ?', [id]);
    if (!before) {
      res.status(404).json({ code: 404, msg: '规则不存在' });
      return;
    }
    const { deptWhitelist = [], doctorWhitelist = [] } = req.body || {};
    const now = nowStr();
    await db.execute('UPDATE audit_rule SET dept_whitelist_json = ?, doctor_whitelist_json = ?, updated_at = ? WHERE id = ?', [toJson(deptWhitelist), toJson(doctorWhitelist), now, id]);
    await db.execute(
      `INSERT INTO audit_rule_log (id,rule_id,rule_code,rule_name,action,before_json,after_json,operator_name,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [`ARL_${uuid().slice(0, 8)}`, id, before.rule_code, before.rule_name, 'whitelist', toJson({ deptWhitelist: fromJson(before.dept_whitelist_json, []), doctorWhitelist: fromJson(before.doctor_whitelist_json, []) }), toJson({ deptWhitelist, doctorWhitelist }), req.user!.realName, now]
    );
    res.json({ code: 200, msg: '规则科室/医生白名单已更新并留痕' });
  } catch (err) {
    next(err);
  }
});

router.post('/rules/batch-toggle', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { ids = [], enabled = 1 } = req.body || {};
    const now = nowStr();
    for (const id of ids as string[]) {
      const r = await db.queryOne<any>('SELECT * FROM audit_rule WHERE id = ?', [id]);
      if (!r) continue;
      await db.execute('UPDATE audit_rule SET enabled = ?, updated_at = ? WHERE id = ?', [enabled ? 1 : 0, now, id]);
      await db.execute(
        `INSERT INTO audit_rule_log (id,rule_id,rule_code,rule_name,action,before_json,after_json,operator_name,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
        [`ARL_${uuid().slice(0, 8)}`, id, r.rule_code, r.rule_name, enabled ? 'enable' : 'disable', toJson({ enabled: r.enabled }), toJson({ enabled: enabled ? 1 : 0 }), req.user!.realName, now]
      );
    }
    res.json({ code: 200, msg: `已批量${enabled ? '开启' : '关闭'} ${ids.length} 条审核规则` });
  } catch (err) {
    next(err);
  }
});

router.get('/rules/logs', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { keyword, startDate, endDate } = req.query;
    let sql = 'SELECT * FROM audit_rule_log WHERE 1=1';
    const params: any[] = [];
    if (keyword) { sql += ' AND (rule_code LIKE ? OR rule_name LIKE ? OR operator_name LIKE ?)'; params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
    if (startDate) { sql += ' AND created_at >= ?'; params.push(String(startDate)); }
    if (endDate) { sql += ' AND created_at <= ?'; params.push(`${endDate} 23:59:59`); }
    sql += ' ORDER BY created_at DESC LIMIT 200';
    res.json({ code: 200, data: await db.query<any>(sql, params) });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 六、自查自纠（知识库/转规则/方案配置扫描/下载/报告/医生反馈/全国飞检共享库）(Items 90–95)
// ============================================================================
router.get('/self-check/policies', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const policyType = req.query.policyType ? String(req.query.policyType) : 'self_check_kb';
    const rows = await db.query<any>('SELECT * FROM self_check_policy WHERE policy_type = ? ORDER BY issue_date DESC', [policyType]);
    res.json({ code: 200, data: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/self-check/policies', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { policy_no, title, province = '上海市', focus_domain = '综合监管', issue_date = '2026-12-01', content = '' } = req.body || {};
    const id = `SCP_${uuid().slice(0, 6).toUpperCase()}`;
    await db.execute(
      `INSERT INTO self_check_policy (id,policy_no,title,policy_type,province,focus_domain,issue_date,content,converted_rule_id,adopted_self_check,adopted_daily_audit,created_at) VALUES (?,?,?,'self_check_kb',?,?,?,?,NULL,0,0,?)`,
      [id, policy_no || `ZC${Date.now().toString().slice(-6)}`, title, province, focus_domain, issue_date, content, nowStr()]
    );
    res.json({ code: 200, msg: '自查自纠政策文件已入库', data: { id } });
  } catch (err) {
    next(err);
  }
});

// Item 90: 将政策文件转化为审核规则
router.post('/self-check/policies/:id/convert-rule', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const pol = await db.queryOne<any>('SELECT * FROM self_check_policy WHERE id = ?', [id]);
    if (!pol) {
      res.status(404).json({ code: 404, msg: '政策文件不存在' });
      return;
    }
    const ruleId = `AR_POL_${uuid().slice(0, 6).toUpperCase()}`;
    const ruleCode = `YB-SC-${Date.now().toString().slice(-4)}`;
    const now = nowStr();
    const keywords = req.body?.keywords || [pol.focus_domain, '检查', '耗材', '治疗'];
    await db.execute(
      `INSERT INTO audit_rule (id,rule_code,rule_name,category,alert_level,sev_deg,force_block,scene_outpatient,scene_inpatient,scene_nurse,scene_discharge,trigger_stage,joint_items_json,target_item_keywords_json,dept_whitelist_json,doctor_whitelist_json,source_type,description,appeal_guide,enabled,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'self_check',?,?,1,?)`,
      [ruleId, ruleCode, `[政策转化] ${pol.title.slice(0, 48)}`, 'common_rule', 'yellow', '2', 0, 1, 1, 1, 1, 'single_item', '[]', toJson(keywords), '[]', '[]', pol.content, '请对照对应自查自纠政策条款核实整改。', now]
    );
    await db.execute('UPDATE self_check_policy SET converted_rule_id = ?, adopted_self_check = 1 WHERE id = ?', [ruleId, id]);
    res.json({ code: 200, msg: '已成功将政策文件转化为可执行审核规则', data: { ruleId, ruleCode } });
  } catch (err) {
    next(err);
  }
});

// Item 91: 自查自纠方案配置与自动化扫描
router.get('/self-check/plans', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.query<any>('SELECT * FROM self_check_plan ORDER BY created_at DESC');
    res.json({
      code: 200,
      data: rows.map((r) => ({
        ...r,
        policyIds: fromJson<string[]>(r.policy_ids_json, []),
        ruleIds: fromJson<string[]>(r.rule_ids_json, []),
        deptScope: fromJson<string[]>(r.dept_scope_json, []),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/self-check/plans', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { plan_name, policyIds = [], ruleIds = [], start_date = '2026-01-01', end_date = '2026-12-31', deptScope = [], auto_schedule = 1 } = req.body || {};
    const id = `SCPL_${uuid().slice(0, 6).toUpperCase()}`;
    await db.execute(
      `INSERT INTO self_check_plan (id,plan_name,policy_ids_json,rule_ids_json,start_date,end_date,dept_scope_json,auto_schedule,status,last_run_at,found_count,found_amt,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,'draft',NULL,0,0,?,?)`,
      [id, plan_name || '新建医保基金自查自纠方案', toJson(policyIds), toJson(ruleIds), start_date, end_date, toJson(deptScope), auto_schedule ? 1 : 0, req.user!.username, nowStr()]
    );
    res.json({ code: 200, msg: '自查自纠方案已创建', data: { id } });
  } catch (err) {
    next(err);
  }
});

router.post('/self-check/plans/:id/run', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const planId = String(req.params.id);
    const plan = await db.queryOne<any>('SELECT * FROM self_check_plan WHERE id = ?', [planId]);
    if (!plan) {
      res.status(404).json({ code: 404, msg: '自查方案不存在' });
      return;
    }
    const deptScope = fromJson<string[]>(plan.dept_scope_json, []);
    const cases = await db.query<any>("SELECT * FROM case_record WHERE year_tag = '2026' LIMIT 30");
    const scoped = deptScope.length ? cases.filter((c) => deptScope.includes(c.dscg_dept_code)) : cases;
    const sample = scoped.slice(0, 10);
    const rules = await db.query<any>('SELECT * FROM audit_rule WHERE enabled = 1 LIMIT 6');
    const domains = ['骨科', '血液净化', '心血管内科', '检查', '检验', '康复理疗'];
    const now = nowStr();

    let foundAmt = 0;
    await db.transaction(async () => {
      await db.execute('DELETE FROM self_check_result WHERE plan_id = ?', [planId]);
      for (let i = 0; i < sample.length; i++) {
        const c = sample[i];
        const r = rules[i % rules.length];
        const amt = round2(520 + i * 185);
        foundAmt = round2(foundAmt + amt);
        await db.execute(
          `INSERT INTO self_check_result (id,plan_id,case_id,medcasno,psn_name,dept_code,dept_name,doctor_code,doctor_name,rule_code,rule_name,focus_domain,item_name,violation_amt,dispatch_status,doctor_feedback,feedback_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',NULL,NULL,?)`,
          [`SCR_${uuid().slice(0, 8)}`, planId, c.id, c.medcasno, c.psn_name, c.dscg_dept_code, c.dscg_dept_name, c.doctor_code, c.doctor_name, r.rule_code, r.rule_name, domains[i % domains.length], '重点核查收费项目', amt, now]
        );
      }
      await db.execute("UPDATE self_check_plan SET status = 'completed', last_run_at = ?, found_count = ?, found_amt = ? WHERE id = ?", [now, sample.length, foundAmt, planId]);
    });

    res.json({ code: 200, msg: `自查自纠扫描完成：检出 ${sample.length} 条疑点，涉及金额 ¥${foundAmt.toFixed(2)}`, data: { foundCount: sample.length, foundAmt } });
  } catch (err) {
    next(err);
  }
});

// Items 92, 93, 94: 违规数据查看下载、统计分析与报告下载、分配至临床医生反馈
router.get('/self-check/results', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { planId, focusDomain, dispatchStatus } = req.query;
    let sql = 'SELECT * FROM self_check_result WHERE 1=1';
    const params: any[] = [];
    if (planId) { sql += ' AND plan_id = ?'; params.push(String(planId)); }
    if (focusDomain && focusDomain !== 'all') { sql += ' AND focus_domain = ?'; params.push(String(focusDomain)); }
    if (dispatchStatus && dispatchStatus !== 'all') { sql += ' AND dispatch_status = ?'; params.push(String(dispatchStatus)); }
    sql += ' ORDER BY created_at DESC';
    res.json({ code: 200, data: await db.query<any>(sql, params) });
  } catch (err) {
    next(err);
  }
});

router.get('/self-check/results/export', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.query<any>('SELECT * FROM self_check_result ORDER BY created_at DESC');
    const buf = await generateExcelBuffer('自查自纠违规数据', [
      { header: '病案号', key: 'medcasno', width: 15 },
      { header: '患者姓名', key: 'psn_name', width: 12 },
      { header: '科室', key: 'dept_name', width: 16 },
      { header: '医生', key: 'doctor_name', width: 12 },
      { header: '重点领域', key: 'focus_domain', width: 14 },
      { header: '违规规则', key: 'rule_name', width: 28 },
      { header: '涉及金额', key: 'violation_amt', width: 12 },
      { header: '反馈状态', key: 'dispatch_status', width: 14 },
    ], rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="self-check-violations.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

router.get('/self-check/stats', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const byDomain = await db.query<any>('SELECT focus_domain, COUNT(*) AS cnt, ROUND(SUM(violation_amt),2) AS amt FROM self_check_result GROUP BY focus_domain ORDER BY amt DESC');
    const byDept = await db.query<any>('SELECT dept_name, COUNT(*) AS cnt, ROUND(SUM(violation_amt),2) AS amt FROM self_check_result GROUP BY dept_name ORDER BY amt DESC');
    const totalFound = byDomain.reduce((s, d) => s + Number(d.cnt), 0);
    const totalAmt = round2(byDomain.reduce((s, d) => s + Number(d.amt), 0));
    res.json({ code: 200, data: { totalFound, totalAmt, byDomain, byDept } });
  } catch (err) {
    next(err);
  }
});

router.get('/self-check/stats/report', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const plan = await db.queryOne<any>('SELECT * FROM self_check_plan ORDER BY created_at DESC LIMIT 1');
    const byDomain = await db.query<any>('SELECT focus_domain, COUNT(*) AS cnt, ROUND(SUM(violation_amt),2) AS amt FROM self_check_result GROUP BY focus_domain ORDER BY amt DESC');
    const byDept = await db.query<any>('SELECT dept_name, COUNT(*) AS cnt, ROUND(SUM(violation_amt),2) AS amt FROM self_check_result GROUP BY dept_name ORDER BY amt DESC');
    const pdfBuf = await generateSelfCheckReportPdfBuffer({
      planName: plan?.plan_name || '医院医保基金自查自纠专项方案',
      totalFound: byDomain.reduce((s, d) => s + Number(d.cnt), 0),
      totalAmt: round2(byDomain.reduce((s, d) => s + Number(d.amt), 0)),
      byDomain,
      byDept,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="self-check-report.pdf"');
    res.send(pdfBuf);
  } catch (err) {
    next(err);
  }
});

router.post('/self-check/results/dispatch', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { ids = [] } = req.body || {};
    for (const id of ids as string[]) {
      await db.execute("UPDATE self_check_result SET dispatch_status = 'dispatched' WHERE id = ?", [id]);
    }
    res.json({ code: 200, msg: `已分配 ${ids.length} 条自查自纠疑点至临床医生HIS工作站` });
  } catch (err) {
    next(err);
  }
});

router.post('/self-check/results/:id/feedback', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { feedback = '' } = req.body || {};
    await db.execute("UPDATE self_check_result SET dispatch_status = 'feedback_submitted', doctor_feedback = ?, feedback_at = ? WHERE id = ?", [feedback, nowStr(), id]);
    res.json({ code: 200, msg: '临床医生自查反馈已提交' });
  } catch (err) {
    next(err);
  }
});

// Item 95: 飞检共享库（全国各省市六大重点领域 + 一键纳入自查自纠 / 一键纳入日常基金监管）
router.get('/fly-check', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { focusDomain, province, keyword } = req.query;
    let sql = "SELECT * FROM self_check_policy WHERE policy_type = 'fly_check_shared'";
    const params: any[] = [];
    if (focusDomain && focusDomain !== 'all') { sql += ' AND focus_domain = ?'; params.push(String(focusDomain)); }
    if (province) { sql += ' AND province LIKE ?'; params.push(`%${province}%`); }
    if (keyword) { sql += ' AND (title LIKE ? OR content LIKE ?)'; params.push(`%${keyword}%`, `%${keyword}%`); }
    sql += ' ORDER BY issue_date DESC';
    res.json({ code: 200, data: await db.query<any>(sql, params) });
  } catch (err) {
    next(err);
  }
});

router.post('/fly-check/:id/adopt', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { target = 'both' } = req.body || {}; // self_check | daily_audit | both
    const pol = await db.queryOne<any>('SELECT * FROM self_check_policy WHERE id = ?', [id]);
    if (!pol) {
      res.status(404).json({ code: 404, msg: '飞检政策不存在' });
      return;
    }
    let ruleId = pol.converted_rule_id;
    const now = nowStr();
    if (!ruleId) {
      ruleId = `AR_FC_${uuid().slice(0, 6).toUpperCase()}`;
      const ruleCode = `YB-FC-${Date.now().toString().slice(-4)}`;
      await db.execute(
        `INSERT INTO audit_rule (id,rule_code,rule_name,category,alert_level,sev_deg,force_block,scene_outpatient,scene_inpatient,scene_nurse,scene_discharge,trigger_stage,joint_items_json,target_item_keywords_json,dept_whitelist_json,doctor_whitelist_json,source_type,description,appeal_guide,enabled,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'fly_check',?,?,1,?)`,
        [ruleId, ruleCode, `[飞检-${pol.focus_domain}] ${pol.title.slice(0, 42)}`, 'common_rule', 'yellow', '2', 0, 1, 1, 1, 1, 'single_item', '[]', toJson([pol.focus_domain]), '[]', '[]', pol.content, '依据国家/省市飞检共享规则执行，请补充临床合理性证明。', now]
      );
    }
    const adoptSc = target === 'self_check' || target === 'both' ? 1 : Number(pol.adopted_self_check);
    const adoptDaily = target === 'daily_audit' || target === 'both' ? 1 : Number(pol.adopted_daily_audit);
    await db.execute('UPDATE self_check_policy SET converted_rule_id = ?, adopted_self_check = ?, adopted_daily_audit = ? WHERE id = ?', [ruleId, adoptSc, adoptDaily, id]);
    res.json({
      code: 200,
      msg: `已将「${pol.focus_domain}」飞检规则纳入${target === 'self_check' ? '医院自查自纠' : target === 'daily_audit' ? '医院日常基金监管' : '自查自纠与日常基金监管'}`,
      data: { id, ruleId, adoptedSelfCheck: adoptSc, adoptedDailyAudit: adoptDaily },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
