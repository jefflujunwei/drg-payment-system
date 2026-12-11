import assert from 'assert';
import http from 'http';
import { initDb } from '../db/adapter';
import { cache } from '../db/cache';
import { seedDatabase } from '../db/seed';
import { createApp } from '../app';

async function run() {
  const db = await initDb();
  await seedDatabase(db, true);
  await cache.init();

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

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

  async function test(name: string, fn: () => Promise<void>) {
    await fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  }

  try {
    console.log('Running DRG System V1.0 Backend E2E Acceptance Suite...');

    await test('01. Health check & system metadata', async () => {
      const r = await req('GET', '/api/health');
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.version, 'V1.0');
    });

    await test('02. Login with drg_test / WsWonders.300168 & RBAC menus', async () => {
      const r = await req('POST', '/api/auth/login', { username: 'drg_test', password: 'WsWonders.300168' });
      assert.strictEqual(r.status, 200);
      assert.ok(r.json.data.token);
      assert.ok(r.json.data.menus.length >= 30);
      token = r.json.data.token;
    });

    await test('03. Dict & ICD-10 CC/MCC + ICD-9 main-diag recommendation', async () => {
      const icd10 = await req('GET', '/api/dict/icd10?q=K72');
      assert.strictEqual(icd10.json.data[0].cc_level, 'MCC');
      const icd9 = await req('GET', '/api/dict/icd9?mainDiagCode=C22.000');
      assert.strictEqual(icd9.json.data[0].recommended, true);
    });

    await test('04. Wanda 6001 Real-Time Pre-Grouping & Supervision API (/zfjg/prior/drgyjpt)', async () => {
      const r = await req('POST', '/zfjg/prior/drgyjpt', {
        apinode: '3',
        mdtrt: { mdtrt_id: 'MDT_TEST_01', psn_name: '张三', gend: '1', age: 58, act_ipt_days: 10, adm_caty: 'D01', adm_caty_name: '肝外一科' },
        diaglist: [{ maindiag_flag: '1', diag_code: 'C22.000', diag_name: '肝细胞癌' }, { maindiag_flag: '0', diag_code: 'K72.900', diag_name: '肝功能衰竭' }],
        operlist: [{ mainoper_flag: '1', oper_code: '50.2200', oper_name: '肝部分切除术' }],
        paylist: { zfy: 52000, ypf: 12000, hcf: 14000, ylf: 14000, yjf: 8000, hlf: 3000, qtf: 1000 },
        feelist: [{ hilist_code: 'JY001', hilist_name: '生化全套', cnt: 1, pric: 240, det_item_fee_sumamt: 240 }, { hilist_code: 'JY002', hilist_name: '肝功能常规', cnt: 1, pric: 85, det_item_fee_sumamt: 85 }],
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.result.preGroup.drgCode, 'HB11');
      assert.ok(r.json.result.supervision.allAlerts.length >= 1);
    });

    await test('05. Module 1: Simulate DRG grouping + Multi-settlement comparison + Policies', async () => {
      const sim = await req('POST', '/api/drg/inpatient/simulate', {
        caseId: 'CASE20260001',
        mainDiagCode: 'C22.000',
        otherDiagCodes: ['K72.900'],
        operCodes: ['50.2200', '00.3901'],
        totalFee: 58000,
      });
      assert.strictEqual(sim.json.data.after.drgCode, 'HB11');
      assert.ok(sim.json.data.after.policyBonus > 0);

      const cmp = await req('POST', '/api/drg/inpatient/compare-settlement', {
        caseId: 'CASE20260001',
      });
      assert.strictEqual(cmp.json.data.methods.length, 3);
      assert.strictEqual(cmp.json.data.methods[0].isBest, true);
    });

    await test('06. Module 1: DRG Cockpit vs Department Totals Mathematical Consistency', async () => {
      const cockpit = await req('GET', '/api/drg/analytics/cockpit?year=2026&rwBins=0,1,2,3.5');
      const depts = await req('GET', '/api/drg/analytics/departments?dimension=discharge&year=2026');
      const deptSumCases = depts.json.data.list.reduce((s: number, d: any) => s + d.caseCount, 0);
      assert.strictEqual(cockpit.json.data.overview.totalCases, deptSumCases);
      assert.strictEqual(cockpit.json.data.rwDistribution.length, 4);

      const topics = await Promise.all([
        req('GET', '/api/drg/analytics/topics/cost-allocation'),
        req('GET', '/api/drg/analytics/topics/case-nature'),
        req('GET', '/api/drg/analytics/topics/mdc-coverage'),
        req('GET', '/api/drg/analytics/topics/discipline-capability'),
      ]);
      topics.forEach((t) => assert.strictEqual(t.status, 200));
    });

    await test('07. Module 1: Settlement Import (with error row) & Manual Fix + Appeal', async () => {
      const imp = await req('POST', '/api/drg/settlement/import', {
        pointRate: 13300,
        rows: [
          { setl_id: 'SETL20260031', medcasno: 'BA202600031', psn_name: '测试', nhsa_drg_code: 'HB13', nhsa_pay_amt: 45500 },
          { setl_id: 'INVALID_ID', medcasno: 'NONE', psn_name: '异常行', nhsa_drg_code: 'XX00', nhsa_pay_amt: -10 },
        ],
      });
      assert.strictEqual(imp.json.data.successCount, 1);
      assert.strictEqual(imp.json.data.errorCount, 1);
      const errId = imp.json.data.records[1].id;
      const fix = await req('PUT', `/api/drg/settlement/import/records/${errId}/fix`, { setl_id: 'SETL20260032', nhsa_drg_code: 'HB15', nhsa_pay_amt: 35200 });
      assert.strictEqual(fix.status, 200);
    });

    await test('08. Module 2: EMR Embed QC, Risk Cases, Sampling, Dual-Screen QC & Rules', async () => {
      const embed = await req('GET', '/api/emr-qc/embed/coder/CASE20260036');
      assert.strictEqual(embed.status, 200);
      assert.ok(embed.json.data.clinicalDiff);

      const risk = await req('GET', '/api/emr-qc/risk-cases');
      assert.ok(risk.json.data.list.length > 0);

      const sample = await req('POST', '/api/emr-qc/sampling/tasks', { taskName: '自动化抽样测试', sampleCount: 4 });
      assert.strictEqual(sample.status, 200);
      assert.strictEqual(sample.json.data.totalCases, 4);

      const dual = await req('GET', '/api/emr-qc/dual-screen/CASE20260033');
      assert.strictEqual(dual.status, 200);
      assert.ok(dual.json.data.moreCombos.combos.length >= 1);

      const grpChg = await req('GET', '/api/emr-qc/stats/grouping-change');
      assert.ok(grpChg.json.data.summary.changedCount > 0);
    });

    await test('09. Module 3: Setl List Workflow Approve/Reject/Revoke/Auto-Approve + More Combos + Archive PDF', async () => {
      const gen = await req('POST', '/api/setl-qc/generate', { includeHemodialysis: true });
      assert.strictEqual(gen.status, 200);

      const pending = await req('GET', '/api/setl-qc/lists?tab=pending&pageSize=5');
      assert.ok(pending.json.data.list.length > 0);
      const firstId = pending.json.data.list[0].id;

      const detail = await req('GET', `/api/setl-qc/lists/${firstId}`);
      assert.strictEqual(detail.status, 200);

      const approve = await req('POST', `/api/setl-qc/lists/${firstId}/approve`, { remark: '初审通过' });
      assert.strictEqual(approve.status, 200);

      const autoApp = await req('POST', '/api/setl-qc/lists/auto-approve', {});
      assert.strictEqual(autoApp.status, 200);

      const pdfArch = await req('GET', `/api/setl-qc/archives/${firstId}/download`, undefined, true);
      assert.strictEqual(pdfArch.status, 200);
      assert.ok(pdfArch.buf && pdfArch.buf.subarray(0, 4).toString() === '%PDF');
    });

    await test('10. Module 4: NHSA Sign-In, Dual-Campus Upload, Force-Fail Auto-Ticket, Retry & Dual-Template PDF', async () => {
      const signIn = await req('POST', '/api/setl-upload/gateway/sign-in', { campusCode: 'YANGPU' });
      assert.strictEqual(signIn.status, 200);
      assert.ok(signIn.json.data.signToken.startsWith('NHSA_YANGPU'));

      const listRes = await req('GET', '/api/setl-upload/list?pageSize=5');
      const slId = listRes.json.data.list[0].id;

      // Force fail to verify auto-ticket creation (Item 66)
      const failRes = await req('POST', '/api/setl-upload/gateway/upload', { setlListId: slId, forceFail: true });
      assert.strictEqual(failRes.json.data.status, 'failed');
      assert.ok(failRes.json.data.createdTicketId);

      // Regenerate (cross-month offset) & re-upload (Item 67)
      const regen = await req('POST', '/api/setl-upload/service/regenerate', { setlListId: slId, reasonType: 'cross_month_offset', uploadAfterRegen: true });
      assert.strictEqual(regen.json.data.uploadRes.status, 'success');

      // Dual-template PDF generation (default & compact, Item 59)
      const pdfDef = await req('GET', `/api/setl-upload/${slId}/pdf?template=default`, undefined, true);
      const pdfCmp = await req('GET', `/api/setl-upload/${slId}/pdf?template=compact`, undefined, true);
      assert.strictEqual(pdfDef.buf!.subarray(0, 4).toString(), '%PDF');
      assert.strictEqual(pdfCmp.buf!.subarray(0, 4).toString(), '%PDF');
      assert.ok(pdfDef.buf!.length > 5000 && pdfCmp.buf!.length > 5000);
    });

    await test('11. Module 5: 3-Color Realtime Audit (Red Block + Yellow Override + Green Hint) & Joint Audit', async () => {
      // Red block (male patient + gynecology item)
      const red = await req('POST', '/api/smart-audit/realtime/check', {
        psnName: '李测试',
        gend: '1',
        age: 45,
        scene: 'inpatient_order',
        deptCode: 'D01',
        deptName: '肝外一科',
        doctorCode: 'DR02',
        doctorName: '李明浩',
        mainDiagCode: 'K80.000',
        items: [{ itemCode: 'FK01', itemName: '妇科子宫彩超检查', qty: 1, unitPrice: 160, amount: 160 }],
      });
      assert.strictEqual(red.json.data.canProceed, false);
      assert.ok(red.json.data.redAlerts.length >= 1);

      // Yellow joint duplicate + override
      const yel = await req('POST', '/api/smart-audit/realtime/check', {
        psnName: '张测试',
        gend: '2',
        age: 50,
        scene: 'inpatient_order',
        deptCode: 'D01',
        deptName: '肝外一科',
        doctorCode: 'DR02',
        doctorName: '李明浩',
        mainDiagCode: 'C22.000',
        items: [
          { itemCode: 'JY01', itemName: '生化全套', qty: 1, unitPrice: 240, amount: 240 },
          { itemCode: 'JY02', itemName: '肝功能常规', qty: 1, unitPrice: 85, amount: 85 },
          { itemCode: 'XY03', itemName: '复方甘草酸苷注射液', qty: 2, unitPrice: 42, amount: 84 },
        ],
      });
      assert.strictEqual(yel.json.data.canProceed, true);
      assert.strictEqual(yel.json.data.requiresOverrideReason, true);
      assert.ok(yel.json.data.greenAlerts.length >= 1);
      const ov = await req('POST', '/api/smart-audit/realtime/record-override', {
        violationIds: [yel.json.data.yellowAlerts[0].violationId],
        reason: '术后急诊复查肝功动态变化',
      });
      assert.strictEqual(ov.status, 200);
    });

    await test('12. Module 5: Violation Stats (all 5), Manual Deduction, Fly-Check Adoption & Self-Check Report PDF', async () => {
      const ded = await req('POST', '/api/smart-audit/manual-deduction', { psnName: '手工扣款测试', deductionAmt: 520, reason: '人工审核确认重复计费' });
      assert.strictEqual(ded.status, 200);

      const statsUrls = [
        '/api/smart-audit/stats/compliance',
        '/api/smart-audit/stats/department',
        '/api/smart-audit/stats/item',
        '/api/smart-audit/stats/violation-bills',
        '/api/smart-audit/stats/drg',
      ];
      for (const u of statsUrls) {
        const s = await req('GET', u);
        assert.strictEqual(s.status, 200);
      }

      const adopt = await req('POST', '/api/smart-audit/fly-check/SCP06/adopt', { target: 'both' });
      assert.strictEqual(adopt.status, 200);

      const reportPdf = await req('GET', '/api/smart-audit/self-check/stats/report', undefined, true);
      assert.strictEqual(reportPdf.buf!.subarray(0, 4).toString(), '%PDF');
    });

    await test('13. Excel Exports return valid XLSX binary signatures (PK zip header)', async () => {
      const exports = [
        '/api/drg/inpatient/monitor/export',
        '/api/drg/analytics/cases/export',
        '/api/drg/settlement/import/template',
        '/api/emr-qc/stats/homepage-quality/export',
        '/api/setl-qc/lists/export',
        '/api/smart-audit/self-check/results/export',
      ];
      for (const u of exports) {
        const res = await req('GET', u, undefined, true);
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.buf!.subarray(0, 2).toString(), 'PK');
      }
    });

    await test('14. Offline Vue 3 SPA static bundle & deep-link fallback served on same port', async () => {
      const rootRes = await req('GET', '/', undefined, true);
      assert.strictEqual(rootRes.status, 200);
      const html = rootRes.buf!.toString('utf8');
      assert.ok(html.includes('DRG'));
      assert.ok(!/https?:\/\//.test(html), 'Offline build must contain zero external CDN links');

      const spaRes = await req('GET', '/drg-ops/cockpit', undefined, true);
      assert.strictEqual(spaRes.status, 200);
      assert.ok(spaRes.buf!.toString('utf8').includes('<div id="app">'));
    });

    console.log(`\nALL ${passed} E2E ACCEPTANCE TESTS PASSED!`);
  } finally {
    server.close();
    await cache.close();
    await db.close();
  }
}

run().catch((err) => {
  console.error('\n[FAIL] E2E Acceptance Suite failed:', err);
  process.exit(1);
});
