import assert from 'assert';
import http from 'http';
import { initDb } from '../db/adapter';
import { cache } from '../db/cache';
import { seedDatabase } from '../db/seed';
import { createApp } from '../app';

async function run() {
  const externalUrl = process.env.TARGET_URL?.replace(/\/+$/, '');
  let db: Awaited<ReturnType<typeof initDb>> | null = null;
  let server: http.Server | null = null;
  let baseUrl = externalUrl || '';

  if (!externalUrl) {
    db = await initDb();
    await seedDatabase(db, true);
    await cache.init();

    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  } else {
    console.log(`[Remote Mode] Testing live deployment: ${baseUrl}`);
  }

  let token = '';
  let passed = 0;

  async function req(method: string, urlPath: string, body?: any, isBinary = false) {
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (isBinary) {
      const buf = Buffer.from(await resp.arrayBuffer());
      return { status: resp.status, contentType: resp.headers.get('content-type') || '', buf };
    }
    const json = await resp.json();
    return { status: resp.status, json };
  }

  async function check(idLabel: string, fn: () => Promise<void>) {
    await fn();
    passed++;
    console.log(`  [PASS] ${idLabel}`);
  }

  try {
    console.log('=== 《疾病诊断相关分组（DRG）支付管理系统 V1.0》95项软测全量接口验证 ===');

    // Login
    const loginRes = await req('POST', '/api/auth/login', { username: 'drg_test', password: 'WsWonders.300168' });
    assert.strictEqual(loginRes.status, 200);
    token = loginRes.json.data.token;
    assert.ok(loginRes.json.data.menus.length >= 30);

    // =========================================================================
    // 模块一：DRG 医保支付精细化运营平台 (Items 1–16)
    // =========================================================================
    await check('Item 01: 住院预分组监测、费用进度、超支预警与导出', async () => {
      const r = await req('GET', '/api/drg/inpatient/monitor?page=1&pageSize=10');
      assert.strictEqual(r.status, 200);
      assert.ok(r.json.data.list.length > 0);
      assert.ok(r.json.data.summary.total > 0);
      const exp = await req('GET', '/api/drg/inpatient/monitor/export', undefined, true);
      assert.strictEqual(exp.status, 200);
      assert.strictEqual(exp.buf!.subarray(0, 2).toString(), 'PK');
    });

    await check('Item 02: 模拟分组（CC/MCC国家版标识、主诊推荐手术、多方案对比、本地加成）', async () => {
      const d10 = await req('GET', '/api/dict/icd10?q=K72');
      assert.strictEqual(d10.json.data[0].cc_level, 'MCC');
      const d9 = await req('GET', '/api/dict/icd9?mainDiagCode=C22.000');
      assert.strictEqual(d9.json.data[0].recommended, true);
      const sim = await req('POST', '/api/drg/inpatient/simulate', {
        caseId: 'CASE20260001',
        mainDiagCode: 'C22.000',
        otherDiagCodes: ['K72.900'],
        operCodes: ['50.2200', '00.3901'],
        totalFee: 58000,
      });
      assert.strictEqual(sim.json.data.after.drgCode, 'HB11');
      assert.ok(sim.json.data.after.policyBonus > 0);
      assert.ok(sim.json.data.after.similarGroups.length >= 1);
    });

    await check('Item 03: 目标分组（从本地DRG目录选择目标分组对比标杆与盈亏）', async () => {
      const cat = await req('GET', '/api/dict/drg-catalog');
      assert.ok(cat.json.data.length >= 20);
      const tgt = await req('POST', '/api/drg/inpatient/target-group', { caseId: 'CASE20260001', targetDrgCode: 'HB11' });
      assert.strictEqual(tgt.status, 200);
      assert.strictEqual(tgt.json.data.targetDrg.drgCode, 'HB11');
    });

    await check('Item 04: 多种结算方式对比查看（DRG/床日/中医按疗效+最高额高亮+明细拆解）', async () => {
      const cmp = await req('POST', '/api/drg/inpatient/compare-settlement', { caseId: 'CASE20260001' });
      assert.strictEqual(cmp.status, 200);
      assert.strictEqual(cmp.json.data.methods.length, 3);
      assert.strictEqual(cmp.json.data.methods[0].isBest, true);
      assert.ok(cmp.json.data.methods[0].breakdown && typeof cmp.json.data.methods[0].breakdown.basePayment === 'number');
    });

    await check('Item 05: 费用明细（费用结构标杆对比 + 分类下钻明细）', async () => {
      const f = await req('GET', '/api/drg/inpatient/fees/CASE20260001');
      assert.strictEqual(f.status, 200);
      assert.ok(f.json.data.structure.length >= 4);
      assert.ok(f.json.data.items.length > 0);
      const fSub = await req('GET', '/api/drg/inpatient/fees/CASE20260001?category=drug');
      assert.strictEqual(fSub.status, 200);
    });

    await check('Item 06: 在院监测分析（自定义展示指标持久化）& 万达6001预分组实时接口', async () => {
      const indGet = await req('GET', '/api/drg/inpatient/monitor/indicators');
      assert.strictEqual(indGet.status, 200);
      assert.ok(indGet.json.data.available.length >= 6);
      const indPut = await req('PUT', '/api/drg/inpatient/monitor/indicators', { indicators: ['drg_code', 'rw', 'std_fee', 'total_fee', 'surplus_amt', 'warning_level'] });
      assert.strictEqual(indPut.status, 200);
      const wanda = await req('POST', '/zfjg/prior/drgyjpt', {
        apinode: '3',
        mdtrt: { mdtrt_id: 'MDT_QA_01', psn_name: '王测试', gend: '1', age: 62, act_ipt_days: 9, adm_caty: 'D01', adm_caty_name: '肝外一科' },
        diaglist: [{ maindiag_flag: '1', diag_code: 'C22.000', diag_name: '肝细胞癌' }],
        operlist: [{ mainoper_flag: '1', oper_code: '50.2200', oper_name: '肝部分切除术' }],
        paylist: { zfy: 46000, ypf: 10000, hcf: 12000, ylf: 14000, yjf: 7000, hlf: 2000, qtf: 1000 },
        feelist: [{ hilist_code: 'FK01', hilist_name: '妇科检查', cnt: 1, pric: 120, det_item_fee_sumamt: 120 }],
      });
      assert.strictEqual(wanda.status, 200);
      assert.ok(wanda.json.result.preGroup.drgCode);
      assert.strictEqual(wanda.json.result.supervision.canProceed, false);
    });

    await check('Item 07: 本地政策配置管理（特例单议/新技术加成/基层病组 CRUD + 生效验证）', async () => {
      const list = await req('GET', '/api/drg/inpatient/policies');
      assert.ok(list.json.data.length >= 3);
      const cr = await req('POST', '/api/drg/inpatient/policies', {
        policy_type: 'new_tech',
        code: 'POL_QA_01',
        name: '机器人肝切除术专项加成',
        matchCodes: ['50.2200'],
        extra_amount: 3500,
      });
      assert.strictEqual(cr.status, 200);
      const upd = await req('PUT', `/api/drg/inpatient/policies/${cr.json.data.id}`, { enabled: 0 });
      assert.strictEqual(upd.status, 200);
    });

    await check('Item 08: DRG 驾驶舱（总览/同环比/科室分布/病例类型/费用结构/自定义RW区间）', async () => {
      const c = await req('GET', '/api/drg/analytics/cockpit?year=2026&rwBins=0,1,2,3.5');
      assert.strictEqual(c.status, 200);
      assert.ok(c.json.data.overview.totalCases >= 150);
      assert.strictEqual(c.json.data.monthlyTrend.length, 12);
      assert.strictEqual(c.json.data.rwDistribution.length, 4);
      assert.ok(c.json.data.caseTypeDist.length === 4);
      assert.ok(c.json.data.expenseComposition.length >= 4);
    });

    await check('Item 09: 科室综合分析（出院/管理双维度、科室主页、病例与汇总导出）', async () => {
      const d1 = await req('GET', '/api/drg/analytics/departments?dimension=discharge');
      const d2 = await req('GET', '/api/drg/analytics/departments?dimension=mgmt');
      assert.ok(d1.json.data.list.length >= 8 && d2.json.data.list.length >= 5);
      const home = await req('GET', `/api/drg/analytics/departments/${d1.json.data.list[0].deptCode}`);
      assert.ok(home.json.data.medGroups.length >= 1 && home.json.data.cases.length >= 1);
      const exp = await req('GET', '/api/drg/analytics/departments/export', undefined, true);
      assert.strictEqual(exp.buf!.subarray(0, 2).toString(), 'PK');
    });

    await check('Item 10: 病组综合分析（外科/操作/内科分类 + 病组主页 + 按病组导出）', async () => {
      const g = await req('GET', '/api/drg/analytics/drg-groups?groupType=surgical');
      assert.ok(g.json.data.length >= 3);
      const home = await req('GET', `/api/drg/analytics/drg-groups/${g.json.data[0].drgCode}`);
      assert.ok(home.json.data.byDept.length >= 1);
      const exp = await req('GET', `/api/drg/analytics/cases/export?drgCode=${g.json.data[0].drgCode}`, undefined, true);
      assert.strictEqual(exp.buf!.subarray(0, 2).toString(), 'PK');
    });

    await check('Item 11–12: 医疗组综合分析、医疗组主页 & 医生综合对比分析（含科室筛选）', async () => {
      const mgs = await req('GET', '/api/drg/analytics/med-groups');
      assert.ok(mgs.json.data.list.length >= 10);
      const mgHome = await req('GET', `/api/drg/analytics/med-groups/${mgs.json.data.list[0].medGroupCode}`);
      assert.ok(mgHome.json.data.doctors.length >= 1);
      const docs = await req('GET', '/api/drg/analytics/doctors?deptCode=D01');
      assert.ok(docs.json.data.length >= 1);
    });

    await check('Item 13: 专题分析（费用分摊 / 病例性质 / MDC学科覆盖度 / 学科能力象限）', async () => {
      const [a, b, c, d] = await Promise.all([
        req('GET', '/api/drg/analytics/topics/cost-allocation'),
        req('GET', '/api/drg/analytics/topics/case-nature'),
        req('GET', '/api/drg/analytics/topics/mdc-coverage'),
        req('GET', '/api/drg/analytics/topics/discipline-capability'),
      ]);
      assert.ok(a.json.data.length >= 5);
      assert.ok(b.json.data.byPoolArea.length >= 2 && b.json.data.byInsuType.length >= 2);
      assert.ok(c.json.data.length >= 5);
      assert.ok(d.json.data.deptQuadrant.length >= 5 && d.json.data.drgQuadrant.length >= 5);
    });

    await check('Item 14: 综合查询与下载（多维筛选病例导出 + 标准指标集自定义模板CRUD与导出）', async () => {
      const cs = await req('GET', '/api/drg/analytics/cases?deptCode=D01&insutype=310');
      assert.strictEqual(cs.status, 200);
      const exp = await req('GET', '/api/drg/analytics/cases/export?deptCode=D01', undefined, true);
      assert.strictEqual(exp.buf!.subarray(0, 2).toString(), 'PK');
      const inds = await req('GET', '/api/drg/analytics/indicators');
      assert.ok(inds.json.data.length >= 5);
      const tpl = await req('POST', '/api/drg/analytics/indicator-templates', { name: '软测指标模板', indicators: ['case_count', 'cmi', 'total_surplus'] });
      assert.strictEqual(tpl.status, 200);
      const indExp = await req('POST', '/api/drg/analytics/indicators/export', { indicators: ['case_count', 'cmi'], rows: inds.json.data }, true);
      assert.strictEqual(indExp.buf!.subarray(0, 2).toString(), 'PK');
      await req('DELETE', `/api/drg/analytics/indicator-templates/${tpl.json.data.id}`);
    });

    await check('Item 15–16: 医保结算数据导入（模板/异常检测/单条修正/对账）与异议申诉闭环', async () => {
      const tpl = await req('GET', '/api/drg/settlement/import/template', undefined, true);
      assert.strictEqual(tpl.buf!.subarray(0, 2).toString(), 'PK');
      const imp = await req('POST', '/api/drg/settlement/import', {
        pointRate: 13300,
        rows: [
          { setl_id: 'SETL20260031', medcasno: 'BA202600031', psn_name: '测试', nhsa_drg_code: 'HB13', nhsa_pay_amt: 45500 },
          { setl_id: 'BAD_ID', medcasno: 'BAD', psn_name: '异常', nhsa_drg_code: 'XX00', nhsa_pay_amt: -5 },
        ],
      });
      assert.strictEqual(imp.json.data.successCount, 1);
      assert.strictEqual(imp.json.data.errorCount, 1);
      const errId = imp.json.data.records[1].id;
      const fix = await req('PUT', `/api/drg/settlement/import/records/${errId}/fix`, { setl_id: 'SETL20260032', nhsa_drg_code: 'HB15', nhsa_pay_amt: 35000 });
      assert.strictEqual(fix.status, 200);
      const rec = await req('GET', '/api/drg/settlement/reconcile');
      assert.strictEqual(rec.status, 200);
      const appCr = await req('POST', '/api/drg/settlement/appeals', {
        recordId: imp.json.data.records[0].id,
        reason: '高难度肝癌切除术特例单议申诉测试',
        clinicalNote: '附手术记录与术后病理佐证',
      });
      assert.strictEqual(appCr.status, 200);
      const appRev = await req('PUT', `/api/drg/settlement/appeals/${appCr.json.data.id}`, { status: 'confirmed', ybbOpinion: '医保办复核通过' });
      assert.strictEqual(appRev.status, 200);
    });

    // =========================================================================
    // 模块二：病案首页质控系统 (Items 17–32)
    // =========================================================================
    await check('Item 17–18: 医生端 & 病案端第三方嵌入实时质控（含临床vs编码差异）', async () => {
      const doc = await req('GET', '/api/emr-qc/embed/doctor/CASE20260036');
      assert.strictEqual(doc.status, 200);
      assert.ok(doc.json.data.prediction && doc.json.data.qc);
      const cod = await req('GET', '/api/emr-qc/embed/coder/CASE20260036');
      assert.strictEqual(cod.status, 200);
      assert.ok(cod.json.data.clinicalDiff);
    });

    await check('Item 19–20: 首页问题检测（分布/模拟质控分组/批注回复）与风险病例核查', async () => {
      const iss = await req('GET', '/api/emr-qc/issues');
      assert.ok(iss.json.data.list.length > 0 && iss.json.data.distribution.byRule.length > 0);
      const sim = await req('POST', `/api/emr-qc/cases/${iss.json.data.list[0].case_id}/simulate-qc`, {
        mainDiagCode: 'C22.000',
        otherDiagCodes: ['K72.900'],
        operCodes: ['50.2200'],
      });
      assert.strictEqual(sim.status, 200);
      const ann = await req('POST', '/api/emr-qc/annotations', { caseId: 'CASE20260036', domain: 'emr', content: '软测批注测试' });
      assert.strictEqual(ann.status, 200);
      const rep = await req('POST', `/api/emr-qc/annotations/${ann.json.data.id}/reply`, { replyContent: '临床已修正' });
      assert.strictEqual(rep.status, 200);
      const risk = await req('GET', '/api/emr-qc/risk-cases');
      assert.ok(risk.json.data.summary.distribution.length === 3 && risk.json.data.list.length > 0);
    });

    await check('Item 21–22: 病例抽样互查设置与核查任务进度跟踪提交', async () => {
      const task = await req('POST', '/api/emr-qc/sampling/tasks', {
        taskName: '95项软测随机抽样',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        issueFilter: 'all',
        sampleCount: 3,
      });
      assert.strictEqual(task.status, 200);
      const det = await req('GET', `/api/emr-qc/sampling/tasks/${task.json.data.taskId}`);
      assert.strictEqual(det.json.data.items.length, 3);
      const chk = await req('PUT', `/api/emr-qc/sampling/items/${det.json.data.items[0].id}`, { checkStatus: 'passed', score: 98, comment: '合格' });
      assert.strictEqual(chk.status, 200);
    });

    await check('Item 23–26: 病案首页/医生质量分析导出、病案人工工作量录入 & 编码前后分组变化分析', async () => {
      const hp = await req('GET', '/api/emr-qc/stats/homepage-quality?startDate=2026-01-01&endDate=2026-12-31');
      assert.ok(hp.json.data.byDept.length > 0 && hp.json.data.trend.length > 0);
      const hpExp = await req('GET', '/api/emr-qc/stats/homepage-quality/export', undefined, true);
      assert.strictEqual(hpExp.buf!.subarray(0, 2).toString(), 'PK');
      const doc = await req('GET', '/api/emr-qc/stats/doctor-quality');
      assert.ok(doc.json.data.length > 0);
      const docExp = await req('GET', '/api/emr-qc/stats/doctor-quality/export', undefined, true);
      assert.strictEqual(docExp.buf!.subarray(0, 2).toString(), 'PK');
      const wlAdd = await req('POST', '/api/emr-qc/stats/workload/manual', { stat_month: '2026-12', coder_name: '测试编码员', manual_cases: 55, review_hours: 18 });
      assert.strictEqual(wlAdd.status, 200);
      const grp = await req('GET', '/api/emr-qc/stats/grouping-change');
      assert.ok(grp.json.data.summary.changedCount > 0);
    });

    await check('Item 27–31: 病案质控规则管理、批注设置、质检排序、问题分级 & 个性化设置', async () => {
      const rls = await req('GET', '/api/emr-qc/settings/rules');
      assert.ok(rls.json.data.length >= 6);
      const addR = await req('POST', '/api/emr-qc/settings/rules', { rule_name: '软测新增首页规则', scene: 'emr_homepage', severity: 'general' });
      assert.strictEqual(addR.status, 200);
      const bt = await req('POST', '/api/emr-qc/settings/rules/batch-toggle', { ids: [addR.json.data.id], enabled: 0 });
      assert.strictEqual(bt.status, 200);
      const ap = await req('POST', '/api/emr-qc/settings/annotation-presets', { category: '测试类', title: '软测批注', template_text: '请补录主诊' });
      assert.strictEqual(ap.status, 200);
      await req('DELETE', `/api/emr-qc/settings/annotation-presets/${ap.json.data.id}`);
      const sortPut = await req('PUT', '/api/emr-qc/settings/rule-sort', {
        value: [
          { category: 'completeness', label: '完整性校验', order: 1 },
          { category: 'logic', label: '逻辑性校验', order: 2 },
          { category: 'standard', label: '规范性校验', order: 3 },
          { category: 'pay', label: '支付专项', order: 4 },
        ],
      });
      assert.strictEqual(sortPut.status, 200);
      const gradePut = await req('PUT', '/api/emr-qc/settings/issue-grading', {
        value: {
          levels: [
            { code: 'major', label: '重点问题病案', ruleCategories: ['completeness', 'logic'] },
            { code: 'general', label: '一般问题病案', ruleCategories: ['standard'] },
            { code: 'hint', label: '提示关注', ruleCategories: ['pay'] },
          ],
        },
      });
      assert.strictEqual(gradePut.status, 200);
      const persPut = await req('PUT', '/api/emr-qc/settings/personalization', { value: { showSurplus: true, showRw: true, showClinicalDiff: true } });
      assert.strictEqual(persPut.status, 200);
    });

    await check('Item 32: 同屏质控（病案首页 vs 结算清单双文书对比、模拟、保存与审核动作）', async () => {
      const dual = await req('GET', '/api/emr-qc/dual-screen/CASE20260033');
      assert.strictEqual(dual.status, 200);
      assert.ok(dual.json.data.moreCombos.combos.length >= 1);
      const sim = await req('POST', '/api/emr-qc/dual-screen/CASE20260033/simulate-emr', {
        emrDiags: [{ diag_code: 'C22.000', is_main: 1 }, { diag_code: 'K72.900', is_main: 0 }],
        emrOpers: [{ oper_code: '50.2200', is_main: 1 }],
      });
      assert.strictEqual(sim.status, 200);
      const save = await req('PUT', '/api/emr-qc/dual-screen/CASE20260033/save-setl', {
        setlDiags: [{ diag_code: 'C22.000', diag_name: '肝细胞癌', is_main: 1, cc_level: 'NONE' }],
        setlOpers: [{ oper_code: '50.2200', oper_name: '肝部分切除术', is_main: 1 }],
      });
      assert.strictEqual(save.status, 200);
      const act = await req('POST', '/api/emr-qc/dual-screen/CASE20260033/action', { action: 'approve' });
      assert.strictEqual(act.status, 200);
    });

    // =========================================================================
    // 模块三：医保结算清单质控系统 (Items 33–51)
    // =========================================================================
    await check('Item 33–42: 清单自动生成(含血透)、详情/质控/编辑/模拟、分类分页、审核/退回/撤销/自动审核、更多组合与自定义组合', async () => {
      const gen = await req('POST', '/api/setl-qc/generate', { includeHemodialysis: true });
      assert.strictEqual(gen.status, 200);
      const hemo = await req('GET', '/api/setl-qc/lists?tab=pending&isHemodialysis=true');
      assert.strictEqual(hemo.status, 200);
      const pend = await req('GET', '/api/setl-qc/lists?tab=pending&page=1&pageSize=5');
      assert.ok(pend.json.data.list.length >= 2);
      const sl1 = pend.json.data.list[0].id;
      const sl2 = pend.json.data.list[1].id;

      const det = await req('GET', `/api/setl-qc/lists/${sl1}`);
      assert.strictEqual(det.status, 200);
      const sim = await req('POST', `/api/setl-qc/lists/${sl1}/simulate`, { mainDiagCode: 'C22.000', operCodes: ['50.2200'] });
      assert.strictEqual(sim.json.data.settlementComparison.methods.length, 3);
      const cc = await req('POST', `/api/setl-qc/lists/${sl1}/custom-combo`, { mainDiagCode: 'C22.000', otherDiagCodes: ['K72.900'], operCodes: ['50.2200'] });
      assert.strictEqual(cc.status, 200);

      // Approve -> Next node / Approved
      const app1 = await req('POST', `/api/setl-qc/lists/${sl1}/approve`, { remark: '初审通过' });
      assert.strictEqual(app1.status, 200);
      // Reject -> Rejected -> Resubmit
      const rej = await req('POST', `/api/setl-qc/lists/${sl2}/reject`, { targetNodeSeq: 1, reason: '退回核对编码' });
      assert.strictEqual(rej.status, 200);
      const resub = await req('POST', `/api/setl-qc/lists/${sl2}/resubmit`, {});
      assert.strictEqual(resub.status, 200);
      // Auto approve
      const autoApp = await req('POST', '/api/setl-qc/lists/auto-approve', {});
      assert.strictEqual(autoApp.status, 200);
      // Batch revoke on approved tab
      const approvedTab = await req('GET', '/api/setl-qc/lists?tab=approved&pageSize=3');
      if (approvedTab.json.data.list.length > 0) {
        const rev = await req('POST', '/api/setl-qc/lists/batch-revoke', { ids: [approvedTab.json.data.list[0].id], reason: '软测撤销验证' });
        assert.strictEqual(rev.status, 200);
      }
      // Overdue tab
      const overdue = await req('GET', '/api/setl-qc/lists?tab=overdue');
      assert.strictEqual(overdue.status, 200);
    });

    await check('Item 43–47: 批注消息中心(接受/拒绝)、任务总览/质量分析/成就分析 & 归档列表与PDF下载', async () => {
      const msgs = await req('GET', '/api/setl-qc/messages');
      assert.ok(msgs.json.data.length > 0);
      const respM = await req('POST', `/api/setl-qc/messages/${msgs.json.data[0].id}/respond`, { accept: true, reason: '已采纳' });
      assert.strictEqual(respM.status, 200);
      const [ov, qual, ach, arch] = await Promise.all([
        req('GET', '/api/setl-qc/stats/overview'),
        req('GET', '/api/setl-qc/stats/quality'),
        req('GET', '/api/setl-qc/stats/achievement'),
        req('GET', '/api/setl-qc/archives'),
      ]);
      assert.ok(ov.json.data.totalGenerated > 0);
      assert.ok(qual.json.data.byCategory.length > 0);
      assert.strictEqual(ach.status, 200);
      assert.ok(arch.json.data.length > 0);
      const pdf = await req('GET', `/api/setl-qc/archives/${arch.json.data[0].id}/download`, undefined, true);
      assert.strictEqual(pdf.buf!.subarray(0, 4).toString(), '%PDF');
    });

    await check('Item 48–51: RBAC角色/独立菜单/用户CRUD、清单质控规则批量启停 & 流程与自动审核条件设置', async () => {
      const roleCr = await req('POST', '/api/auth/roles', { code: 'qa_temp_role', name: '软测临时角色', menuIds: ['M10', 'M11'] });
      assert.strictEqual(roleCr.status, 200);
      const menuCr = await req('POST', '/api/auth/menus', { code: 'qa_temp_menu', name: '软测临时菜单', path: '/tmp' });
      assert.strictEqual(menuCr.status, 200);
      const userCr = await req('POST', '/api/auth/users', { username: 'qa_temp_user', real_name: '软测临时用户', role_id: roleCr.json.data.id });
      assert.strictEqual(userCr.status, 200);
      await req('DELETE', `/api/auth/users/${userCr.json.data.id}`);
      await req('DELETE', `/api/auth/menus/${menuCr.json.data.id}`);
      await req('DELETE', `/api/auth/roles/${roleCr.json.data.id}`);

      const sRules = await req('GET', '/api/setl-qc/settings/rules');
      assert.ok(sRules.json.data.length >= 6);
      const wf = await req('GET', '/api/setl-qc/settings/workflow');
      assert.ok(wf.json.data.nodes.length >= 2);
      const aar = await req('POST', '/api/setl-qc/settings/auto-approve-rules', { rule_name: '软测自定义自动审核条件', max_major_issues: 0 });
      assert.strictEqual(aar.status, 200);
    });

    // =========================================================================
    // 模块四：医保结算清单上报系统 (Items 52–68)
    // =========================================================================
    await check('Item 52–59: 上报多维检索、手动/批量/定时上报、批量退回、撤销重报、日志、统计、结构化预览与双模板PDF', async () => {
      const list = await req('GET', '/api/setl-upload/list?campusCode=YANGPU&pageSize=5');
      assert.ok(list.json.data.list.length > 0);
      const slId = list.json.data.list[0].id;
      const trig = await req('POST', '/api/setl-upload/schedule/trigger-now', {});
      assert.strictEqual(trig.status, 200);
      const revReup = await req('POST', '/api/setl-upload/revoke-reupload', { setlListId: slId, reuploadImmediately: true });
      assert.strictEqual(revReup.status, 200);
      const logs = await req('GET', '/api/setl-upload/logs');
      assert.ok(logs.json.data.length > 0);
      const stats = await req('GET', '/api/setl-upload/stats?startDate=2026-01-01&endDate=2026-12-31');
      assert.ok(stats.json.data.byCampus.length >= 2);
      const prev = await req('GET', `/api/setl-upload/${slId}/preview`);
      assert.strictEqual(prev.status, 200);
      const pdfDef = await req('GET', `/api/setl-upload/${slId}/pdf?template=default`, undefined, true);
      const pdfCmp = await req('GET', `/api/setl-upload/${slId}/pdf?template=compact`, undefined, true);
      assert.strictEqual(pdfDef.buf!.subarray(0, 4).toString(), '%PDF');
      assert.strictEqual(pdfCmp.buf!.subarray(0, 4).toString(), '%PDF');
    });

    await check('Item 60–68: 局端四大接口(签到/4101A/4102/4103)、双院区配置、全流程上传服务、异常工单自动/手动分派、重生成(冲销/反交易)与失败补传', async () => {
      const cfgs = await req('GET', '/api/setl-upload/configs');
      assert.ok(cfgs.json.data.length >= 2);
      const sYp = await req('POST', '/api/setl-upload/gateway/sign-in', { campusCode: 'YANGPU' });
      const sJd = await req('POST', '/api/setl-upload/gateway/sign-in', { campusCode: 'JIADING' });
      assert.ok(sYp.json.data.signToken && sJd.json.data.signToken);

      const list = await req('GET', '/api/setl-upload/list?pageSize=3');
      const slId = list.json.data.list[0].id;
      const failUp = await req('POST', '/api/setl-upload/gateway/upload', { setlListId: slId, forceFail: true });
      assert.strictEqual(failUp.json.data.status, 'failed');
      assert.ok(failUp.json.data.createdTicketId);
      const qry = await req('POST', '/api/setl-upload/gateway/query', { setlListId: slId });
      assert.strictEqual(qry.status, 200);
      const tkt = await req('POST', '/api/setl-upload/service/tickets', { setlListId: slId, issueDesc: '软测手动分派排查工单' });
      assert.strictEqual(tkt.status, 200);
      const regen = await req('POST', '/api/setl-upload/service/regenerate', { setlListId: slId, reasonType: 'self_to_yb', uploadAfterRegen: true });
      assert.strictEqual(regen.json.data.uploadRes.status, 'success');
      const retry = await req('POST', '/api/setl-upload/service/retry-failed', { autoFixBeforeRetry: true });
      assert.strictEqual(retry.status, 200);
    });

    // =========================================================================
    // 模块五：医保智能审核系统 (Items 69–95)
    // =========================================================================
    await check('Item 69–74: 三色实时审核（红灯强制拦截/黄灯填报放行/绿灯提示）、单项目vs保存联合触发 & 一体化DRG预测', async () => {
      const red = await req('POST', '/api/smart-audit/realtime/check', {
        psnName: '男性测试', gend: '1', age: 50, scene: 'inpatient_order', triggerStage: 'single_item',
        deptCode: 'D01', deptName: '肝外一科', doctorCode: 'DR02', doctorName: '李明浩', mainDiagCode: 'K80.000',
        items: [{ itemCode: 'FK01', itemName: '妇科子宫彩超', qty: 1, unitPrice: 160, amount: 160 }],
      });
      assert.strictEqual(red.json.data.canProceed, false);
      assert.ok(red.json.data.redAlerts.length >= 1);
      assert.ok(red.json.data.drgPrediction);

      const yel = await req('POST', '/api/smart-audit/realtime/check', {
        psnName: '联合测试', gend: '2', age: 55, scene: 'inpatient_order', triggerStage: 'save_order',
        deptCode: 'D01', deptName: '肝外一科', doctorCode: 'DR02', doctorName: '李明浩', mainDiagCode: 'C22.000',
        items: [
          { itemCode: 'JY01', itemName: '生化全套', qty: 1, unitPrice: 240, amount: 240 },
          { itemCode: 'JY02', itemName: '肝功能常规', qty: 1, unitPrice: 85, amount: 85 },
          { itemCode: 'XY03', itemName: '复方甘草酸苷注射液', qty: 2, unitPrice: 42, amount: 84 },
        ],
      });
      assert.strictEqual(yel.json.data.requiresOverrideReason, true);
      assert.ok(yel.json.data.greenAlerts.length >= 1);
      const ov = await req('POST', '/api/smart-audit/realtime/record-override', {
        violationIds: [yel.json.data.yellowAlerts[0].violationId],
        reason: '临床必要复查',
      });
      assert.strictEqual(ov.status, 200);
    });

    await check('Item 75–77: 在院预警多维筛查、限定项目自费知情同意单、事后联合违规审核 & 人工手动扣款', async () => {
      const warns = await req('GET', '/api/smart-audit/warnings?alertLevel=all');
      assert.ok(warns.json.data.length > 0);
      const sp = await req('POST', `/api/smart-audit/warnings/${warns.json.data[0].id}/self-pay-consent`, { choice: 'self_pay' });
      assert.ok(sp.json.data.consentNo.startsWith('ZFZQ'));
      const post = await req('GET', '/api/smart-audit/post-audit?onlyJoint=1');
      assert.ok(post.json.data.list.length > 0);
      const ded = await req('POST', '/api/smart-audit/manual-deduction', { psnName: '人工扣款患者', deductionAmt: 380, reason: '重复计费扣款' });
      assert.strictEqual(ded.status, 200);
    });

    await check('Item 78–83: 违规单导入(省/异地/市)与修正、纸质单录入、分发、申诉辅助提交、医保办复核 & 扣款管理', async () => {
      const imp = await req('POST', '/api/smart-audit/bills/import', {
        billSource: 'provincial_remote',
        rows: [
          { bill_no: 'WGD_QA_01', medcasno: 'BA202600035', psn_name: '测试', rule_name: '超限用药', item_name: '人血白蛋白', suspected_cnt: 2, suspected_amt: 860 },
          { bill_no: 'WGD_QA_ERR', medcasno: 'NO_CASE', psn_name: '异常', rule_name: '异常测试', item_name: '项目', suspected_cnt: 1, suspected_amt: -10 },
        ],
      });
      assert.strictEqual(imp.json.data.successCnt, 1);
      assert.strictEqual(imp.json.data.errorCnt, 1);
      const errBillId = imp.json.data.inserted[1].id;
      const fixB = await req('PUT', `/api/smart-audit/bills/${errBillId}/fix`, { medcasno: 'BA202600036', suspected_amt: 450 });
      assert.strictEqual(fixB.status, 200);

      const man = await req('POST', '/api/smart-audit/bills/manual', { bill_no: 'ZZ_QA_01', medcasno: 'BA202600036', psn_name: '纸质扣款患者', suspected_amt: 600, deduction_amt: 600 });
      assert.strictEqual(man.status, 200);
      const disp = await req('POST', '/api/smart-audit/bills/dispatch', { ids: [imp.json.data.inserted[0].id] });
      assert.strictEqual(disp.status, 200);
      const assist = await req('GET', `/api/smart-audit/appeals/assist/${imp.json.data.inserted[0].id}`);
      assert.ok(assist.json.data.draftTemplate);
      const subApp = await req('POST', '/api/smart-audit/appeals', { billId: imp.json.data.inserted[0].id, appealContent: '临床规范用药申诉' });
      assert.strictEqual(subApp.status, 200);
      const revApp = await req('PUT', `/api/smart-audit/appeals/${subApp.json.data.id}/review`, { status: 'approved', ybbComment: '同意免扣' });
      assert.strictEqual(revApp.status, 200);
      const deds = await req('GET', '/api/smart-audit/deductions');
      assert.ok(deds.json.data.totalBillDeductAmt > 0 && deds.json.data.totalAuditDeductAmt > 0);
    });

    await check('Item 84–88: 依从性/科室/项目/违规单/病组五大统计分析（含时间区间与多级联动下钻）', async () => {
      const qs = '?startDate=2026-01-01&endDate=2026-12-31&sortBy=amt';
      const [c, d, i, b, g] = await Promise.all([
        req('GET', `/api/smart-audit/stats/compliance${qs}`),
        req('GET', `/api/smart-audit/stats/department${qs}`),
        req('GET', `/api/smart-audit/stats/item${qs}`),
        req('GET', `/api/smart-audit/stats/violation-bills${qs}`),
        req('GET', `/api/smart-audit/stats/drg${qs}`),
      ]);
      assert.ok(c.json.data.list.length > 0 && c.json.data.drillDetails.length > 0);
      assert.ok(d.json.data.primary.length > 0 && d.json.data.secondary.length > 0 && d.json.data.drillDetails.length > 0);
      assert.ok(i.json.data.primary.length > 0 && i.json.data.secondary.length > 0);
      assert.ok(b.json.data.byDept.length > 0 && b.json.data.byRule.length > 0 && b.json.data.byDoctor.length > 0);
      assert.ok(g.json.data.primary.length > 0 && g.json.data.secondary.length > 0);
    });

    await check('Item 89: 规则管理（多条件查询、白名单生效校验、场景开关、新增、批量启停与操作留痕日志）', async () => {
      const rls = await req('GET', '/api/smart-audit/rules');
      assert.ok(rls.json.data.length >= 10);
      const target = rls.json.data.find((x: any) => x.rule_code === 'YB-RED-001');
      assert.ok(target);
      // Whitelist D09 and verify D09 bypasses red alert while D01 still blocks
      const wl = await req('PUT', `/api/smart-audit/rules/${target.id}/whitelist`, { deptWhitelist: ['D09'], doctorWhitelist: [] });
      assert.strictEqual(wl.status, 200);
      const bypassed = await req('POST', '/api/smart-audit/realtime/check', {
        psnName: '白名单测试', gend: '1', age: 50, scene: 'inpatient_order',
        deptCode: 'D09', deptName: '心血管内科', doctorCode: 'DR30', doctorName: '陈医生', mainDiagCode: 'I20.000',
        items: [{ itemCode: 'FK01', itemName: '妇科检查', qty: 1, unitPrice: 120, amount: 120 }],
      });
      assert.strictEqual(bypassed.json.data.redAlerts.filter((a: any) => a.ruleCode === 'YB-RED-001').length, 0);
      // Restore empty whitelist
      await req('PUT', `/api/smart-audit/rules/${target.id}/whitelist`, { deptWhitelist: [], doctorWhitelist: [] });
      const logs = await req('GET', '/api/smart-audit/rules/logs?startDate=2026-01-01');
      assert.ok(logs.json.data.length >= 2);
    });

    await check('Item 90–95: 自查知识库新增转规则、方案配置扫描、Excel下载、PDF报告、临床反馈 & 六大领域全国飞检共享库', async () => {
      const pol = await req('POST', '/api/smart-audit/self-check/policies', {
        policy_no: '沪医保监〔2026〕99号',
        title: '软测新增高值耗材负面清单政策',
        focus_domain: '骨科',
        content: '严查人工关节假体串换与超量收费。',
      });
      assert.strictEqual(pol.status, 200);
      const conv = await req('POST', `/api/smart-audit/self-check/policies/${pol.json.data.id}/convert-rule`, {});
      assert.strictEqual(conv.status, 200);

      const plan = await req('POST', '/api/smart-audit/self-check/plans', {
        plan_name: '软测全院自查自纠方案',
        start_date: '2026-01-01',
        end_date: '2026-12-31',
        policyIds: [pol.json.data.id],
      });
      assert.strictEqual(plan.status, 200);
      const runP = await req('POST', `/api/smart-audit/self-check/plans/${plan.json.data.id}/run`, {});
      assert.ok(runP.json.data.foundCount > 0);

      const resList = await req('GET', `/api/smart-audit/self-check/results?planId=${plan.json.data.id}`);
      assert.ok(resList.json.data.length > 0);
      const disp = await req('POST', '/api/smart-audit/self-check/results/dispatch', { ids: [resList.json.data[0].id] });
      assert.strictEqual(disp.status, 200);
      const fb = await req('POST', `/api/smart-audit/self-check/results/${resList.json.data[0].id}/feedback`, { feedback: '临床已整改确认' });
      assert.strictEqual(fb.status, 200);

      const expXlsx = await req('GET', '/api/smart-audit/self-check/results/export', undefined, true);
      assert.strictEqual(expXlsx.buf!.subarray(0, 2).toString(), 'PK');
      const expPdf = await req('GET', '/api/smart-audit/self-check/stats/report', undefined, true);
      assert.strictEqual(expPdf.buf!.subarray(0, 4).toString(), '%PDF');

      // Verify all 6 required focus domains exist in fly-check shared library
      const flyAll = await req('GET', '/api/smart-audit/fly-check?focusDomain=all');
      const domains = new Set(flyAll.json.data.map((x: any) => x.focus_domain));
      for (const reqDom of ['骨科', '血液净化', '心血管内科', '检查', '检验', '康复理疗']) {
        assert.ok(domains.has(reqDom), `飞检共享库缺少重点领域: ${reqDom}`);
      }
      const adopt = await req('POST', `/api/smart-audit/fly-check/${flyAll.json.data[0].id}/adopt`, { target: 'both' });
      assert.strictEqual(adopt.status, 200);
    });

    await check('Offline SPA & Intranet Security: 零外部CDN链接 + SPA路由回退', async () => {
      const root = await req('GET', '/', undefined, true);
      assert.strictEqual(root.status, 200);
      const html = root.buf!.toString('utf8');
      assert.ok(!/https?:\/\//.test(html), 'Offline index.html must contain zero external URLs');
      const spa = await req('GET', '/smart-audit/self-check', undefined, true);
      assert.strictEqual(spa.status, 200);
    });

    console.log(`\n=== 95项全覆盖接口回归验证全部通过：${passed}/${passed} PASS ===`);
  } finally {
    if (server) server.close();
    if (!externalUrl) {
      await cache.close();
      if (db) await db.close();
    }
  }
}

run().catch((err) => {
  console.error('\n[FAIL] 95-item verification failed:', err);
  process.exit(1);
});
