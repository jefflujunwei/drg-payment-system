import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { getDb, fromJson, toJson, nowStr } from '../../db/adapter';
import { requireAuth, recordAuditLog } from '../../middleware/authMiddleware';
import { predictDrgGroup, buildMoreCombosForCase } from '../../engines/drgGrouper';
import { runQcForCase } from '../../engines/qcEngine';
import { generateExcelBuffer } from '../../engines/docGenerator';

const router = Router();

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ============================================================================
// 一、第三方嵌入：医生端 / 病案端实时质控 (Items 17, 18)
// ============================================================================
router.get('/embed/:roleType/:caseId', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const roleType = String(req.params.roleType) === 'coder' ? 'coder' : 'doctor';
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

    const prediction = await predictDrgGroup({
      mainDiagCode: mainDiag,
      otherDiagCodes: otherDiags,
      operCodes: opers.map((o) => o.oper_code),
      totalFee: Number(c.total_fee),
      iptDays: Number(c.act_ipt_days),
    });
    const qc = await runQcForCase(caseId, 'emr');
    const annotations = await db.query<any>('SELECT * FROM qc_annotation WHERE case_id = ? ORDER BY created_at DESC', [caseId]);
    const persRow = await db.queryOne<any>('SELECT config_value_json FROM sys_kv_config WHERE config_key = ?', ['emr_personalization']);
    const personalization = fromJson(persRow?.config_value_json, { showSurplus: true, showRw: true, showClinicalDiff: true });

    const clinicalDiff = roleType === 'coder'
      ? {
          isConsistent: c.clinical_diag_code === mainDiag,
          clinicalDiagCode: c.clinical_diag_code,
          clinicalDiagName: c.clinical_diag_name,
          coderDiagCode: mainDiag,
          coderDiagName: diags.find((d) => Number(d.is_main) === 1)?.diag_name || c.main_diag_name,
          preCodeDrgCode: c.pre_code_drg_code,
          preCodeDrgName: c.pre_code_drg_name,
          currentDrgCode: prediction.drgCode,
          currentDrgName: prediction.drgName,
        }
      : null;

    res.json({
      code: 200,
      data: {
        roleType,
        personalization,
        caseInfo: c,
        diags,
        opers,
        prediction,
        qc,
        clinicalDiff,
        annotations,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 二、首页问题检测 & 模拟质控分组 & 批注回复 (Item 19)
// ============================================================================
router.get('/issues', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { severity, category, deptCode, keyword } = req.query;
    let sql = `SELECT i.*, c.medcasno, c.psn_name, c.dscg_dept_code, c.dscg_dept_name, c.doctor_name, c.drg_code, c.drg_name, c.main_diag_code, c.main_diag_name, c.main_oper_code, c.main_oper_name, c.total_fee, c.surplus_amt
      FROM qc_issue i JOIN case_record c ON i.case_id = c.id WHERE i.domain = 'emr'`;
    const params: any[] = [];
    if (severity && severity !== 'all') { sql += ' AND i.severity = ?'; params.push(String(severity)); }
    if (category && category !== 'all') { sql += ' AND i.category = ?'; params.push(String(category)); }
    if (deptCode) { sql += ' AND c.dscg_dept_code = ?'; params.push(String(deptCode)); }
    if (keyword) {
      sql += ' AND (c.psn_name LIKE ? OR c.medcasno LIKE ? OR i.rule_name LIKE ?)';
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    sql += ' ORDER BY CASE i.severity WHEN \'major\' THEN 1 WHEN \'general\' THEN 2 ELSE 3 END, i.created_at DESC';
    const rows = await db.query<any>(sql, params);

    const distribution = {
      majorCount: rows.filter((r) => r.severity === 'major').length,
      generalCount: rows.filter((r) => r.severity === 'general').length,
      hintCount: rows.filter((r) => r.severity === 'hint').length,
      byRule: Array.from(
        rows.reduce((m, r) => {
          const cur = m.get(r.rule_code) || { ruleCode: r.rule_code, ruleName: r.rule_name, severity: r.severity, count: 0 };
          cur.count++;
          m.set(r.rule_code, cur);
          return m;
        }, new Map<string, any>()).values()
      ),
    };

    res.json({ code: 200, data: { distribution, list: rows } });
  } catch (err) {
    next(err);
  }
});

router.post('/cases/:caseId/simulate-qc', requireAuth, async (req, res, next) => {
  try {
    const caseId = String(req.params.caseId);
    const { mainDiagCode, otherDiagCodes = [], operCodes = [] } = req.body || {};
    const db = getDb();
    const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [caseId]);
    if (!c) {
      res.status(404).json({ code: 404, msg: '病例不存在' });
      return;
    }

    const emrDiags = [
      { diag_code: mainDiagCode || c.main_diag_code, diag_name: mainDiagCode || c.main_diag_name, is_main: 1 },
      ...otherDiagCodes.map((code: string) => ({ diag_code: code, diag_name: code, is_main: 0 })),
    ];
    const emrOpers = operCodes.map((code: string, idx: number) => ({ oper_code: code, oper_name: code, is_main: idx === 0 ? 1 : 0 }));

    const [qcResult, drgResult] = await Promise.all([
      runQcForCase(caseId, 'emr', { emrDiags, emrOpers }),
      predictDrgGroup({
        mainDiagCode: mainDiagCode || c.main_diag_code,
        otherDiagCodes,
        operCodes,
        totalFee: Number(c.total_fee),
        iptDays: Number(c.act_ipt_days),
      }),
    ]);

    res.json({ code: 200, data: { qcResult, drgResult } });
  } catch (err) {
    next(err);
  }
});

router.post('/annotations', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { caseId, setlListId = null, domain = 'emr', presetType = '', content, targetUserCode = 'doctor_li', targetUserName = '临床主管医师' } = req.body || {};
    if (!caseId || !content) {
      res.status(400).json({ code: 400, msg: '病例ID和批注内容不能为空' });
      return;
    }
    const id = `ANN_${uuid().slice(0, 8).toUpperCase()}`;
    const now = nowStr();
    await db.execute(
      `INSERT INTO qc_annotation (id,case_id,setl_list_id,domain,preset_type,content,author_code,author_name,target_user_code,target_user_name,reply_content,replied_at,accept_status,accept_reason,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,NULL,NULL,'pending',NULL,?)`,
      [id, caseId, setlListId, domain, presetType, content, req.user!.username, req.user!.realName, targetUserCode, targetUserName, now]
    );
    res.json({ code: 200, msg: '批注已发送', data: { id } });
  } catch (err) {
    next(err);
  }
});

