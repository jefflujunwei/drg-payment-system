import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuid } from 'uuid';
import { env } from '../../config/env';
import { getDb, fromJson, toJson, nowStr } from '../../db/adapter';
import { requireAuth, recordAuditLog } from '../../middleware/authMiddleware';
import { predictDrgGroup, compareSettlementMethods } from '../../engines/drgGrouper';
import { runQcForCase } from '../../engines/qcEngine';
import { runRealtimeAudit } from '../../engines/auditEngine';
import { generateExcelBuffer, parseTabularOrXmlFile } from '../../engines/docGenerator';

const router = Router();
const uploadMem = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const appealStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = path.join(env.uploadDir, 'settlement-appeals');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.bin';
    cb(null, `SA_${Date.now()}_${uuid().slice(0, 6)}${ext}`);
  },
});
const uploadAppealFiles = multer({ storage: appealStorage, limits: { fileSize: 15 * 1024 * 1024 } });

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ============================================================================
// Wanda 6001 Real-Time Pre-Grouping & Supervision API (mounted also at /zfjg/prior)
// ============================================================================
export async function handleWandaPriorApi(req: any, res: any, next: any) {
  try {
    const { mdtrt = {}, diaglist = [], operlist = [], paylist = {}, feelist = [], apinode = '3' } = req.body || {};
    const mainDiagObj = diaglist.find((d: any) => String(d.maindiag_flag) === '1') || diaglist[0];
    const mainDiagCode = mainDiagObj?.diag_code || 'C22.000';
    const otherDiagCodes = diaglist.filter((d: any) => d !== mainDiagObj).map((d: any) => d.diag_code);
    const operCodes = operlist.map((o: any) => o.oper_code).filter(Boolean);
    const totalFee = Number(paylist.zfy || feelist.reduce((s: number, f: any) => s + Number(f.det_item_fee_sumamt || 0), 0) || 28500);
    const iptDays = Number(mdtrt.act_ipt_days || 8);

    const drgPrediction = String(apinode) === '1'
      ? null
      : await predictDrgGroup({
          mainDiagCode,
          otherDiagCodes,
          operCodes,
          totalFee,
          iptDays,
          tcmFee: Number(paylist.zyzlf || 0) + Number(paylist.zcyf || 0),
        });

    const auditResult = String(apinode) === '2'
      ? null
      : await runRealtimeAudit({
          medcasno: mdtrt.ipt_otp_no || mdtrt.mdtrt_id || 'HIS_RT_001',
          psnName: mdtrt.psn_name || '张三',
          gend: String(mdtrt.gend || '1'),
          age: Number(mdtrt.age || 52),
          visitType: String(mdtrt.med_type) === '11' ? 'outpatient' : 'inpatient',
          scene: String(mdtrt.med_type) === '11' ? 'outpatient_rx' : 'inpatient_order',
          deptCode: mdtrt.adm_caty || 'D01',
          deptName: mdtrt.adm_caty_name || '肝外一科',
          doctorCode: mdtrt.chfpdr_code || 'DR02',
          doctorName: mdtrt.chfpdr_name || '李明浩',
          mainDiagCode,
          otherDiagCodes,
          operCodes,
          totalFee,
          iptDays,
          items: feelist.map((f: any) => ({
            itemCode: f.hilist_code || f.medins_list_code || 'ITEM01',
            itemName: f.hilist_name || f.medins_list_name || '医疗项目',
            qty: Number(f.cnt || 1),
            unitPrice: Number(f.pric || 0),
            amount: Number(f.det_item_fee_sumamt || 0),
          })),
          includeDrg: false,
          persistLog: true,
        });

    const embedUrl = `${env.publicBaseUrl}/embed/drg-prior?mdtrt_id=${encodeURIComponent(mdtrt.mdtrt_id || 'DEMO')}&apinode=${apinode}`;
    res.json({
      code: 200,
      data: embedUrl,
      msg: '请求成功',
      result: {
        apinode: String(apinode),
        patient: {
          mdtrtId: mdtrt.mdtrt_id || 'DEMO',
          psnName: mdtrt.psn_name || '张三',
          gend: mdtrt.gend || '1',
          age: mdtrt.age || 52,
          deptName: mdtrt.adm_caty_name || '肝外一科',
          iptDays,
          totalFee,
        },
        preGroup: drgPrediction,
        supervision: auditResult,
        expenseStructure: {
          actual: {
            medical: Number(paylist.ylf || round2(totalFee * 0.24)),
            tech: Number(paylist.yjf || round2(totalFee * 0.18)),
            drug: Number(paylist.ypf || round2(totalFee * 0.28)),
            consumable: Number(paylist.hcf || round2(totalFee * 0.22)),
            nursing: Number(paylist.hlf || round2(totalFee * 0.05)),
            other: Number(paylist.qtf || round2(totalFee * 0.03)),
          },
          benchmark: drgPrediction
            ? {
                medical: round2(drgPrediction.stdFee * 0.22),
                tech: round2(drgPrediction.stdFee * 0.17),
                drug: round2(drgPrediction.stdFee * 0.26),
                consumable: round2(drgPrediction.stdFee * 0.24),
                nursing: round2(drgPrediction.stdFee * 0.06),
                other: round2(drgPrediction.stdFee * 0.05),
              }
            : null,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

// ============================================================================
// 一、在院管理 (Items 1–7)
// ============================================================================

// Item 1: 分组预测
router.get('/inpatient/predict/:caseId', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const caseId = String(req.params.caseId);
    const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [caseId]);
    if (!c) {
      res.status(404).json({ code: 404, msg: '病例不存在' });
      return;
    }
    const diags = await db.query<any>('SELECT * FROM case_diag WHERE case_id = ? AND source_doc = ? ORDER BY sort_no ASC', [caseId, 'emr']);
    const opers = await db.query<any>('SELECT * FROM case_oper WHERE case_id = ? AND source_doc = ? ORDER BY sort_no ASC', [caseId, 'emr']);
    const mainDiag = diags.find((d) => Number(d.is_main) === 1)?.diag_code || c.main_diag_code;
    const otherDiags = diags.filter((d) => Number(d.is_main) !== 1).map((d) => d.diag_code);
    const operCodes = opers.map((o) => o.oper_code);

    const prediction = await predictDrgGroup({
      mainDiagCode: mainDiag,
      otherDiagCodes: otherDiags,
      operCodes,
      totalFee: Number(c.total_fee),
      iptDays: Number(c.act_ipt_days),
      tcmFee: Number(c.tcm_fee),
    });
    const qc = await runQcForCase(caseId, 'emr');
    const violations = await db.query<any>('SELECT * FROM audit_violation WHERE case_id = ? ORDER BY created_at DESC LIMIT 10', [caseId]);

    res.json({ code: 200, data: { caseInfo: c, diags, opers, prediction, qc, violations } });
  } catch (err) {
    next(err);
  }
});

// Item 2: 模拟分组 (主次诊断/手术顺序调整、主诊智能推荐手术、国家版CC/MCC标识、前后对比)
router.post('/inpatient/simulate', requireAuth, async (req, res, next) => {
  try {
    const { caseId, mainDiagCode, otherDiagCodes = [], operCodes = [], totalFee, iptDays, tcmFee, applyPolicies = true } = req.body || {};
    if (!mainDiagCode) {
      res.status(400).json({ code: 400, msg: '请选择主要诊断编码' });
      return;
    }
    const db = getDb();
    let before: any = null;
    let feeToUse = Number(totalFee || 0);
    let daysToUse = Number(iptDays || 8);
    if (caseId) {
      const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [caseId]);
      if (c) {
        if (!feeToUse) feeToUse = Number(c.total_fee);
        if (!iptDays) daysToUse = Number(c.act_ipt_days);
        const origDiags = await db.query<any>('SELECT * FROM case_diag WHERE case_id = ? AND source_doc = ?', [caseId, 'emr']);
        const origOpers = await db.query<any>('SELECT * FROM case_oper WHERE case_id = ? AND source_doc = ?', [caseId, 'emr']);
        before = await predictDrgGroup({
          mainDiagCode: origDiags.find((d) => Number(d.is_main) === 1)?.diag_code || c.main_diag_code,
          otherDiagCodes: origDiags.filter((d) => Number(d.is_main) !== 1).map((d) => d.diag_code),
          operCodes: origOpers.map((o) => o.oper_code),
          totalFee: feeToUse,
          iptDays: daysToUse,
          tcmFee: Number(c.tcm_fee),
          applyPolicies,
        });
      }
    }
    const after = await predictDrgGroup({
      mainDiagCode,
      otherDiagCodes,
      operCodes,
      totalFee: feeToUse || 28000,
      iptDays: daysToUse,
      tcmFee: Number(tcmFee || 0),
      applyPolicies,
    });
    res.json({
      code: 200,
      data: {
        before,
        after,
        diff: before
          ? {
              rwDelta: round2(after.rw - before.rw),
              stdFeeDelta: round2(after.stdFee - before.stdFee),
              surplusDelta: round2(after.surplusAmt - before.surplusAmt),
              groupChanged: before.drgCode !== after.drgCode,
            }
          : null,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Item 3: 目标分组
router.post('/inpatient/target-group', requireAuth, async (req, res, next) => {
  try {
    const { caseId, targetDrgCode, totalFee, iptDays } = req.body || {};
    const db = getDb();
    const target = await db.queryOne<any>('SELECT * FROM drg_catalog WHERE drg_code = ?', [targetDrgCode]);
    if (!target) {
      res.status(404).json({ code: 404, msg: '本地目录中未找到所选目标分组' });
      return;
    }
    let fee = Number(totalFee || 26000);
    let days = Number(iptDays || 8);
    let currentDrg = null;
    if (caseId) {
      const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [caseId]);
      if (c) {
        fee = Number(c.total_fee);
        days = Number(c.act_ipt_days);
        currentDrg = { drgCode: c.drg_code, drgName: c.drg_name, rw: Number(c.rw), stdFee: Number(c.std_fee), surplusAmt: Number(c.surplus_amt) };
      }
    }
    const stdFee = Number(target.std_fee);
    const feeRatio = stdFee > 0 ? round2(fee / stdFee) : 1;
    const estSurplus = round2(stdFee - fee);
    res.json({
      code: 200,
      data: {
        currentDrg,
        targetDrg: {
          drgCode: target.drg_code,
          drgName: target.drg_name,
          mdcCode: target.mdc_code,
          mdcName: target.mdc_name,
          groupType: target.group_type,
          rw: Number(target.rw),
          stdFee,
          stdDays: Number(target.std_days),
          isBaseGroup: Number(target.is_base_group) === 1,
          actualFee: fee,
          actualDays: days,
          feeRatio,
          estSurplus,
          surplusDelta: currentDrg ? round2(estSurplus - currentDrg.surplusAmt) : 0,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

// Item 4 (黄): 多种结算方式对比查看
router.post('/inpatient/compare-settlement', requireAuth, async (req, res, next) => {
  try {
    const { caseId, mainDiagCode, otherDiagCodes = [], operCodes = [], totalFee, iptDays, tcmFee, deptCategory } = req.body || {};
    const db = getDb();
    let input: any = { mainDiagCode, otherDiagCodes, operCodes, totalFee: Number(totalFee || 28000), iptDays: Number(iptDays || 8), tcmFee: Number(tcmFee || 0), deptCategory };
    if (caseId) {
      const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [caseId]);
      if (c) {
        const dept = await db.queryOne<any>('SELECT dept_category FROM sys_dept WHERE code = ?', [c.dscg_dept_code]);
        const diags = await db.query<any>('SELECT * FROM case_diag WHERE case_id = ? AND source_doc = ?', [caseId, 'emr']);
        const opers = await db.query<any>('SELECT * FROM case_oper WHERE case_id = ? AND source_doc = ?', [caseId, 'emr']);
        input = {
          mainDiagCode: mainDiagCode || diags.find((d) => Number(d.is_main) === 1)?.diag_code || c.main_diag_code,
          otherDiagCodes: otherDiagCodes.length ? otherDiagCodes : diags.filter((d) => Number(d.is_main) !== 1).map((d) => d.diag_code),
          operCodes: operCodes.length ? operCodes : opers.map((o) => o.oper_code),
          totalFee: totalFee ? Number(totalFee) : Number(c.total_fee),
          iptDays: iptDays ? Number(iptDays) : Number(c.act_ipt_days),
          tcmFee: tcmFee !== undefined ? Number(tcmFee) : Number(c.tcm_fee),
          deptCategory: deptCategory || dept?.dept_category || 'surgical',
        };
      }
    }
    const result = await compareSettlementMethods(input);
    res.json({ code: 200, data: result });
  } catch (err) {
    next(err);
  }
});

// Item 5: 费用明细（含费用结构与院内标杆值 + 下钻各费用项目明细）
router.get('/inpatient/fees/:caseId', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const caseId = String(req.params.caseId);
    const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [caseId]);
    if (!c) {
      res.status(404).json({ code: 404, msg: '病例不存在' });
      return;
    }
    const category = req.query.category ? String(req.query.category) : null;
    const items = category
      ? await db.query<any>('SELECT * FROM case_fee_item WHERE case_id = ? AND fee_category = ? ORDER BY det_item_fee_sumamt DESC', [caseId, category])
      : await db.query<any>('SELECT * FROM case_fee_item WHERE case_id = ? ORDER BY fee_category ASC, det_item_fee_sumamt DESC', [caseId]);

    const bench = await db.queryOne<any>(
      `SELECT AVG(drug_fee) AS drug_fee, AVG(consumable_fee) AS consumable_fee, AVG(exam_lab_fee) AS exam_lab_fee, AVG(medical_service_fee) AS medical_service_fee, AVG(nursing_fee) AS nursing_fee, AVG(tcm_fee) AS tcm_fee, AVG(total_fee) AS total_fee FROM case_record WHERE drg_code = ?`,
      [c.drg_code || '']
    );

    const structure = [
      { category: 'drug', label: '药品费', actual: Number(c.drug_fee), benchmark: round2(Number(bench?.drug_fee || c.std_fee * 0.26)) },
      { category: 'consumable', label: '耗材费', actual: Number(c.consumable_fee), benchmark: round2(Number(bench?.consumable_fee || c.std_fee * 0.24)) },
      { category: 'exam_lab', label: '检查检验费', actual: Number(c.exam_lab_fee), benchmark: round2(Number(bench?.exam_lab_fee || c.std_fee * 0.18)) },
      { category: 'medical', label: '医疗服务费', actual: Number(c.medical_service_fee), benchmark: round2(Number(bench?.medical_service_fee || c.std_fee * 0.22)) },
      { category: 'nursing', label: '护理费', actual: Number(c.nursing_fee), benchmark: round2(Number(bench?.nursing_fee || c.std_fee * 0.06)) },
      { category: 'tcm', label: '中医及其他费', actual: round2(Number(c.tcm_fee) + Number(c.other_fee)), benchmark: round2(Number(bench?.tcm_fee || c.std_fee * 0.04)) },
    ].map((s) => ({
      ...s,
      ratio: Number(c.total_fee) > 0 ? round2((s.actual / Number(c.total_fee)) * 100) : 0,
      overBenchmark: s.actual > s.benchmark,
    }));

    res.json({ code: 200, data: { caseInfo: c, structure, items } });
  } catch (err) {
    next(err);
  }
});

// Item 6 (黄): 在院监测分析（支持自定义指标配置、多维筛选与导出）
async function queryMonitorCases(query: any) {
  const db = getDb();
  let sql = `SELECT c.*,
    (SELECT COUNT(*) FROM qc_issue q WHERE q.case_id = c.id AND q.status = 'open') AS qc_issue_count,
    (SELECT COUNT(*) FROM audit_violation av WHERE av.case_id = c.id) AS audit_warn_count
    FROM case_record c WHERE c.year_tag = '2026'`;
  const params: any[] = [];
  if (query.caseStage && query.caseStage !== 'all') {
    sql += ' AND c.case_stage = ?';
    params.push(String(query.caseStage));
  }
  if (query.insutype) {
    sql += ' AND c.insutype = ?';
    params.push(String(query.insutype));
  }
  if (query.clrWay) {
    sql += ' AND c.clr_way = ?';
    params.push(String(query.clrWay));
  }
  if (query.deptCode) {
    sql += ' AND c.dscg_dept_code = ?';
    params.push(String(query.deptCode));
  }
  if (query.wardName) {
    sql += ' AND c.ward_name LIKE ?';
    params.push(`%${query.wardName}%`);
  }
  if (query.medGroupCode) {
    sql += ' AND c.med_group_code = ?';
    params.push(String(query.medGroupCode));
  }
  if (query.doctorCode) {
    sql += ' AND c.doctor_code = ?';
    params.push(String(query.doctorCode));
  }
  if (query.onlyAbnormal === '1' || query.onlyAbnormal === 'true') {
    sql += " AND (c.case_type != 'normal' OR c.surplus_amt < 0 OR EXISTS(SELECT 1 FROM qc_issue q WHERE q.case_id = c.id AND q.status = 'open'))";
  }
  if (query.keyword) {
    sql += ' AND (c.psn_name LIKE ? OR c.medcasno LIKE ? OR c.ipt_otp_no LIKE ? OR c.drg_code LIKE ?)';
    params.push(`%${query.keyword}%`, `%${query.keyword}%`, `%${query.keyword}%`, `%${query.keyword}%`);
  }
  sql += ' ORDER BY CASE c.case_stage WHEN \'in_hospital\' THEN 1 WHEN \'pre_submit\' THEN 2 WHEN \'submitted\' THEN 3 ELSE 4 END, c.adm_time DESC';
  const rows = await db.query<any>(sql, params);
  return rows.map((r) => {
    const warnings: string[] = [];
    if (r.case_type === 'high_outlier') warnings.push('费用超高倍率预警');
    if (r.case_type === 'low_outlier') warnings.push('费用超低倍率预警');
    if (r.case_type === 'ungrouped') warnings.push('未入组风险');
    if (Number(r.surplus_amt) < -2000) warnings.push('预计超支预警');
    if (Number(r.qc_issue_count) > 0) warnings.push(`首页书写/质控异常(${r.qc_issue_count})`);
    if (Number(r.audit_warn_count) > 0) warnings.push(`医保不合理行为预警(${r.audit_warn_count})`);
    return { ...r, warnings, hasAbnormal: warnings.length > 0 };
  });
}

router.get('/inpatient/monitor', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const allRows = await queryMonitorCases(req.query);
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize || 20)));
    const paged = allRows.slice((page - 1) * pageSize, page * pageSize);
    const cfg = await db.queryOne<any>('SELECT config_value_json FROM sys_kv_config WHERE config_key = ?', ['inpatient_monitor_indicators']);

    const summary = {
      total: allRows.length,
      inHospital: allRows.filter((r) => r.case_stage === 'in_hospital').length,
      preSubmit: allRows.filter((r) => r.case_stage === 'pre_submit').length,
      submitted: allRows.filter((r) => r.case_stage === 'submitted').length,
      abnormalCount: allRows.filter((r) => r.hasAbnormal).length,
      overBudgetCount: allRows.filter((r) => Number(r.surplus_amt) < 0).length,
    };

    res.json({
      code: 200,
      data: {
        summary,
        indicators: fromJson<string[]>(cfg?.config_value_json, []),
        list: paged,
        total: allRows.length,
        page,
        pageSize,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/inpatient/monitor/indicators', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const cfg = await db.queryOne<any>('SELECT config_value_json FROM sys_kv_config WHERE config_key = ?', ['inpatient_monitor_indicators']);
    res.json({
      code: 200,
      data: {
        selected: fromJson<string[]>(cfg?.config_value_json, []),
        available: [
          { key: 'drg_code', label: '预测DRG编码' },
          { key: 'rw', label: '权重(RW)' },
          { key: 'std_fee', label: 'DRG支付标准' },
          { key: 'total_fee', label: '当前总费用' },
          { key: 'surplus_amt', label: '预计盈亏' },
          { key: 'fee_ratio', label: '费用偏差倍数' },
          { key: 'act_ipt_days', label: '住院天数' },
          { key: 'drug_fee', label: '药品费' },
          { key: 'consumable_fee', label: '耗材费' },
          { key: 'warning_level', label: '综合风险预警' },
        ],
      },
    });
  } catch (err) {
    next(err);
  }
});

router.put('/inpatient/monitor/indicators', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { indicators = [] } = req.body || {};
    await db.execute(
      `UPDATE sys_kv_config SET config_value_json = ?, updated_at = ? WHERE config_key = ?`,
      [toJson(indicators), nowStr(), 'inpatient_monitor_indicators']
    );
    await recordAuditLog(req, 'drg_ops', 'update_monitor_indicators', 'inpatient_monitor_indicators', indicators);
    res.json({ code: 200, msg: '监测展示指标已保存' });
  } catch (err) {
    next(err);
  }
});

router.get('/inpatient/monitor/export', requireAuth, async (req, res, next) => {
  try {
    const rows = await queryMonitorCases(req.query);
    const buf = await generateExcelBuffer(
      '在院DRG监测分析',
      [
        { header: '病案号', key: 'medcasno', width: 16 },
        { header: '患者姓名', key: 'psn_name', width: 12 },
        { header: '病例阶段', key: 'case_stage', width: 14 },
        { header: '科室', key: 'dscg_dept_name', width: 16 },
        { header: '医疗组', key: 'med_group_name', width: 18 },
        { header: '主诊医生', key: 'doctor_name', width: 12 },
        { header: '预测DRG组', key: 'drg_code', width: 12 },
        { header: '权重RW', key: 'rw', width: 10 },
        { header: '当前总费用', key: 'total_fee', width: 14 },
        { header: 'DRG标杆费用', key: 'std_fee', width: 14 },
        { header: '预计结余', key: 'surplus_amt', width: 14 },
        { header: '风险预警说明', key: 'warnText', width: 34 },
      ],
      rows.map((r) => ({ ...r, warnText: r.warnings.join('；') || '正常' }))
    );
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="inpatient-monitor.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

// Item 7: 本地政策适配
router.get('/inpatient/policies', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.query<any>('SELECT * FROM local_policy_rule ORDER BY policy_type ASC, code ASC');
    res.json({ code: 200, data: rows.map((r) => ({ ...r, matchCodes: fromJson<string[]>(r.match_codes_json, []) })) });
  } catch (err) {
    next(err);
  }
});

router.post('/inpatient/policies', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { policy_type, code, name, matchCodes = [], extra_amount = 0, reimburse_ratio = 1, fixed_price = 0, region_name = '上海市', effective_date = '2026-01-01', description = '' } = req.body || {};
    const id = `POL_${uuid().slice(0, 6).toUpperCase()}`;
    await db.execute(
      `INSERT INTO local_policy_rule (id,policy_type,code,name,match_codes_json,extra_amount,reimburse_ratio,fixed_price,region_name,enabled,effective_date,description,updated_at) VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?)`,
      [id, policy_type, code, name, toJson(matchCodes), extra_amount, reimburse_ratio, fixed_price, region_name, effective_date, description, nowStr()]
    );
    res.json({ code: 200, msg: '本地政策规则新增成功', data: { id } });
  } catch (err) {
    next(err);
  }
});

router.put('/inpatient/policies/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { name, matchCodes, extra_amount, reimburse_ratio, fixed_price, enabled, description } = req.body || {};
    await db.execute(
      `UPDATE local_policy_rule SET name = COALESCE(?, name), match_codes_json = COALESCE(?, match_codes_json), extra_amount = COALESCE(?, extra_amount), reimburse_ratio = COALESCE(?, reimburse_ratio), fixed_price = COALESCE(?, fixed_price), enabled = COALESCE(?, enabled), description = COALESCE(?, description), updated_at = ? WHERE id = ?`,
      [name ?? null, matchCodes ? toJson(matchCodes) : null, extra_amount ?? null, reimburse_ratio ?? null, fixed_price ?? null, enabled ?? null, description ?? null, nowStr(), id]
    );
    res.json({ code: 200, msg: '本地政策规则已更新' });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 二、DRG 运营分析 (Items 8–14)
// ============================================================================

// Item 8: DRG 驾驶舱
router.get('/analytics/cockpit', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const year = String(req.query.year || '2026');
    const caseTypeFilter = req.query.caseType ? String(req.query.caseType) : null;
    const rwBinsRaw = req.query.rwBins ? String(req.query.rwBins) : '0,1,2,3,5';
    const rwBounds = rwBinsRaw.split(',').map(Number).filter((n) => !Number.isNaN(n)).sort((a, b) => a - b);

    const casesCur = await db.query<any>('SELECT * FROM case_record WHERE year_tag = ?', [year]);
    const casesPrev = await db.query<any>('SELECT * FROM case_record WHERE year_tag = ?', [String(Number(year) - 1)]);
    const filtered = caseTypeFilter && caseTypeFilter !== 'all' ? casesCur.filter((c) => c.case_type === caseTypeFilter) : casesCur;

    const totalCases = casesCur.length;
    const groupedCases = casesCur.filter((c) => c.drg_code);
    const distinctDrgs = new Set(groupedCases.map((c) => c.drg_code)).size;
    const totalRw = round2(groupedCases.reduce((s, c) => s + Number(c.rw || 0), 0));
    const cmi = groupedCases.length > 0 ? round2(totalRw / groupedCases.length) : 0;
    const totalSurplus = round2(casesCur.reduce((s, c) => s + Number(c.surplus_amt || 0), 0));
    const totalFeeSum = round2(casesCur.reduce((s, c) => s + Number(c.total_fee || 0), 0));
    const avgFee = totalCases > 0 ? round2(totalFeeSum / totalCases) : 0;
    const avgDays = totalCases > 0 ? round2(casesCur.reduce((s, c) => s + Number(c.act_ipt_days || 0), 0) / totalCases) : 0;
    const stdFeeSum = groupedCases.reduce((s, c) => s + Number(c.std_fee || 0), 0);
    const costIndex = stdFeeSum > 0 ? round2(groupedCases.reduce((s, c) => s + Number(c.total_fee), 0) / stdFeeSum) : 1;
    const timeIndex = round2(avgDays / 8.5);
    const lowRiskDeaths = casesCur.filter((c) => Number(c.low_risk_death_flag) === 1).length;

    // Monthly trends (surplus, outlier ratio, resource efficiency YoY, CMI)
    const months = Array.from({ length: 12 }, (_, idx) => `${year}-${String(idx + 1).padStart(2, '0')}`);
    const monthlyTrend = months.map((m, idx) => {
      const mCases = casesCur.filter((c) => String(c.adm_time).startsWith(m));
      const pMonth = `${Number(year) - 1}-${String(idx + 1).padStart(2, '0')}`;
      const pCases = casesPrev.filter((c) => String(c.adm_time).startsWith(pMonth));
      const mGrouped = mCases.filter((c) => c.drg_code);
      const mAvgFee = mCases.length ? round2(mCases.reduce((s, c) => s + Number(c.total_fee), 0) / mCases.length) : 0;
      const pAvgFee = pCases.length ? round2(pCases.reduce((s, c) => s + Number(c.total_fee), 0) / pCases.length) : round2(mAvgFee * 1.05);
      const mAvgDays = mCases.length ? round2(mCases.reduce((s, c) => s + Number(c.act_ipt_days), 0) / mCases.length) : 0;
      const pAvgDays = pCases.length ? round2(pCases.reduce((s, c) => s + Number(c.act_ipt_days), 0) / pCases.length) : round2(mAvgDays * 1.06);
      const mCmi = mGrouped.length ? round2(mGrouped.reduce((s, c) => s + Number(c.rw), 0) / mGrouped.length) : 0;
      const pCmi = pCases.length ? round2(pCases.reduce((s, c) => s + Number(c.rw), 0) / pCases.length) : round2(mCmi * 0.96);
      const highCnt = mCases.filter((c) => c.case_type === 'high_outlier').length;
      const lowCnt = mCases.filter((c) => c.case_type === 'low_outlier').length;
      const mTotal = mCases.reduce((s, c) => s + Number(c.total_fee), 0) || 1;
      return {
        month: m,
        caseCount: mCases.length,
        surplus: round2(mCases.reduce((s, c) => s + Number(c.surplus_amt), 0)),
        avgFee: mAvgFee,
        prevAvgFee: pAvgFee,
        avgDays: mAvgDays,
        prevAvgDays: pAvgDays,
        cmi: mCmi,
        prevCmi: pCmi,
        highOutlierRate: mCases.length ? round2((highCnt / mCases.length) * 100) : 0,
        lowOutlierRate: mCases.length ? round2((lowCnt / mCases.length) * 100) : 0,
        drugRatio: round2((mCases.reduce((s, c) => s + Number(c.drug_fee), 0) / mTotal) * 100),
        consumableRatio: round2((mCases.reduce((s, c) => s + Number(c.consumable_fee), 0) / mTotal) * 100),
        examRatio: round2((mCases.reduce((s, c) => s + Number(c.exam_lab_fee), 0) / mTotal) * 100),
        medicalRatio: round2((mCases.reduce((s, c) => s + Number(c.medical_service_fee), 0) / mTotal) * 100),
      };
    });

    // Dept surplus distribution
    const deptMap = new Map<string, { deptCode: string; deptName: string; count: number; surplus: number; totalFee: number }>();
    for (const c of casesCur) {
      const cur = deptMap.get(c.dscg_dept_code) || { deptCode: c.dscg_dept_code, deptName: c.dscg_dept_name, count: 0, surplus: 0, totalFee: 0 };
      cur.count += 1;
      cur.surplus = round2(cur.surplus + Number(c.surplus_amt));
      cur.totalFee = round2(cur.totalFee + Number(c.total_fee));
      deptMap.set(c.dscg_dept_code, cur);
    }

    // Case type distribution
    const caseTypeDist = ['normal', 'high_outlier', 'low_outlier', 'ungrouped'].map((t) => ({
      type: t,
      label: t === 'normal' ? '正常倍率病例' : t === 'high_outlier' ? '费用极高病例' : t === 'low_outlier' ? '费用极低病例' : '未入组病例',
      count: casesCur.filter((c) => c.case_type === t).length,
      surplus: round2(casesCur.filter((c) => c.case_type === t).reduce((s, c) => s + Number(c.surplus_amt), 0)),
    }));

    // Expense structure (filtered by caseType)
    const fTotal = filtered.reduce((s, c) => s + Number(c.total_fee), 0) || 1;
    const expenseComposition = [
      { key: 'drug', name: '药品费', amount: round2(filtered.reduce((s, c) => s + Number(c.drug_fee), 0)) },
      { key: 'consumable', name: '耗材费', amount: round2(filtered.reduce((s, c) => s + Number(c.consumable_fee), 0)) },
      { key: 'exam_lab', name: '检查检验费', amount: round2(filtered.reduce((s, c) => s + Number(c.exam_lab_fee), 0)) },
      { key: 'medical', name: '医疗服务费', amount: round2(filtered.reduce((s, c) => s + Number(c.medical_service_fee), 0)) },
      { key: 'nursing', name: '护理及中医其他', amount: round2(filtered.reduce((s, c) => s + Number(c.nursing_fee) + Number(c.tcm_fee) + Number(c.other_fee), 0)) },
    ].map((e) => ({ ...e, ratio: round2((e.amount / fTotal) * 100) }));

    // Custom RW interval distribution with drill-down group list
    const rwDistribution: Array<{ range: string; min: number; max: number | null; caseCount: number; drgCount: number; drgCodes: string[] }> = [];
    for (let i = 0; i < rwBounds.length; i++) {
      const min = rwBounds[i];
      const max = i + 1 < rwBounds.length ? rwBounds[i + 1] : null;
      const inBin = groupedCases.filter((c) => Number(c.rw) >= min && (max === null || Number(c.rw) < max));
      const codes = Array.from(new Set(inBin.map((c) => c.drg_code as string)));
      rwDistribution.push({
        range: max === null ? `≥${min}` : `[${min}, ${max})`,
        min,
        max,
        caseCount: inBin.length,
        drgCount: codes.length,
        drgCodes: codes,
      });
    }

    res.json({
      code: 200,
      data: {
        overview: {
          year,
          totalCases,
          groupedCases: groupedCases.length,
          groupRate: totalCases > 0 ? round2((groupedCases.length / totalCases) * 100) : 0,
          distinctDrgs,
          totalRw,
          cmi,
          totalFee: totalFeeSum,
          totalSurplus,
          avgFee,
          avgDays,
          costIndex,
          timeIndex,
          lowRiskDeathRate: totalCases > 0 ? round2((lowRiskDeaths / totalCases) * 100) : 0,
        },
        monthlyTrend,
        deptSurplusDist: Array.from(deptMap.values()).sort((a, b) => b.surplus - a.surplus),
        caseTypeDist,
        expenseComposition,
        rwDistribution,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Item 9: 科室综合分析（出院科室 / 管理科室维度 + 主题分析 + 目标标杆对比 + 科室主页）
router.get('/analytics/departments', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const dimension = String(req.query.dimension || 'discharge'); // 'discharge' | 'mgmt'
    const theme = String(req.query.theme || 'overview');
    const year = String(req.query.year || '2026');
    const cases = await db.query<any>('SELECT * FROM case_record WHERE year_tag = ?', [year]);
    const targets = await db.query<any>("SELECT * FROM drg_target_config WHERE target_type = 'dept'");
    const tgtMap = new Map(targets.map((t) => [t.target_code, t]));

    const map = new Map<string, any[]>();
    for (const c of cases) {
      const key = dimension === 'mgmt' ? c.mgmt_dept_code : c.dscg_dept_code;
      const arr = map.get(key) || [];
      arr.push(c);
      map.set(key, arr);
    }

    const list = Array.from(map.entries()).map(([code, rows]) => {
      const name = dimension === 'mgmt' ? rows[0].mgmt_dept_name : rows[0].dscg_dept_name;
      const grouped = rows.filter((r) => r.drg_code);
      const totalFee = round2(rows.reduce((s, r) => s + Number(r.total_fee), 0));
      const totalSurplus = round2(rows.reduce((s, r) => s + Number(r.surplus_amt), 0));
      const totalRw = round2(grouped.reduce((s, r) => s + Number(r.rw), 0));
      const cmi = grouped.length ? round2(totalRw / grouped.length) : 0;
      const avgFee = round2(totalFee / rows.length);
      const avgDays = round2(rows.reduce((s, r) => s + Number(r.act_ipt_days), 0) / rows.length);
      const tgt = tgtMap.get(code);
      return {
        deptCode: code,
        deptName: name,
        caseCount: rows.length,
        drgCount: new Set(grouped.map((r) => r.drg_code)).size,
        cmi,
        totalRw,
        totalFee,
        totalSurplus,
        avgFee,
        avgDays,
        drugRatio: round2((rows.reduce((s, r) => s + Number(r.drug_fee), 0) / (totalFee || 1)) * 100),
        consumableRatio: round2((rows.reduce((s, r) => s + Number(r.consumable_fee), 0) / (totalFee || 1)) * 100),
        examRatio: round2((rows.reduce((s, r) => s + Number(r.exam_lab_fee), 0) / (totalFee || 1)) * 100),
        takeHomeDrugCount: rows.filter((r) => Number(r.take_home_drug_flag) === 1).length,
        unreasonableAdmCount: rows.filter((r) => Number(r.unreasonable_adm_flag) === 1).length,
        surgeryCount: rows.filter((r) => r.main_oper_code).length,
        deathCount: rows.filter((r) => r.dscg_way === '5').length,
        targetCmi: tgt ? Number(tgt.target_cmi) : 1.8,
        benchmarkCmi: tgt ? Number(tgt.benchmark_cmi) : 1.72,
        targetSurplus: tgt ? Number(tgt.target_surplus) : 80000,
        benchmarkAvgFee: tgt ? Number(tgt.benchmark_avg_fee) : 26000,
      };
    });

    list.sort((a, b) => b.totalSurplus - a.totalSurplus);
    const summaryText = `共统计 ${list.length} 个${dimension === 'mgmt' ? '管理科室' : '出院科室'}，结余最高为「${list[0]?.deptName || '-'}」（¥${list[0]?.totalSurplus || 0}），超支压力最大为「${list[list.length - 1]?.deptName || '-'}」（¥${list[list.length - 1]?.totalSurplus || 0}）。`;

    res.json({ code: 200, data: { dimension, theme, summaryText, list } });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/departments/export', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const cases = await db.query<any>("SELECT * FROM case_record WHERE year_tag = '2026'");
    const byDept = new Map<string, any>();
    for (const c of cases) {
      const cur = byDept.get(c.dscg_dept_code) || { deptCode: c.dscg_dept_code, deptName: c.dscg_dept_name, count: 0, totalFee: 0, totalSurplus: 0, rwSum: 0 };
      cur.count++;
      cur.totalFee = round2(cur.totalFee + Number(c.total_fee));
      cur.totalSurplus = round2(cur.totalSurplus + Number(c.surplus_amt));
      cur.rwSum += Number(c.rw || 0);
      byDept.set(c.dscg_dept_code, cur);
    }
    const rows = Array.from(byDept.values()).map((r) => ({ ...r, cmi: round2(r.rwSum / r.count), avgFee: round2(r.totalFee / r.count) }));
    const buf = await generateExcelBuffer('科室DRG综合分析', [
      { header: '科室编码', key: 'deptCode', width: 12 },
      { header: '科室名称', key: 'deptName', width: 18 },
      { header: '病例数', key: 'count', width: 10 },
      { header: 'CMI', key: 'cmi', width: 10 },
      { header: '总费用', key: 'totalFee', width: 14 },
      { header: '次均费用', key: 'avgFee', width: 14 },
      { header: '总结余', key: 'totalSurplus', width: 14 },
    ], rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="dept-drg-analysis.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/departments/:deptCode', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const deptCode = String(req.params.deptCode);
    const cases = await db.query<any>("SELECT * FROM case_record WHERE year_tag = '2026' AND (dscg_dept_code = ? OR mgmt_dept_code = ?)", [deptCode, deptCode]);
    const groupBy = (keyFn: (c: any) => string, nameFn: (c: any) => string) => {
      const m = new Map<string, any>();
      for (const c of cases) {
        const k = keyFn(c) || 'UNGROUPED';
        const cur = m.get(k) || { code: k, name: nameFn(c) || '未入组', count: 0, totalFee: 0, surplus: 0, rwSum: 0, daysSum: 0 };
        cur.count++;
        cur.totalFee = round2(cur.totalFee + Number(c.total_fee));
        cur.surplus = round2(cur.surplus + Number(c.surplus_amt));
        cur.rwSum += Number(c.rw || 0);
        cur.daysSum += Number(c.act_ipt_days || 0);
        m.set(k, cur);
      }
      return Array.from(m.values()).map((r) => ({
        ...r,
        cmi: round2(r.rwSum / r.count),
        avgFee: round2(r.totalFee / r.count),
        avgDays: round2(r.daysSum / r.count),
      }));
    };
    res.json({
      code: 200,
      data: {
        deptCode,
        deptName: cases[0]?.dscg_dept_name || deptCode,
        totalCases: cases.length,
        medGroups: groupBy((c) => c.med_group_code, (c) => c.med_group_name),
        doctors: groupBy((c) => c.doctor_code, (c) => c.doctor_name),
        drgGroups: groupBy((c) => c.drg_code, (c) => c.drg_name),
        cases: cases.slice(0, 50),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Item 10: 病组综合分析 & 病组主页
router.get('/analytics/drg-groups', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const groupType = req.query.groupType ? String(req.query.groupType) : null;
    const cases = await db.query<any>("SELECT * FROM case_record WHERE year_tag = '2026' AND drg_code IS NOT NULL");
    const targets = await db.query<any>("SELECT * FROM drg_target_config WHERE target_type = 'drg'");
    const tgtMap = new Map(targets.map((t) => [t.target_code, t]));

    const map = new Map<string, any[]>();
    for (const c of cases) {
      if (groupType && groupType !== 'all' && c.group_type !== groupType) continue;
      const arr = map.get(c.drg_code) || [];
      arr.push(c);
      map.set(c.drg_code, arr);
    }

    const list = Array.from(map.entries()).map(([code, rows]) => {
      const totalFee = round2(rows.reduce((s, r) => s + Number(r.total_fee), 0));
      const totalSurplus = round2(rows.reduce((s, r) => s + Number(r.surplus_amt), 0));
      const tgt = tgtMap.get(code);
      return {
        drgCode: code,
        drgName: rows[0].drg_name,
        mdcCode: rows[0].mdc_code,
        groupType: rows[0].group_type,
        rw: Number(rows[0].rw),
        stdFee: Number(rows[0].std_fee),
        caseCount: rows.length,
        totalRw: round2(rows.reduce((s, r) => s + Number(r.rw), 0)),
        totalFee,
        avgFee: round2(totalFee / rows.length),
        avgDays: round2(rows.reduce((s, r) => s + Number(r.act_ipt_days), 0) / rows.length),
        totalSurplus,
        drugRatio: round2((rows.reduce((s, r) => s + Number(r.drug_fee), 0) / (totalFee || 1)) * 100),
        consumableRatio: round2((rows.reduce((s, r) => s + Number(r.consumable_fee), 0) / (totalFee || 1)) * 100),
        benchmarkAvgFee: tgt ? Number(tgt.benchmark_avg_fee) : Number(rows[0].std_fee),
        benchmarkAvgDays: tgt ? Number(tgt.benchmark_avg_days) : 8.5,
      };
    });
    list.sort((a, b) => b.caseCount - a.caseCount);
    res.json({ code: 200, data: list });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/drg-groups/:drgCode', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const drgCode = String(req.params.drgCode);
    const cases = await db.query<any>("SELECT * FROM case_record WHERE year_tag = '2026' AND drg_code = ?", [drgCode]);
    const agg = (keyFn: (c: any) => string, nameFn: (c: any) => string) => {
      const m = new Map<string, any>();
      for (const c of cases) {
        const k = keyFn(c);
        const cur = m.get(k) || { code: k, name: nameFn(c), count: 0, totalFee: 0, surplus: 0, daysSum: 0 };
        cur.count++;
        cur.totalFee = round2(cur.totalFee + Number(c.total_fee));
        cur.surplus = round2(cur.surplus + Number(c.surplus_amt));
        cur.daysSum += Number(c.act_ipt_days);
        m.set(k, cur);
      }
      return Array.from(m.values()).map((r) => ({ ...r, avgFee: round2(r.totalFee / r.count), avgDays: round2(r.daysSum / r.count) }));
    };
    res.json({
      code: 200,
      data: {
        drgCode,
        drgName: cases[0]?.drg_name || drgCode,
        rw: Number(cases[0]?.rw || 0),
        stdFee: Number(cases[0]?.std_fee || 0),
        byDept: agg((c) => c.dscg_dept_code, (c) => c.dscg_dept_name),
        byMedGroup: agg((c) => c.med_group_code, (c) => c.med_group_name),
        byDoctor: agg((c) => c.doctor_code, (c) => c.doctor_name),
        cases,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Item 11: 医疗组综合分析 & 医疗组主页
router.get('/analytics/med-groups', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const cases = await db.query<any>("SELECT * FROM case_record WHERE year_tag = '2026'");
    const m = new Map<string, any[]>();
    for (const c of cases) {
      const arr = m.get(c.med_group_code) || [];
      arr.push(c);
      m.set(c.med_group_code, arr);
    }
    const list = Array.from(m.entries()).map(([code, rows]) => {
      const totalFee = round2(rows.reduce((s, r) => s + Number(r.total_fee), 0));
      const totalSurplus = round2(rows.reduce((s, r) => s + Number(r.surplus_amt), 0));
      const totalDrgPay = round2(rows.reduce((s, r) => s + Number(r.drg_pay_amt), 0));
      return {
        medGroupCode: code,
        medGroupName: rows[0].med_group_name,
        deptCode: rows[0].dscg_dept_code,
        deptName: rows[0].dscg_dept_name,
        caseCount: rows.length,
        drgCount: new Set(rows.filter((r) => r.drg_code).map((r) => r.drg_code)).size,
        cmi: round2(rows.reduce((s, r) => s + Number(r.rw), 0) / rows.length),
        totalFee,
        totalDrgPay,
        totalSurplus,
        payRate: totalFee > 0 ? round2((totalDrgPay / totalFee) * 100) : 100,
        drugRatio: round2((rows.reduce((s, r) => s + Number(r.drug_fee), 0) / (totalFee || 1)) * 100),
        consumableRatio: round2((rows.reduce((s, r) => s + Number(r.consumable_fee), 0) / (totalFee || 1)) * 100),
      };
    });
    list.sort((a, b) => b.totalSurplus - a.totalSurplus);
    const profitable = list.filter((x) => x.totalSurplus >= 0).length;
    res.json({ code: 200, data: { summary: { totalGroups: list.length, profitableGroups: profitable, lossGroups: list.length - profitable }, list } });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/med-groups/:groupCode', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const code = String(req.params.groupCode);
    const cases = await db.query<any>("SELECT * FROM case_record WHERE year_tag = '2026' AND med_group_code = ?", [code]);
    const docMap = new Map<string, any>();
    const drgMap = new Map<string, any>();
    for (const c of cases) {
      const d = docMap.get(c.doctor_code) || { code: c.doctor_code, name: c.doctor_name, count: 0, totalFee: 0, surplus: 0, rwSum: 0 };
      d.count++; d.totalFee = round2(d.totalFee + Number(c.total_fee)); d.surplus = round2(d.surplus + Number(c.surplus_amt)); d.rwSum += Number(c.rw);
      docMap.set(c.doctor_code, d);
      const g = drgMap.get(c.drg_code || 'NONE') || { code: c.drg_code || '未入组', name: c.drg_name || '未入组', count: 0, totalFee: 0, surplus: 0 };
      g.count++; g.totalFee = round2(g.totalFee + Number(c.total_fee)); g.surplus = round2(g.surplus + Number(c.surplus_amt));
      drgMap.set(c.drg_code || 'NONE', g);
    }
    res.json({
      code: 200,
      data: {
        medGroupCode: code,
        medGroupName: cases[0]?.med_group_name || code,
        doctors: Array.from(docMap.values()).map((d) => ({ ...d, cmi: round2(d.rwSum / d.count) })),
        drgGroups: Array.from(drgMap.values()),
        cases,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Item 12: 医生综合对比分析
router.get('/analytics/doctors', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const deptCode = req.query.deptCode ? String(req.query.deptCode) : null;
    const cases = await db.query<any>("SELECT * FROM case_record WHERE year_tag = '2026'");
    const m = new Map<string, any[]>();
    for (const c of cases) {
      if (deptCode && c.dscg_dept_code !== deptCode) continue;
      const arr = m.get(c.doctor_code) || [];
      arr.push(c);
      m.set(c.doctor_code, arr);
    }
    const list = Array.from(m.entries()).map(([code, rows]) => {
      const totalFee = round2(rows.reduce((s, r) => s + Number(r.total_fee), 0));
      const totalSurplus = round2(rows.reduce((s, r) => s + Number(r.surplus_amt), 0));
      return {
        doctorCode: code,
        doctorName: rows[0].doctor_name,
        deptCode: rows[0].dscg_dept_code,
        deptName: rows[0].dscg_dept_name,
        medGroupName: rows[0].med_group_name,
        caseCount: rows.length,
        groupedCount: rows.filter((r) => r.drg_code).length,
        drgCount: new Set(rows.filter((r) => r.drg_code).map((r) => r.drg_code)).size,
        cmi: round2(rows.reduce((s, r) => s + Number(r.rw), 0) / rows.length),
        avgFee: round2(totalFee / rows.length),
        avgDays: round2(rows.reduce((s, r) => s + Number(r.act_ipt_days), 0) / rows.length),
        totalSurplus,
        drugRatio: round2((rows.reduce((s, r) => s + Number(r.drug_fee), 0) / (totalFee || 1)) * 100),
        consumableRatio: round2((rows.reduce((s, r) => s + Number(r.consumable_fee), 0) / (totalFee || 1)) * 100),
      };
    });
    list.sort((a, b) => b.totalSurplus - a.totalSurplus);
    res.json({ code: 200, data: list });
  } catch (err) {
    next(err);
  }
});

// Item 13 (黄): 专题分析（4大专题）
router.get('/analytics/topics/cost-allocation', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const cases = await db.query<any>("SELECT id, dscg_dept_code, dscg_dept_name, total_fee, surplus_amt FROM case_record WHERE year_tag = '2026'");
    const caseMap = new Map(cases.map((c) => [c.id, c]));
    const feeItems = await db.query<any>(
      `SELECT fi.case_id, fi.bilg_dept_code, fi.bilg_dept_name, SUM(fi.det_item_fee_sumamt) AS amt FROM case_fee_item fi JOIN case_record c ON fi.case_id = c.id WHERE c.year_tag = '2026' GROUP BY fi.case_id, fi.bilg_dept_code, fi.bilg_dept_name`
    );

    const deptAlloc = new Map<string, { deptCode: string; deptName: string; dischargeSurplus: number; generatedFee: number; allocatedSurplus: number; crossDeptFee: number }>();
    for (const c of cases) {
      const cur = deptAlloc.get(c.dscg_dept_code) || { deptCode: c.dscg_dept_code, deptName: c.dscg_dept_name, dischargeSurplus: 0, generatedFee: 0, allocatedSurplus: 0, crossDeptFee: 0 };
      cur.dischargeSurplus = round2(cur.dischargeSurplus + Number(c.surplus_amt));
      deptAlloc.set(c.dscg_dept_code, cur);
    }
    for (const fi of feeItems) {
      const c = caseMap.get(fi.case_id);
      if (!c) continue;
      const ratio = Number(c.total_fee) > 0 ? Number(fi.amt) / Number(c.total_fee) : 0;
      const share = round2(Number(c.surplus_amt) * ratio);
      const cur = deptAlloc.get(fi.bilg_dept_code) || { deptCode: fi.bilg_dept_code, deptName: fi.bilg_dept_name, dischargeSurplus: 0, generatedFee: 0, allocatedSurplus: 0, crossDeptFee: 0 };
      cur.generatedFee = round2(cur.generatedFee + Number(fi.amt));
      cur.allocatedSurplus = round2(cur.allocatedSurplus + share);
      if (fi.bilg_dept_code !== c.dscg_dept_code) {
        cur.crossDeptFee = round2(cur.crossDeptFee + Number(fi.amt));
      }
      deptAlloc.set(fi.bilg_dept_code, cur);
    }
    res.json({ code: 200, data: Array.from(deptAlloc.values()).map((r) => ({ ...r, surplusDiff: round2(r.allocatedSurplus - r.dischargeSurplus) })) });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/topics/case-nature', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const byPool = await db.query<any>(
      `SELECT poolarea_no, poolarea_name, COUNT(*) AS case_count, ROUND(SUM(total_fee),2) AS total_fee, ROUND(SUM(surplus_amt),2) AS total_surplus, ROUND(AVG(rw),2) AS avg_rw FROM case_record WHERE year_tag = '2026' GROUP BY poolarea_no, poolarea_name ORDER BY case_count DESC`
    );
    const byInsu = await db.query<any>(
      `SELECT insutype, COUNT(*) AS case_count, ROUND(SUM(total_fee),2) AS total_fee, ROUND(SUM(surplus_amt),2) AS total_surplus, ROUND(AVG(act_ipt_days),2) AS avg_days FROM case_record WHERE year_tag = '2026' GROUP BY insutype`
    );
    const nameMap: Record<string, string> = { '310': '职工基本医疗保险', '390': '城乡居民基本医疗保险', '320': '公务员医疗补助' };
    res.json({
      code: 200,
      data: {
        byPoolArea: byPool,
        byInsuType: byInsu.map((r) => ({ ...r, insutypeName: nameMap[r.insutype] || r.insutype })),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/topics/mdc-coverage', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const catalog = await db.query<any>('SELECT mdc_code, mdc_name, COUNT(*) AS catalog_drg_cnt FROM drg_catalog GROUP BY mdc_code, mdc_name');
    const actual = await db.query<any>(
      `SELECT mdc_code, COUNT(*) AS case_count, COUNT(DISTINCT drg_code) AS covered_drg_cnt, ROUND(AVG(rw),2) AS cmi, ROUND(SUM(surplus_amt),2) AS surplus FROM case_record WHERE year_tag = '2026' AND drg_code IS NOT NULL GROUP BY mdc_code`
    );
    const actMap = new Map(actual.map((a) => [a.mdc_code, a]));
    const totalCases = actual.reduce((s, a) => s + Number(a.case_count), 0) || 1;
    const matrix = catalog.map((c) => {
      const a = actMap.get(c.mdc_code);
      const covered = Number(a?.covered_drg_cnt || 0);
      const caseCnt = Number(a?.case_count || 0);
      return {
        mdcCode: c.mdc_code,
        mdcName: c.mdc_name,
        catalogDrgs: Number(c.catalog_drg_cnt),
        coveredDrgs: covered,
        coverageRate: round2((covered / Number(c.catalog_drg_cnt)) * 100),
        caseCount: caseCnt,
        caseShare: round2((caseCnt / totalCases) * 100),
        cmi: Number(a?.cmi || 0),
        surplus: Number(a?.surplus || 0),
      };
    });
    res.json({ code: 200, data: matrix });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/topics/discipline-capability', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const depts = await db.query<any>(
      `SELECT dscg_dept_code AS code, dscg_dept_name AS name, COUNT(*) AS case_count, ROUND(AVG(rw),2) AS cmi, ROUND(SUM(surplus_amt),2) AS surplus, ROUND(AVG(fee_ratio),2) AS cost_index FROM case_record WHERE year_tag = '2026' GROUP BY dscg_dept_code, dscg_dept_name`
    );
    const avgCmi = depts.length ? round2(depts.reduce((s, d) => s + Number(d.cmi), 0) / depts.length) : 1.5;
    const deptQuadrant = depts.map((d) => ({
      ...d,
      quadrant: Number(d.cmi) >= avgCmi && Number(d.surplus) >= 0 ? '优势学科（高难度高结余）'
        : Number(d.cmi) >= avgCmi && Number(d.surplus) < 0 ? '技术攻坚学科（高难度超支）'
        : Number(d.cmi) < avgCmi && Number(d.surplus) >= 0 ? '稳健基础学科（中低难度结余）'
        : '待优化学科（低难度超支）',
    }));
    const drgs = await db.query<any>(
      `SELECT drg_code AS code, drg_name AS name, COUNT(*) AS case_count, ROUND(AVG(rw),2) AS cmi, ROUND(SUM(surplus_amt),2) AS surplus FROM case_record WHERE year_tag = '2026' AND drg_code IS NOT NULL GROUP BY drg_code, drg_name`
    );
    res.json({ code: 200, data: { avgCmi, deptQuadrant, drgQuadrant: drgs } });
  } catch (err) {
    next(err);
  }
});

// Item 14: 综合查询与下载（病例查询导出 + 标准指标集 + 自定义指标模板保存）
router.get('/analytics/cases', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { deptCode, drgCode, caseType, insutype, keyword, startDate, endDate, page = 1, pageSize = 20 } = req.query;
    let sql = "SELECT * FROM case_record WHERE year_tag = '2026'";
    const params: any[] = [];
    if (deptCode) { sql += ' AND dscg_dept_code = ?'; params.push(String(deptCode)); }
    if (drgCode) { sql += ' AND drg_code = ?'; params.push(String(drgCode)); }
    if (caseType) { sql += ' AND case_type = ?'; params.push(String(caseType)); }
    if (insutype) { sql += ' AND insutype = ?'; params.push(String(insutype)); }
    if (startDate) { sql += ' AND adm_time >= ?'; params.push(String(startDate)); }
    if (endDate) { sql += ' AND adm_time <= ?'; params.push(`${endDate} 23:59:59`); }
    if (keyword) {
      sql += ' AND (psn_name LIKE ? OR medcasno LIKE ? OR main_diag_name LIKE ?)';
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    sql += ' ORDER BY adm_time DESC';
    const all = await db.query<any>(sql, params);
    const p = Math.max(1, Number(page));
    const ps = Math.min(200, Math.max(1, Number(pageSize)));
    res.json({ code: 200, data: { list: all.slice((p - 1) * ps, p * ps), total: all.length, page: p, pageSize: ps } });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/cases/export', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { deptCode, drgCode, medGroupCode, caseType, insutype, keyword, startDate, endDate } = req.query;
    let sql = "SELECT * FROM case_record WHERE year_tag = '2026'";
    const params: any[] = [];
    if (deptCode) { sql += ' AND (dscg_dept_code = ? OR mgmt_dept_code = ?)'; params.push(String(deptCode), String(deptCode)); }
    if (drgCode) { sql += ' AND drg_code = ?'; params.push(String(drgCode)); }
    if (medGroupCode) { sql += ' AND med_group_code = ?'; params.push(String(medGroupCode)); }
    if (caseType && caseType !== 'all') { sql += ' AND case_type = ?'; params.push(String(caseType)); }
    if (insutype) { sql += ' AND insutype = ?'; params.push(String(insutype)); }
    if (startDate) { sql += ' AND adm_time >= ?'; params.push(String(startDate)); }
    if (endDate) { sql += ' AND adm_time <= ?'; params.push(`${endDate} 23:59:59`); }
    if (keyword) {
      sql += ' AND (psn_name LIKE ? OR medcasno LIKE ? OR main_diag_name LIKE ?)';
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    sql += ' ORDER BY adm_time DESC';
    const rows = await db.query<any>(sql, params);
    const buf = await generateExcelBuffer('全院DRG病例明细', [
      { header: '病案号', key: 'medcasno', width: 15 },
      { header: '姓名', key: 'psn_name', width: 10 },
      { header: '出院科室', key: 'dscg_dept_name', width: 16 },
      { header: '医疗组', key: 'med_group_name', width: 18 },
      { header: '主诊医生', key: 'doctor_name', width: 12 },
      { header: '主诊断', key: 'main_diag_name', width: 22 },
      { header: 'DRG组', key: 'drg_code', width: 10 },
      { header: 'RW', key: 'rw', width: 8 },
      { header: '总费用', key: 'total_fee', width: 12 },
      { header: 'DRG标杆', key: 'std_fee', width: 12 },
      { header: '结余', key: 'surplus_amt', width: 12 },
      { header: '住院天数', key: 'act_ipt_days', width: 10 },
    ], rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="drg-cases-export.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/indicators', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const cases = await db.query<any>("SELECT * FROM case_record WHERE year_tag = '2026'");
    const byDept = new Map<string, any[]>();
    for (const c of cases) {
      const arr = byDept.get(c.dscg_dept_code) || [];
      arr.push(c);
      byDept.set(c.dscg_dept_code, arr);
    }
    const rows = Array.from(byDept.entries()).map(([code, list]) => {
      const totalFee = round2(list.reduce((s, x) => s + Number(x.total_fee), 0));
      const grouped = list.filter((x) => x.drg_code);
      return {
        dept_code: code,
        dept_name: list[0].dscg_dept_name,
        case_count: list.length,
        drg_groups: new Set(grouped.map((x) => x.drg_code)).size,
        total_rw: round2(grouped.reduce((s, x) => s + Number(x.rw), 0)),
        cmi: grouped.length ? round2(grouped.reduce((s, x) => s + Number(x.rw), 0) / grouped.length) : 0,
        total_fee: totalFee,
        avg_fee: round2(totalFee / list.length),
        avg_days: round2(list.reduce((s, x) => s + Number(x.act_ipt_days), 0) / list.length),
        total_surplus: round2(list.reduce((s, x) => s + Number(x.surplus_amt), 0)),
        time_index: round2(list.reduce((s, x) => s + Number(x.act_ipt_days), 0) / (list.length * 8.5)),
        cost_index: round2(list.reduce((s, x) => s + Number(x.fee_ratio), 0) / list.length),
        drug_ratio: round2((list.reduce((s, x) => s + Number(x.drug_fee), 0) / (totalFee || 1)) * 100),
        consumable_ratio: round2((list.reduce((s, x) => s + Number(x.consumable_fee), 0) / (totalFee || 1)) * 100),
        exam_ratio: round2((list.reduce((s, x) => s + Number(x.exam_lab_fee), 0) / (totalFee || 1)) * 100),
        medical_ratio: round2((list.reduce((s, x) => s + Number(x.medical_service_fee), 0) / (totalFee || 1)) * 100),
        high_outlier_ratio: round2((list.filter((x) => x.case_type === 'high_outlier').length / list.length) * 100),
        low_outlier_ratio: round2((list.filter((x) => x.case_type === 'low_outlier').length / list.length) * 100),
        low_risk_death_rate: round2((list.filter((x) => Number(x.low_risk_death_flag) === 1).length / list.length) * 100),
        readm_31_rate: round2((list.filter((x) => Number(x.readm_31days_flag) === 1).length / list.length) * 100),
        ungrouped_count: list.filter((x) => !x.drg_code).length,
      };
    });
    res.json({ code: 200, data: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/indicator-templates', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.query<any>('SELECT * FROM drg_indicator_template ORDER BY created_at DESC');
    res.json({ code: 200, data: rows.map((r) => ({ ...r, indicators: fromJson<string[]>(r.indicators_json, []), filters: fromJson(r.filters_json, {}) })) });
  } catch (err) {
    next(err);
  }
});

router.post('/analytics/indicator-templates', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { name, description = '', indicators = [], filters = {} } = req.body || {};
    if (!name || !Array.isArray(indicators) || indicators.length === 0) {
      res.status(400).json({ code: 400, msg: '模板名称和指标列表不能为空' });
      return;
    }
    const id = `TPL_${uuid().slice(0, 6).toUpperCase()}`;
    await db.execute(
      `INSERT INTO drg_indicator_template (id,name,description,indicators_json,filters_json,created_by,created_at) VALUES (?,?,?,?,?,?,?)`,
      [id, name, description, toJson(indicators), toJson(filters), req.user!.username, nowStr()]
    );
    res.json({ code: 200, msg: '指标模板已保存', data: { id, name } });
  } catch (err) {
    next(err);
  }
});

router.delete('/analytics/indicator-templates/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    await db.execute('DELETE FROM drg_indicator_template WHERE id = ?', [String(req.params.id)]);
    res.json({ code: 200, msg: '模板已删除' });
  } catch (err) {
    next(err);
  }
});

router.post('/analytics/indicators/export', requireAuth, async (req, res, next) => {
  try {
    const { indicators = ['case_count', 'cmi', 'total_surplus'], rows = [] } = req.body || {};
    const labelMap: Record<string, string> = {
      case_count: '病例数', drg_groups: 'DRG组数', total_rw: '总权重', cmi: 'CMI', total_fee: '总费用',
      avg_fee: '次均费用', avg_days: '平均住院日', total_surplus: '总结余', time_index: '时间消耗指数',
      cost_index: '费用消耗指数', drug_ratio: '药占比(%)', consumable_ratio: '耗占比(%)', exam_ratio: '检查检验占比(%)',
      medical_ratio: '医疗服务占比(%)', high_outlier_ratio: '高倍率占比(%)', low_outlier_ratio: '低倍率占比(%)',
      low_risk_death_rate: '中低风险死亡率(%)', readm_31_rate: '31天再入院率(%)', ungrouped_count: '未入组例数',
    };
    const cols = [{ header: '科室名称', key: 'dept_name', width: 18 }, ...indicators.map((k: string) => ({ header: labelMap[k] || k, key: k, width: 16 }))];
    const buf = await generateExcelBuffer('DRG标准指标导出', cols, rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="drg-indicators.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 三、医保结算管理 (Items 15–16, 标黄)
// ============================================================================

// Item 15: 结算导入模板 & Excel/XML/CSV 自动转换导入 & 异常手动处理
router.get('/settlement/import/template', requireAuth, async (_req, res, next) => {
  try {
    const buf = await generateExcelBuffer('医保结算单导入模板', [
      { header: '结算ID', key: 'setl_id', width: 18 },
      { header: '病案号', key: 'medcasno', width: 16 },
      { header: '患者姓名', key: 'psn_name', width: 12 },
      { header: '医保分组编码', key: 'nhsa_drg_code', width: 16 },
      { header: '医保分组名称', key: 'nhsa_drg_name', width: 26 },
      { header: '医保结算金额', key: 'nhsa_pay_amt', width: 16 },
    ], [
      { setl_id: 'SETL20260031', medcasno: 'BA202600031', psn_name: '示例患者', nhsa_drg_code: 'HB13', nhsa_drg_name: '肝胆胰大手术，伴并发症或合并症', nhsa_pay_amt: 45500 },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="settlement-import-template.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

router.get('/settlement/import/batches', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const batches = await db.query<any>('SELECT * FROM settlement_import_batch ORDER BY imported_at DESC');
    res.json({ code: 200, data: batches });
  } catch (err) {
    next(err);
  }
});

router.post('/settlement/import', requireAuth, uploadMem.single('file'), async (req, res, next) => {
  try {
    const db = getDb();
    const pointRate = Number(req.body?.pointRate || 13300);
    const rateMode = String(req.body?.rateMode || 'point_value');
    let format: 'xlsx' | 'xml' | 'csv' = 'xlsx';
    let fileName = req.file?.originalname || 'manual_batch.xlsx';
    let parsedRows: Array<{ rowNo: number; data: Record<string, any> }> = [];

    if (req.file) {
      const parsed = await parseTabularOrXmlFile(req.file.buffer, fileName);
      format = parsed.format;
      parsedRows = parsed.rows;
    } else if (Array.isArray(req.body?.rows)) {
      parsedRows = req.body.rows.map((d: any, idx: number) => ({ rowNo: idx + 1, data: d }));
    } else {
      res.status(400).json({ code: 400, msg: '请上传 Excel/XML/CSV 结算单文件或提交数据行' });
      return;
    }

    const batchId = `SIB_${uuid().slice(0, 6).toUpperCase()}`;
    const batchNo = `SHYB-${Date.now().toString().slice(-8)}`;
    const now = nowStr();
    let successCount = 0;
    let errorCount = 0;
    const records: any[] = [];

    await db.transaction(async () => {
      for (const r of parsedRows) {
        const d = r.data;
        const setlId = String(d['结算ID'] || d.setl_id || '').trim();
        const medcasno = String(d['病案号'] || d.medcasno || '').trim();
        const psnName = String(d['患者姓名'] || d.psn_name || '').trim();
        const nhsaDrg = String(d['医保分组编码'] || d.nhsa_drg_code || '').trim();
        const nhsaDrgName = String(d['医保分组名称'] || d.nhsa_drg_name || nhsaDrg).trim();
        const rawAmt = Number(d['医保结算金额'] ?? d.nhsa_pay_amt);

        const matchedCase = setlId
          ? await db.queryOne<any>('SELECT * FROM case_record WHERE setl_id = ? OR medcasno = ?', [setlId, medcasno])
          : null;

        let errReason: string | null = null;
        if (!setlId && !medcasno) errReason = '结算ID与病案号均为空';
        else if (Number.isNaN(rawAmt) || rawAmt <= 0) errReason = '医保结算金额缺失或格式非法';
        else if (!matchedCase) errReason = `院内系统未找到匹配病例(${setlId || medcasno})`;

        const recId = `SIR_${uuid().slice(0, 8).toUpperCase()}`;
        const hospPay = matchedCase ? Number(matchedCase.drg_pay_amt) : 0;
        const diffAmt = errReason ? 0 : round2(rawAmt - hospPay);
        const reconcileStatus = errReason ? 'diff_pending' : (matchedCase.drg_code !== nhsaDrg || Math.abs(diffAmt) > 100 ? 'diff_pending' : 'matched');

        if (errReason) errorCount++;
        else successCount++;

        await db.execute(
          `INSERT INTO settlement_import_record (id,batch_id,row_no,setl_id,medcasno,psn_name,dept_name,nhsa_drg_code,nhsa_drg_name,nhsa_pay_amt,hosp_drg_code,hosp_pay_amt,diff_amt,import_status,error_reason,reconcile_status,raw_json,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [recId, batchId, r.rowNo, setlId, medcasno || matchedCase?.medcasno || '', psnName || matchedCase?.psn_name || '', matchedCase?.dscg_dept_name || '', nhsaDrg, nhsaDrgName, Number.isNaN(rawAmt) ? 0 : rawAmt, matchedCase?.drg_code || '', hospPay, diffAmt, errReason ? 'error' : 'success', errReason, reconcileStatus, toJson(d), now]
        );
        records.push({ id: recId, rowNo: r.rowNo, setlId, importStatus: errReason ? 'error' : 'success', errorReason: errReason, reconcileStatus });
      }

      await db.execute(
        `INSERT INTO settlement_import_batch (id,batch_no,file_name,file_format,point_rate,rate_mode,total_count,success_count,error_count,imported_by,imported_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [batchId, batchNo, fileName, format, pointRate, rateMode, parsedRows.length, successCount, errorCount, req.user!.username, now]
      );
    });

    await recordAuditLog(req, 'drg_ops', 'import_settlement', batchId, { fileName, format, total: parsedRows.length, successCount, errorCount });
    res.json({ code: 200, msg: `导入完成：成功 ${successCount} 条，异常 ${errorCount} 条`, data: { batchId, batchNo, format, totalCount: parsedRows.length, successCount, errorCount, records } });
  } catch (err) {
    next(err);
  }
});

router.put('/settlement/import/records/:id/fix', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { setl_id, medcasno, nhsa_drg_code, nhsa_pay_amt } = req.body || {};
    const rec = await db.queryOne<any>('SELECT * FROM settlement_import_record WHERE id = ?', [id]);
    if (!rec) {
      res.status(404).json({ code: 404, msg: '导入记录不存在' });
      return;
    }
    const matched = await db.queryOne<any>('SELECT * FROM case_record WHERE setl_id = ? OR medcasno = ?', [setl_id || rec.setl_id, medcasno || rec.medcasno]);
    const payAmt = Number(nhsa_pay_amt ?? rec.nhsa_pay_amt);
    const hospPay = matched ? Number(matched.drg_pay_amt) : Number(rec.hosp_pay_amt);
    const diffAmt = round2(payAmt - hospPay);
    const drgCode = nhsa_drg_code || rec.nhsa_drg_code;
    const reconcileStatus = matched && matched.drg_code === drgCode && Math.abs(diffAmt) <= 100 ? 'matched' : 'diff_pending';

    await db.execute(
      `UPDATE settlement_import_record SET setl_id = ?, medcasno = ?, psn_name = COALESCE(?, psn_name), dept_name = COALESCE(?, dept_name), nhsa_drg_code = ?, nhsa_pay_amt = ?, hosp_drg_code = ?, hosp_pay_amt = ?, diff_amt = ?, import_status = 'fixed', error_reason = NULL, reconcile_status = ?, updated_at = ? WHERE id = ?`,
      [setl_id || rec.setl_id, matched?.medcasno || medcasno || rec.medcasno, matched?.psn_name || null, matched?.dscg_dept_name || null, drgCode, payAmt, matched?.drg_code || rec.hosp_drg_code, hospPay, diffAmt, reconcileStatus, nowStr(), id]
    );
    res.json({ code: 200, msg: '异常导入记录已手动修正' });
  } catch (err) {
    next(err);
  }
});

// Item 16 (黄): 结算核对与病例申诉
router.get('/settlement/reconcile', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { batchId, status } = req.query;
    let sql = 'SELECT * FROM settlement_import_record WHERE 1=1';
    const params: any[] = [];
    if (batchId) { sql += ' AND batch_id = ?'; params.push(String(batchId)); }
    if (status && status !== 'all') { sql += ' AND reconcile_status = ?'; params.push(String(status)); }
    sql += ' ORDER BY row_no ASC';
    const records = await db.query<any>(sql, params);
    const appeals = await db.query<any>('SELECT * FROM settlement_appeal ORDER BY created_at DESC');
    res.json({
      code: 200,
      data: {
        records,
        appeals: appeals.map((a) => ({ ...a, attachments: fromJson<any[]>(a.attachments_json, []) })),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/settlement/appeals', requireAuth, uploadAppealFiles.array('files', 5), async (req, res, next) => {
  try {
    const db = getDb();
    const { recordId, reason, clinicalNote = '' } = req.body || {};
    const rec = await db.queryOne<any>('SELECT * FROM settlement_import_record WHERE id = ?', [recordId]);
    if (!rec) {
      res.status(404).json({ code: 404, msg: '未找到对应的结算核对记录' });
      return;
    }
    const c = await db.queryOne<any>('SELECT * FROM case_record WHERE setl_id = ? OR medcasno = ?', [rec.setl_id, rec.medcasno]);
    const files = ((req.files as Express.Multer.File[]) || []).map((f) => ({
      fileId: f.filename,
      originalName: f.originalname,
      size: f.size,
      url: `/api/drg/settlement/appeals/files/${f.filename}`,
    }));
    const id = `SA_${uuid().slice(0, 6).toUpperCase()}`;
    const now = nowStr();
    await db.execute(
      `INSERT INTO settlement_appeal (id,record_id,case_id,medcasno,psn_name,dept_name,doctor_name,reason,clinical_note,attachments_json,status,ybb_opinion,updated_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, recordId, c?.id || null, rec.medcasno, rec.psn_name, rec.dept_name || c?.dscg_dept_name || '', req.user!.realName, reason || '申请复核分组及结算金额', clinicalNote, toJson(files), 'submitted', null, req.user!.username, now, now]
    );
    await db.execute("UPDATE settlement_import_record SET reconcile_status = 'appealing', updated_at = ? WHERE id = ?", [now, recordId]);
    res.json({ code: 200, msg: '病例申诉已提交', data: { id, attachments: files } });
  } catch (err) {
    next(err);
  }
});

router.put('/settlement/appeals/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { reason, clinicalNote, status, ybbOpinion } = req.body || {};
    const appeal = await db.queryOne<any>('SELECT * FROM settlement_appeal WHERE id = ?', [id]);
    if (!appeal) {
      res.status(404).json({ code: 404, msg: '申诉单不存在' });
      return;
    }
    const now = nowStr();
    await db.execute(
      `UPDATE settlement_appeal SET reason = COALESCE(?, reason), clinical_note = COALESCE(?, clinical_note), status = COALESCE(?, status), ybb_opinion = COALESCE(?, ybb_opinion), updated_by = ?, updated_at = ? WHERE id = ?`,
      [reason ?? null, clinicalNote ?? null, status ?? null, ybbOpinion ?? null, req.user!.username, now, id]
    );
    if (status === 'confirmed') {
      await db.execute("UPDATE settlement_import_record SET reconcile_status = 'confirmed', updated_at = ? WHERE id = ?", [now, appeal.record_id]);
    }
    res.json({ code: 200, msg: '医保办申诉处理结果已更新' });
  } catch (err) {
    next(err);
  }
});

router.get('/settlement/appeals/files/:fileId', requireAuth, (req, res) => {
  const safeName = path.basename(String(req.params.fileId));
  const fullPath = path.join(env.uploadDir, 'settlement-appeals', safeName);
  if (!fs.existsSync(fullPath)) {
    res.status(404).json({ code: 404, msg: '附件不存在' });
    return;
  }
  res.download(fullPath);
});

export default router;
