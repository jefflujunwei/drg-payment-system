import { getDb, fromJson } from '../db/adapter';

export interface QcEvaluatedIssue {
  ruleId: string;
  ruleCode: string;
  ruleName: string;
  domain: 'emr' | 'setl';
  category: string;
  severity: 'major' | 'general' | 'hint';
  fieldName: string;
  message: string;
  suggestion: string;
}

export interface OverrideDocInput {
  emrDiags?: Array<{ diag_code: string; diag_name: string; is_main: number }>;
  emrOpers?: Array<{ oper_code: string; oper_name: string; is_main: number }>;
  setlDiags?: Array<{ diag_code: string; diag_name: string; is_main: number }>;
  setlOpers?: Array<{ oper_code: string; oper_name: string; is_main: number }>;
}

export async function runQcForCase(
  caseId: string,
  domain: 'emr' | 'setl' | 'both' = 'both',
  override?: OverrideDocInput
) {
  const db = getDb();
  const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [caseId]);
  if (!c) throw new Error(`Case ${caseId} not found`);

  const emrDiags = override?.emrDiags ?? await db.query<any>('SELECT * FROM case_diag WHERE case_id = ? AND source_doc = ? ORDER BY sort_no ASC', [caseId, 'emr']);
  const emrOpers = override?.emrOpers ?? await db.query<any>('SELECT * FROM case_oper WHERE case_id = ? AND source_doc = ? ORDER BY sort_no ASC', [caseId, 'emr']);
  const setlDiags = override?.setlDiags ?? await db.query<any>('SELECT * FROM case_diag WHERE case_id = ? AND source_doc = ? ORDER BY sort_no ASC', [caseId, 'setl']);
  const setlOpers = override?.setlOpers ?? await db.query<any>('SELECT * FROM case_oper WHERE case_id = ? AND source_doc = ? ORDER BY sort_no ASC', [caseId, 'setl']);
  const fees = await db.query<any>('SELECT * FROM case_fee_item WHERE case_id = ?', [caseId]);

  const rules = await db.query<any>(
    domain === 'both'
      ? 'SELECT * FROM qc_rule WHERE enabled = 1 ORDER BY sort_order ASC'
      : 'SELECT * FROM qc_rule WHERE enabled = 1 AND domain = ? ORDER BY sort_order ASC',
    domain === 'both' ? [] : [domain]
  );

  const sortCfgRow = await db.queryOne<any>('SELECT config_value_json FROM sys_kv_config WHERE config_key = ?', ['emr_rule_sort']);
  const sortCfgRaw = fromJson<any>(sortCfgRow?.config_value_json, []);
  const sortCfg: Array<{ category: string; order: number }> = Array.isArray(sortCfgRaw)
    ? sortCfgRaw
    : Array.isArray(sortCfgRaw?.order)
      ? sortCfgRaw.order.map((cat: string, idx: number) => ({ category: cat, order: idx + 1 }))
      : [];
  const sortOrderMap = new Map(sortCfg.map((s) => [s.category, s.order]));

  const gradingCfgRow = await db.queryOne<any>('SELECT config_value_json FROM sys_kv_config WHERE config_key = ?', ['emr_issue_grading']);
  const gradingCfg = fromJson<{ levels?: Array<{ code: 'major' | 'general' | 'hint'; ruleCategories: string[] }> }>(gradingCfgRow?.config_value_json, {});

  const emrMainDiag = emrDiags.find((d) => Number(d.is_main) === 1) || emrDiags[0];
  const setlMainDiag = setlDiags.find((d) => Number(d.is_main) === 1) || setlDiags[0];
  const emrMainOper = emrOpers.find((o) => Number(o.is_main) === 1) || emrOpers[0];
  const setlMainOper = setlOpers.find((o) => Number(o.is_main) === 1) || setlOpers[0];
  const hasSurgeryFee = fees.some((f) => f.med_chrgitm_type === '06' || String(f.hilist_name).includes('手术'));

  const results: QcEvaluatedIssue[] = [];

  for (const r of rules) {
    let triggered = false;
    let message = r.description || r.rule_name;
    let fieldName = 'general';
    let suggestion = '请核对原始病程及医嘱记录后修正。';

    switch (r.expression_type) {
      case 'main_diag_required':
        if (!emrMainDiag || !emrMainDiag.diag_code) {
          triggered = true;
          fieldName = 'main_diag_code';
          message = '病案首页缺少主要诊断编码。';
        }
        break;
      case 'surgery_fee_without_oper':
        if (hasSurgeryFee && emrOpers.length === 0) {
          triggered = true;
          fieldName = 'main_oper_code';
          message = '存在手术/麻醉费用但病案首页未填写主要手术操作编码。';
          suggestion = '建议根据手术记录单补充主手术ICD-9-CM-3编码。';
        }
        break;
      case 'clinical_diag_mismatch':
        if (c.clinical_diag_code && emrMainDiag && c.clinical_diag_code !== emrMainDiag.diag_code) {
          triggered = true;
          fieldName = 'main_diag_code';
          message = `临床主诊断 ${c.clinical_diag_code}（${c.clinical_diag_name}）与病案编码主诊断 ${emrMainDiag.diag_code}（${emrMainDiag.diag_name}）不一致。`;
        }
        break;
      case 'tumor_chemo_main_diag':
        if (emrMainDiag?.diag_code?.startsWith('C') && emrOpers.length === 0 && Number(c.drug_fee) > Number(c.total_fee) * 0.45) {
          triggered = true;
          fieldName = 'main_diag_code';
          message = '疑似单纯化疗病例以恶性肿瘤编码为主诊，请核实是否应以Z51.100为主诊。';
        }
        break;
      case 'ipt_days_abnormal':
        if (Number(c.act_ipt_days) > 30 || (emrOpers.length > 0 && Number(c.act_ipt_days) < 2)) {
          triggered = true;
          fieldName = 'act_ipt_days';
          message = `住院天数 ${c.act_ipt_days} 天偏离同类病例常规区间。`;
        }
        break;
      case 'readm_31_check':
        if (Number(c.readm_31days_flag) === 1) {
          triggered = true;
          fieldName = 'readm_31days_flag';
          message = '该患者存在出院31天内再住院标志，请确认再入院目的。';
        }
        break;
      case 'low_risk_death':
        if (Number(c.low_risk_death_flag) === 1) {
          triggered = true;
          fieldName = 'dscg_way';
          message = '离院方式为死亡且落入中低风险死亡组，请重点复核主要诊断。';
        }
        break;
      case 'emr_setl_diag_diff':
        if (emrMainDiag && setlMainDiag && emrMainDiag.diag_code !== setlMainDiag.diag_code) {
          triggered = true;
          fieldName = 'main_diag_code';
          message = `结算清单主诊（${setlMainDiag.diag_code}）与病案首页主诊（${emrMainDiag.diag_code}）不一致。`;
          suggestion = '请在同屏质控界面核对并同步两份文书主诊断。';
        }
        break;
      case 'setl_missing_surgery':
        if (hasSurgeryFee && setlOpers.length === 0) {
          triggered = true;
          fieldName = 'operlist';
          message = '存在手术麻醉费用但结算清单未填报手术操作，疑似漏报手术。';
          suggestion = '可参考“更多组合”推荐的手术操作进行核实补填。';
        }
        break;
      case 'over_coding_check':
        if (setlDiags.length >= 2 && setlDiags.some((d) => d.diag_code === 'K80.000') && setlDiags.some((d) => d.diag_code === 'K80.200')) {
          triggered = true;
          fieldName = 'diaglist';
          message = '存在互斥诊断编码并存，涉嫌过度编码。';
        }
        break;
      case 'high_outlier_fee':
        if (Number(c.fee_ratio) > 2.5) {
          triggered = true;
          fieldName = 'total_fee';
          message = `病例费用偏差倍数 ${c.fee_ratio} > 2.5，属于高倍率异常病例。`;
        }
        break;
      case 'low_outlier_fee':
        if (Number(c.fee_ratio) < 0.4) {
          triggered = true;
          fieldName = 'total_fee';
          message = `病例费用偏差倍数 ${c.fee_ratio} < 0.4，属于低倍率异常病例。`;
        }
        break;
      case 'fee_struct_hint':
        if (Number(c.total_fee) > 0 && Number(c.drug_fee) / Number(c.total_fee) > 0.36) {
          triggered = true;
          fieldName = 'drug_fee';
          message = `药占比达 ${Math.round((Number(c.drug_fee) / Number(c.total_fee)) * 100)}%，高于院内标杆值。`;
        }
        break;
      default:
        break;
    }

    if (triggered) {
      // Apply custom grading mapping if configured
      let severity = r.severity as 'major' | 'general' | 'hint';
      if (gradingCfg?.levels) {
        const matchedLevel = gradingCfg.levels.find((l) => l.ruleCategories?.includes(r.category));
        if (matchedLevel) severity = matchedLevel.code;
      }
      results.push({
        ruleId: r.id,
        ruleCode: r.rule_code,
        ruleName: r.rule_name,
        domain: r.domain,
        category: r.category,
        severity,
        fieldName,
        message,
        suggestion,
      });
    }
  }

  // Sort by configured category order
  results.sort((a, b) => {
    const oa = sortOrderMap.get(a.category) ?? 99;
    const ob = sortOrderMap.get(b.category) ?? 99;
    return oa - ob;
  });

  const dualScreenDiff = {
    mainDiagConsistent: (emrMainDiag?.diag_code || '') === (setlMainDiag?.diag_code || ''),
    mainOperConsistent: (emrMainOper?.oper_code || '') === (setlMainOper?.oper_code || ''),
    emrMainDiag: emrMainDiag || null,
    setlMainDiag: setlMainDiag || null,
    emrMainOper: emrMainOper || null,
    setlMainOper: setlMainOper || null,
    emrDiags,
    setlDiags,
    emrOpers,
    setlOpers,
  };

  return {
    caseId,
    passed: results.filter((i) => i.severity === 'major').length === 0,
    majorCount: results.filter((i) => i.severity === 'major').length,
    generalCount: results.filter((i) => i.severity === 'general').length,
    hintCount: results.filter((i) => i.severity === 'hint').length,
    issues: results,
    emrIssues: results.filter((i) => i.domain === 'emr'),
    setlIssues: results.filter((i) => i.domain === 'setl'),
    dualScreenDiff,
  };
}