router.post('/annotations/:id/reply', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { replyContent } = req.body || {};
    if (!replyContent) {
      res.status(400).json({ code: 400, msg: '回复内容不能为空' });
      return;
    }
    await db.execute('UPDATE qc_annotation SET reply_content = ?, replied_at = ? WHERE id = ?', [replyContent, nowStr(), id]);
    res.json({ code: 200, msg: '批注回复成功' });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 三、风险病例核查 (Item 20)
// ============================================================================
router.get('/risk-cases', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const riskType = String(req.query.riskType || 'all'); // wrong_group | coding_changed | ungrouped | all
    const cases = await db.query<any>("SELECT * FROM case_record WHERE year_tag = '2026' ORDER BY adm_time DESC");
    const total = cases.length || 1;

    const categorized = cases
      .map((c) => {
        const risks: string[] = [];
        if (!c.drg_code || c.case_type === 'ungrouped') risks.push('ungrouped');
        if (c.pre_code_drg_code && c.drg_code && c.pre_code_drg_code !== c.drg_code) risks.push('coding_changed');
        if ((c.main_oper_code === null && Number(c.medical_service_fee) > 3000) || Number(c.fee_ratio) > 2.5) risks.push('wrong_group');
        return { ...c, riskTypes: risks };
      })
      .filter((c) => c.riskTypes.length > 0);

    const wrongCnt = categorized.filter((c) => c.riskTypes.includes('wrong_group')).length;
    const changedCnt = categorized.filter((c) => c.riskTypes.includes('coding_changed')).length;
    const ungroupedCnt = categorized.filter((c) => c.riskTypes.includes('ungrouped')).length;

    const list = riskType === 'all' ? categorized : categorized.filter((c) => c.riskTypes.includes(riskType));
    res.json({
      code: 200,
      data: {
        summary: {
          totalCases: total,
          riskTotal: categorized.length,
          distribution: [
            { type: 'wrong_group', label: '疑似入错组病例', count: wrongCnt, ratio: round2((wrongCnt / total) * 100) },
            { type: 'coding_changed', label: '编码前后分组不一致病例', count: changedCnt, ratio: round2((changedCnt / total) * 100) },
            { type: 'ungrouped', label: '无分组/歧义病例', count: ungroupedCnt, ratio: round2((ungroupedCnt / total) * 100) },
          ],
        },
        list,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 四、病例抽样互查：抽样设置 & 核查任务跟踪 (Items 21, 22)
// ============================================================================
router.get('/sampling/tasks', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const tasks = await db.query<any>('SELECT * FROM qc_sample_task ORDER BY created_at DESC');
    res.json({
      code: 200,
      data: tasks.map((t) => ({
        ...t,
        reviewers: fromJson<any[]>(t.reviewers_json, []),
        progressPct: Number(t.total_cases) > 0 ? round2((Number(t.checked_cases) / Number(t.total_cases)) * 100) : 0,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/sampling/tasks', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const {
      taskName,
      startDate = '2026-01-01',
      endDate = '2026-12-31',
      issueFilter = 'all',
      sampleCount = 8,
      reviewers = [
        { code: 'coder_zhang', name: '病案室张编码员' },
        { code: 'drg_test', name: '软测业务测试员' },
      ],
    } = req.body || {};

    let sql = "SELECT * FROM case_record WHERE year_tag = '2026' AND adm_time >= ? AND adm_time <= ?";
    const params: any[] = [startDate, `${endDate} 23:59:59`];
    if (issueFilter === 'major') {
      sql += " AND EXISTS (SELECT 1 FROM qc_issue q WHERE q.case_id = case_record.id AND q.severity = 'major')";
    } else if (issueFilter === 'abnormal') {
      sql += " AND case_type != 'normal'";
    }
    const pool = await db.query<any>(sql, params);
    const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, Math.max(1, Math.min(Number(sampleCount), pool.length)));

    const taskId = `ST_${uuid().slice(0, 6).toUpperCase()}`;
    const taskNo = `CY${Date.now().toString().slice(-8)}`;
    const now = nowStr();

    await db.transaction(async () => {
      await db.execute(
        `INSERT INTO qc_sample_task (id,task_no,task_name,start_date,end_date,issue_filter,sample_ratio,total_cases,checked_cases,reviewers_json,status,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [taskId, taskNo, taskName || `随机抽样互查任务-${taskNo}`, startDate, endDate, issueFilter, shuffled.length, shuffled.length, 0, toJson(reviewers), 'in_progress', req.user!.username, now]
      );
      for (let i = 0; i < shuffled.length; i++) {
        const c = shuffled[i];
        const rev = reviewers[i % reviewers.length];
        await db.execute(
          `INSERT INTO qc_sample_item (id,task_id,case_id,medcasno,psn_name,dept_name,reviewer_code,reviewer_name,check_status,score,comment,checked_at) VALUES (?,?,?,?,?,?,?,?,'pending',100,NULL,NULL)`,
          [`STI_${uuid().slice(0, 8).toUpperCase()}`, taskId, c.id, c.medcasno, c.psn_name, c.dscg_dept_name, rev.code, rev.name]
        );
      }
    });

    await recordAuditLog(req, 'emr_qc', 'create_sampling_task', taskId, { totalCases: shuffled.length, issueFilter });
    res.json({ code: 200, msg: `已随机抽取 ${shuffled.length} 份病例并分配互查`, data: { taskId, taskNo, totalCases: shuffled.length } });
  } catch (err) {
    next(err);
  }
});

router.get('/sampling/tasks/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const task = await db.queryOne<any>('SELECT * FROM qc_sample_task WHERE id = ?', [id]);
    if (!task) {
      res.status(404).json({ code: 404, msg: '抽样任务不存在' });
      return;
    }
    const items = await db.query<any>('SELECT * FROM qc_sample_item WHERE task_id = ? ORDER BY id ASC', [id]);
    res.json({ code: 200, data: { ...task, reviewers: fromJson(task.reviewers_json, []), items } });
  } catch (err) {
    next(err);
  }
});

router.put('/sampling/items/:itemId', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const itemId = String(req.params.itemId);
    const { checkStatus = 'passed', score = 95, comment = '' } = req.body || {};
    const item = await db.queryOne<any>('SELECT * FROM qc_sample_item WHERE id = ?', [itemId]);
    if (!item) {
      res.status(404).json({ code: 404, msg: '互查明细不存在' });
      return;
    }
    const now = nowStr();
    await db.execute('UPDATE qc_sample_item SET check_status = ?, score = ?, comment = ?, checked_at = ? WHERE id = ?', [checkStatus, score, comment, now, itemId]);
    const stats = await db.queryOne<any>(
      "SELECT COUNT(*) AS total, SUM(CASE WHEN check_status != 'pending' THEN 1 ELSE 0 END) AS checked FROM qc_sample_item WHERE task_id = ?",
      [item.task_id]
    );
    const status = Number(stats.checked) >= Number(stats.total) ? 'completed' : 'in_progress';
    await db.execute('UPDATE qc_sample_task SET checked_cases = ?, status = ? WHERE id = ?', [Number(stats.checked || 0), status, item.task_id]);
    res.json({ code: 200, msg: '核查结果已提交' });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 五、统计分析 (Items 23–26)
// ============================================================================
router.get('/stats/homepage-quality', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const deptCode = req.query.deptCode ? String(req.query.deptCode) : null;
    const ruleCode = req.query.ruleCode ? String(req.query.ruleCode) : null;
    const startDate = req.query.startDate ? String(req.query.startDate) : null;
    const endDate = req.query.endDate ? String(req.query.endDate) : null;

    let dateClause = " WHERE c.year_tag = '2026'";
    const dateParams: any[] = [];
    if (startDate) { dateClause += ' AND c.adm_time >= ?'; dateParams.push(startDate); }
    if (endDate) { dateClause += ' AND c.adm_time <= ?'; dateParams.push(`${endDate} 23:59:59`); }

    const byDept = await db.query<any>(
      `SELECT c.dscg_dept_code AS deptCode, c.dscg_dept_name AS deptName, COUNT(DISTINCT c.id) AS totalCases,
        COUNT(DISTINCT i.case_id) AS issueCases, COUNT(i.id) AS issueCount
       FROM case_record c LEFT JOIN qc_issue i ON i.case_id = c.id AND i.domain = 'emr'
       ${dateClause} GROUP BY c.dscg_dept_code, c.dscg_dept_name ORDER BY issueCount DESC`,
      dateParams
    );
    const byRule = await db.query<any>(
      `SELECT i.rule_code AS ruleCode, i.rule_name AS ruleName, i.severity, COUNT(*) AS count
       FROM qc_issue i JOIN case_record c ON i.case_id = c.id
       ${dateClause} AND i.domain = 'emr' GROUP BY i.rule_code, i.rule_name, i.severity ORDER BY count DESC`,
      dateParams
    );
    const byMonth = await db.query<any>(
      `SELECT SUBSTR(c.adm_time, 1, 7) AS month, COUNT(DISTINCT c.id) AS totalCases, COUNT(DISTINCT i.case_id) AS issueCases
       FROM case_record c LEFT JOIN qc_issue i ON i.case_id = c.id AND i.domain = 'emr'
       ${dateClause} GROUP BY SUBSTR(c.adm_time, 1, 7) ORDER BY month ASC`,
      dateParams
    );

    let drillSql = `SELECT i.*, c.medcasno, c.psn_name, c.dscg_dept_name, c.doctor_name FROM qc_issue i JOIN case_record c ON i.case_id = c.id WHERE i.domain = 'emr'`;
    const params: any[] = [];
    if (startDate) { drillSql += ' AND c.adm_time >= ?'; params.push(startDate); }
    if (endDate) { drillSql += ' AND c.adm_time <= ?'; params.push(`${endDate} 23:59:59`); }
    if (deptCode) { drillSql += ' AND c.dscg_dept_code = ?'; params.push(deptCode); }
    if (ruleCode) { drillSql += ' AND i.rule_code = ?'; params.push(ruleCode); }
    const drillCases = await db.query<any>(`${drillSql} LIMIT 60`, params);

    res.json({
      code: 200,
      data: {
        byDept: byDept.map((d) => ({ ...d, passRate: Number(d.totalCases) > 0 ? round2(((Number(d.totalCases) - Number(d.issueCases)) / Number(d.totalCases)) * 100) : 100 })),
        byRule,
        trend: byMonth.map((m) => ({ ...m, passRate: Number(m.totalCases) > 0 ? round2(((Number(m.totalCases) - Number(m.issueCases)) / Number(m.totalCases)) * 100) : 100 })),
        drillCases,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/stats/homepage-quality/export', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.query<any>(
      `SELECT c.dscg_dept_name AS deptName, COUNT(DISTINCT c.id) AS totalCases, COUNT(DISTINCT i.case_id) AS issueCases, COUNT(i.id) AS issueCount
       FROM case_record c LEFT JOIN qc_issue i ON i.case_id = c.id AND i.domain = 'emr' WHERE c.year_tag = '2026' GROUP BY c.dscg_dept_name`
    );
    const buf = await generateExcelBuffer('病案首页质量分析', [
      { header: '科室名称', key: 'deptName', width: 18 },
      { header: '病例总数', key: 'totalCases', width: 12 },
      { header: '问题病例数', key: 'issueCases', width: 14 },
      { header: '问题总条数', key: 'issueCount', width: 14 },
    ], rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="emr-homepage-quality.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

router.get('/stats/doctor-quality', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const deptCode = req.query.deptCode ? String(req.query.deptCode) : null;
    let sql = `SELECT c.doctor_code AS doctorCode, c.doctor_name AS doctorName, c.dscg_dept_name AS deptName,
      COUNT(DISTINCT c.id) AS totalCases, COUNT(DISTINCT i.case_id) AS issueCases, COUNT(i.id) AS issueCount
      FROM case_record c LEFT JOIN qc_issue i ON i.case_id = c.id AND i.domain = 'emr'
      WHERE c.year_tag = '2026'`;
    const params: any[] = [];
    if (deptCode) { sql += ' AND c.dscg_dept_code = ?'; params.push(deptCode); }
    sql += ' GROUP BY c.doctor_code, c.doctor_name, c.dscg_dept_name ORDER BY issueCount DESC';
    const rows = await db.query<any>(sql, params);
    res.json({
      code: 200,
      data: rows.map((r) => ({ ...r, passRate: Number(r.totalCases) > 0 ? round2(((Number(r.totalCases) - Number(r.issueCases)) / Number(r.totalCases)) * 100) : 100 })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/stats/doctor-quality/export', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.query<any>(
      `SELECT c.doctor_name AS doctorName, c.dscg_dept_name AS deptName, COUNT(DISTINCT c.id) AS totalCases, COUNT(DISTINCT i.case_id) AS issueCases
       FROM case_record c LEFT JOIN qc_issue i ON i.case_id = c.id AND i.domain = 'emr' WHERE c.year_tag = '2026' GROUP BY c.doctor_name, c.dscg_dept_name`
    );
    const buf = await generateExcelBuffer('医生首页质量分析', [
      { header: '医生姓名', key: 'doctorName', width: 14 },
      { header: '所属科室', key: 'deptName', width: 18 },
      { header: '病例数', key: 'totalCases', width: 12 },
      { header: '问题病例数', key: 'issueCases', width: 14 },
    ], rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="doctor-homepage-quality.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

// Item 25: 病案工作量分析（含人工录入工作量统计）
router.get('/stats/workload', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const manual = await db.query<any>('SELECT * FROM qc_manual_workload ORDER BY stat_month DESC, created_at DESC');
    const autoStats = await db.query<any>(
      `SELECT author_code AS coderCode, author_name AS coderName, COUNT(*) AS annotationCount FROM qc_annotation GROUP BY author_code, author_name`
    );
    const sampleStats = await db.query<any>(
      `SELECT reviewer_code AS coderCode, reviewer_name AS coderName, COUNT(*) AS assignedCount, SUM(CASE WHEN check_status != 'pending' THEN 1 ELSE 0 END) AS completedCount FROM qc_sample_item GROUP BY reviewer_code, reviewer_name`
    );
    res.json({ code: 200, data: { manualRecords: manual, autoStats, sampleStats } });
  } catch (err) {
    next(err);
  }
});

router.post('/stats/workload/manual', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { stat_month, coder_code = req.user!.username, coder_name = req.user!.realName, dept_name = '病案统计科', manual_cases = 0, review_hours = 0, remark = '' } = req.body || {};
    if (!stat_month) {
      res.status(400).json({ code: 400, msg: '统计月份不能为空' });
      return;
    }
    const id = `WL_${uuid().slice(0, 6).toUpperCase()}`;
    await db.execute(
      `INSERT INTO qc_manual_workload (id,stat_month,coder_code,coder_name,dept_name,manual_cases,review_hours,remark,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [id, stat_month, coder_code, coder_name, dept_name, Number(manual_cases), Number(review_hours), remark, req.user!.username, nowStr()]
    );
    res.json({ code: 200, msg: '人工工作量录入成功', data: { id } });
  } catch (err) {
    next(err);
  }
});

// Item 26: 病案分组数据分析（编码前后DRG/DIP变化、总点数及结余变化）
router.get('/stats/grouping-change', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    const changed = await db.query<any>(
      `SELECT id, medcasno, psn_name, dscg_dept_name, doctor_name, clinical_diag_code, clinical_diag_name, main_diag_code, main_diag_name,
        pre_code_drg_code, pre_code_drg_name, pre_code_rw, pre_code_surplus,
        drg_code, drg_name, rw, surplus_amt, total_fee
       FROM case_record WHERE year_tag = '2026' AND pre_code_drg_code IS NOT NULL AND drg_code IS NOT NULL AND pre_code_drg_code != drg_code ORDER BY adm_time DESC`
    );
    const beforeRwSum = round2(changed.reduce((s, r) => s + Number(r.pre_code_rw || 0), 0));
    const afterRwSum = round2(changed.reduce((s, r) => s + Number(r.rw || 0), 0));
    const beforeSurplus = round2(changed.reduce((s, r) => s + Number(r.pre_code_surplus || 0), 0));
    const afterSurplus = round2(changed.reduce((s, r) => s + Number(r.surplus_amt || 0), 0));
    res.json({
      code: 200,
      data: {
        summary: {
          changedCount: changed.length,
          beforeTotalPoints: round2(beforeRwSum * 100),
          afterTotalPoints: round2(afterRwSum * 100),
          pointsDelta: round2((afterRwSum - beforeRwSum) * 100),
          beforeSurplus,
          afterSurplus,
          surplusDelta: round2(afterSurplus - beforeSurplus),
        },
        list: changed.map((r) => ({
          ...r,
          rwDelta: round2(Number(r.rw) - Number(r.pre_code_rw)),
          surplusDelta: round2(Number(r.surplus_amt) - Number(r.pre_code_surplus)),
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 六、系统设置 (Items 27–31)
// ============================================================================
router.get('/settings/rules', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const scene = req.query.scene ? String(req.query.scene) : null;
    const rows = scene
      ? await db.query<any>("SELECT * FROM qc_rule WHERE domain = 'emr' AND scene = ? ORDER BY sort_order ASC", [scene])
      : await db.query<any>("SELECT * FROM qc_rule WHERE domain = 'emr' ORDER BY scene ASC, sort_order ASC");
    res.json({ code: 200, data: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/settings/rules', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { rule_code, rule_name, scene = 'emr_homepage', category = 'logic', severity = 'major', impact_grouping = 1, description = '' } = req.body || {};
    const id = `QCR_${uuid().slice(0, 6).toUpperCase()}`;
    await db.execute(
      `INSERT INTO qc_rule (id,rule_code,rule_name,domain,scene,category,severity,impact_grouping,expression_type,description,enabled,sort_order,updated_at) VALUES (?,?,?,'emr',?,?,?,?,?,?,1,99,?)`,
      [id, rule_code || `EMR-${Date.now().toString().slice(-4)}`, rule_name, scene, category, severity, impact_grouping, 'custom_rule', description, nowStr()]
    );
    res.json({ code: 200, msg: '病案质控规则新增成功', data: { id } });
  } catch (err) {
    next(err);
  }
});

router.put('/settings/rules/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const id = String(req.params.id);
    const { rule_name, scene, category, severity, impact_grouping, enabled, sort_order, description } = req.body || {};
    await db.execute(
      `UPDATE qc_rule SET rule_name = COALESCE(?, rule_name), scene = COALESCE(?, scene), category = COALESCE(?, category), severity = COALESCE(?, severity), impact_grouping = COALESCE(?, impact_grouping), enabled = COALESCE(?, enabled), sort_order = COALESCE(?, sort_order), description = COALESCE(?, description), updated_at = ? WHERE id = ?`,
      [rule_name ?? null, scene ?? null, category ?? null, severity ?? null, impact_grouping ?? null, enabled ?? null, sort_order ?? null, description ?? null, nowStr(), id]
    );
    res.json({ code: 200, msg: '病案质控规则已更新' });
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
    res.json({ code: 200, msg: `已批量${enabled ? '启用' : '停用'} ${ids.length} 条病案质控规则` });
  } catch (err) {
    next(err);
  }
});

// Item 28: 批注设置
router.get('/settings/annotation-presets', requireAuth, async (_req, res, next) => {
  try {
    const db = getDb();
    res.json({ code: 200, data: await db.query<any>('SELECT * FROM qc_annotation_preset ORDER BY sort_order ASC') });
  } catch (err) {
    next(err);
  }
});

router.post('/settings/annotation-presets', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { category, title, template_text, sort_order = 10 } = req.body || {};
    const id = `AP_${uuid().slice(0, 6).toUpperCase()}`;
    await db.execute(
      `INSERT INTO qc_annotation_preset (id,category,title,template_text,sort_order,enabled) VALUES (?,?,?,?,?,1)`,
      [id, category, title, template_text, sort_order]
    );
    res.json({ code: 200, msg: '预置批注已新增', data: { id } });
  } catch (err) {
    next(err);
  }
});

router.delete('/settings/annotation-presets/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    await db.execute('DELETE FROM qc_annotation_preset WHERE id = ?', [String(req.params.id)]);
    res.json({ code: 200, msg: '预置批注已删除' });
  } catch (err) {
    next(err);
  }
});

// Items 29, 30, 31: 质检结果排序设置 / 问题病案分级设置 / 个性化设置
for (const [routePath, configKey] of [
  ['/settings/rule-sort', 'emr_rule_sort'],
  ['/settings/issue-grading', 'emr_issue_grading'],
  ['/settings/personalization', 'emr_personalization'],
] as const) {
  router.get(routePath, requireAuth, async (_req, res, next) => {
    try {
      const db = getDb();
      const row = await db.queryOne<any>('SELECT config_value_json FROM sys_kv_config WHERE config_key = ?', [configKey]);
      res.json({ code: 200, data: fromJson(row?.config_value_json, {}) });
    } catch (err) {
      next(err);
    }
  });

  router.put(routePath, requireAuth, async (req, res, next) => {
    try {
      const db = getDb();
      const val = req.body?.value ?? req.body;
      await db.execute('UPDATE sys_kv_config SET config_value_json = ?, updated_at = ? WHERE config_key = ?', [toJson(val), nowStr(), configKey]);
      res.json({ code: 200, msg: '系统配置已保存' });
    } catch (err) {
      next(err);
    }
  });
}

// ============================================================================
// 七、同屏质控：病案端 / 结算清单质控 (Item 32)
// ============================================================================
router.get('/dual-screen/:caseId', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const caseId = String(req.params.caseId);
    const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [caseId]);
    if (!c) {
      res.status(404).json({ code: 404, msg: '病例不存在' });
      return;
    }
    const setlList = await db.queryOne<any>('SELECT * FROM setl_list WHERE case_id = ?', [caseId]);
    const qc = await runQcForCase(caseId, 'both');
    const emrMain = qc.dualScreenDiff.emrMainDiag?.diag_code || c.main_diag_code;
    const setlMain = qc.dualScreenDiff.setlMainDiag?.diag_code || c.main_diag_code;

    const [emrDrg, setlDrg, moreCombos] = await Promise.all([
      predictDrgGroup({
        mainDiagCode: emrMain,
        otherDiagCodes: qc.dualScreenDiff.emrDiags.filter((d: any) => !d.is_main).map((d: any) => d.diag_code),
        operCodes: qc.dualScreenDiff.emrOpers.map((o: any) => o.oper_code),
        totalFee: Number(c.total_fee),
        iptDays: Number(c.act_ipt_days),
      }),
      predictDrgGroup({
        mainDiagCode: setlMain,
        otherDiagCodes: qc.dualScreenDiff.setlDiags.filter((d: any) => !d.is_main).map((d: any) => d.diag_code),
        operCodes: qc.dualScreenDiff.setlOpers.map((o: any) => o.oper_code),
        totalFee: Number(c.total_fee),
        iptDays: Number(c.act_ipt_days),
      }),
      buildMoreCombosForCase(caseId),
    ]);

    res.json({
      code: 200,
      data: {
        caseInfo: c,
        setlList,
        dualScreenDiff: qc.dualScreenDiff,
        emrQcIssues: qc.emrIssues,
        setlQcIssues: qc.setlIssues,
        emrDrg,
        setlDrg,
        moreCombos,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/dual-screen/:caseId/simulate-emr', requireAuth, async (req, res, next) => {
  try {
    const caseId = String(req.params.caseId);
    const { emrDiags = [], emrOpers = [] } = req.body || {};
    const db = getDb();
    const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [caseId]);
    if (!c) {
      res.status(404).json({ code: 404, msg: '病例不存在' });
      return;
    }
    const main = emrDiags.find((d: any) => Number(d.is_main) === 1)?.diag_code || emrDiags[0]?.diag_code || c.main_diag_code;
    const [qc, drg] = await Promise.all([
      runQcForCase(caseId, 'both', { emrDiags, emrOpers }),
      predictDrgGroup({
        mainDiagCode: main,
        otherDiagCodes: emrDiags.filter((d: any) => d.diag_code !== main).map((d: any) => d.diag_code),
        operCodes: emrOpers.map((o: any) => o.oper_code),
        totalFee: Number(c.total_fee),
        iptDays: Number(c.act_ipt_days),
      }),
    ]);
    res.json({ code: 200, data: { qc, drg } });
  } catch (err) {
    next(err);
  }
});

router.put('/dual-screen/:caseId/save-setl', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const caseId = String(req.params.caseId);
    const { setlDiags = [], setlOpers = [] } = req.body || {};
    const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [caseId]);
    if (!c) {
      res.status(404).json({ code: 404, msg: '病例不存在' });
      return;
    }

    const mainDiag = setlDiags.find((d: any) => Number(d.is_main) === 1) || setlDiags[0];
    const drg = await predictDrgGroup({
      mainDiagCode: mainDiag?.diag_code || c.main_diag_code,
      otherDiagCodes: setlDiags.filter((d: any) => d !== mainDiag).map((d: any) => d.diag_code),
      operCodes: setlOpers.map((o: any) => o.oper_code),
      totalFee: Number(c.total_fee),
      iptDays: Number(c.act_ipt_days),
    });

    const now = nowStr();
    await db.transaction(async () => {
      await db.execute("DELETE FROM case_diag WHERE case_id = ? AND source_doc = 'setl'", [caseId]);
      for (let i = 0; i < setlDiags.length; i++) {
        const d = setlDiags[i];
        await db.execute(
          `INSERT INTO case_diag (id,case_id,source_doc,inout_diag_type,diag_type,is_main,sort_no,diag_code,diag_name,adm_cond_type,cc_level) VALUES (?,?,'setl','2','1',?,?,?,?,?,?)`,
          [`CD_${uuid().slice(0, 8)}`, caseId, Number(d.is_main) === 1 || i === 0 ? 1 : 0, i + 1, d.diag_code, d.diag_name || d.diag_code, '1', d.cc_level || 'NONE']
        );
      }
      await db.execute("DELETE FROM case_oper WHERE case_id = ? AND source_doc = 'setl'", [caseId]);
      for (let i = 0; i < setlOpers.length; i++) {
        const o = setlOpers[i];
        await db.execute(
          `INSERT INTO case_oper (id,case_id,source_doc,is_main,sort_no,oper_code,oper_name,oper_date,anst_way,oper_dr_name,oper_level) VALUES (?,?,'setl',?,?,?,?,?,?,?,?)`,
          [`CO_${uuid().slice(0, 8)}`, caseId, Number(o.is_main) === 1 || i === 0 ? 1 : 0, i + 1, o.oper_code, o.oper_name || o.oper_code, o.oper_date || c.adm_time.slice(0, 10), '1', c.doctor_name, '三级']
        );
      }
      const emrMain = await db.queryOne<any>("SELECT diag_code FROM case_diag WHERE case_id = ? AND source_doc = 'emr' AND is_main = 1", [caseId]);
      const inconsistent = emrMain && mainDiag && emrMain.diag_code !== mainDiag.diag_code ? 1 : 0;
      await db.execute(
        `UPDATE setl_list SET drg_code = ?, drg_name = ?, rw = ?, est_surplus = ?, emr_inconsistent = ?, adjust_type = '同屏质控调整', adjust_summary = ?, updated_at = ? WHERE case_id = ?`,
        [drg.drgCode, drg.drgName, drg.rw, drg.surplusAmt, inconsistent, `同屏调整后入组 ${drg.drgCode}（RW=${drg.rw}）`, now, caseId]
      );
    });

    res.json({ code: 200, msg: '结算清单诊断手术已保存并重算入组', data: { drg } });
  } catch (err) {
    next(err);
  }
});

router.post('/dual-screen/:caseId/action', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const caseId = String(req.params.caseId);
    const { action, remark = '' } = req.body || {}; // approve | reject | revoke
    const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE case_id = ?', [caseId]);
    if (!sl) {
      res.status(404).json({ code: 404, msg: '该病例尚未生成结算清单' });
      return;
    }
    const now = nowStr();
    const nextStatus = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'pending';
    await db.execute('UPDATE setl_list SET audit_status = ?, updated_at = ? WHERE id = ?', [nextStatus, now, sl.id]);
    await db.execute(
      `INSERT INTO setl_list_snapshot (id,setl_list_id,version_no,node_name,operator_name,action_type,remark,snapshot_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [`SNAP_${uuid().slice(0, 8)}`, sl.id, Number(sl.solidified_version || 0) + 1, sl.current_node_name, req.user!.realName, action, remark || `同屏质控操作：${action}`, toJson(sl), now]
    );
    res.json({ code: 200, msg: `同屏清单操作(${action})成功`, data: { auditStatus: nextStatus } });
  } catch (err) {
    next(err);
  }
});

export default router;
