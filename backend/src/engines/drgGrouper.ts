import { getDb, fromJson } from '../db/adapter';

export interface DrgPredictInput {
  mainDiagCode: string;
  otherDiagCodes?: string[];
  operCodes?: string[];
  totalFee: number;
  iptDays?: number;
  tcmFee?: number;
  deptCategory?: string;
  applyPolicies?: boolean;
}

export interface DrgPredictResult {
  drgCode: string | null;
  drgName: string;
  mdcCode: string;
  mdcName: string;
  adrgCode: string;
  groupType: string;
  rw: number;
  stdFee: number;
  stdDays: number;
  drgPayAmt: number;
  policyBonus: number;
  matchedPolicies: Array<{ code: string; name: string; policyType: string; impactAmt: number }>;
  totalFee: number;
  surplusAmt: number;
  feeRatio: number;
  caseType: 'normal' | 'high_outlier' | 'low_outlier' | 'ungrouped';
  ccLevel: 'MCC' | 'CC' | 'NONE';
  diagDetails: Array<{ code: string; name: string; ccLevel: string; isMain: boolean }>;
  recommendedSurgeries: Array<{ code: string; name: string; surgeryLevel: string; adrgHint: string }>;
  pollingGroups: Array<{ drgCode: string; drgName: string; groupType: string; rw: number; stdDays: number; stdFee: number; estSurplus: number; isCurrent: boolean }>;
  similarGroups: Array<{ rank: number; probability: number; score: number; estFee: number; feeRatio: number; drgCode: string; drgName: string; groupType: string }>;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export async function predictDrgGroup(input: DrgPredictInput): Promise<DrgPredictResult> {
  const db = getDb();
  const mainDiag = await db.queryOne<any>('SELECT * FROM dict_icd10 WHERE code = ?', [input.mainDiagCode]);
  const allIcd10 = await db.query<any>('SELECT * FROM dict_icd10');
  const allIcd9 = await db.query<any>('SELECT * FROM dict_icd9');
  const allCatalog = await db.query<any>('SELECT * FROM drg_catalog');
  const activePolicies = await db.query<any>('SELECT * FROM local_policy_rule WHERE enabled = 1');

  const icd10Map = new Map(allIcd10.map((r) => [r.code, r]));
  const icd9Map = new Map(allIcd9.map((r) => [r.code, r]));
  const otherCodes = (input.otherDiagCodes || []).filter((c) => c && c !== input.mainDiagCode);
  const operCodes = (input.operCodes || []).filter(Boolean);

  const mainExclude = new Set<string>(fromJson<string[]>(mainDiag?.exclude_codes_json, []));
  let ccLevel: 'MCC' | 'CC' | 'NONE' = 'NONE';
  const diagDetails: DrgPredictResult['diagDetails'] = [
    {
      code: input.mainDiagCode,
      name: mainDiag?.name || input.mainDiagCode,
      ccLevel: mainDiag?.cc_level || 'NONE',
      isMain: true,
    },
  ];
  for (const oc of otherCodes) {
    const info = icd10Map.get(oc);
    const lv = info?.cc_level || 'NONE';
    diagDetails.push({ code: oc, name: info?.name || oc, ccLevel: lv, isMain: false });
    if (!mainExclude.has(oc)) {
      if (lv === 'MCC') ccLevel = 'MCC';
      else if (lv === 'CC' && ccLevel === 'NONE') ccLevel = 'CC';
    }
  }

  // Recommend surgeries by main diagnosis prefix (Contract Item 21)
  const diagPrefix = input.mainDiagCode.slice(0, 3);
  const recommendedSurgeries = allIcd9
    .filter((op) => {
      const prefixes = fromJson<string[]>(op.related_diag_prefixes_json, []);
      return prefixes.includes(diagPrefix) || (mainDiag && op.mdc_code === mainDiag.mdc_code);
    })
    .slice(0, 6)
    .map((op) => ({
      code: op.code,
      name: op.name,
      surgeryLevel: op.surgery_level,
      adrgHint: op.adrg_hint,
    }));

  // Determine ADRG: main surgery takes priority if present and matches catalog
  let targetAdrg = mainDiag?.adrg_hint || '';
  for (const opCode of operCodes) {
    const opInfo = icd9Map.get(opCode);
    if (opInfo && opInfo.is_main_surgery) {
      targetAdrg = opInfo.adrg_hint;
      break;
    }
  }

  let candidates = allCatalog.filter((c) => c.adrg_code === targetAdrg);
  if (candidates.length === 0 && mainDiag) {
    candidates = allCatalog.filter((c) => c.mdc_code === mainDiag.mdc_code);
  }

  let chosen: any = null;
  if (candidates.length > 0) {
    const desiredCcType = ccLevel === 'MCC' ? '1' : ccLevel === 'CC' ? '3' : '5';
    chosen =
      candidates.find((c) => c.cc_type === desiredCcType) ||
      candidates.find((c) => c.cc_type === '9') ||
      (ccLevel === 'MCC' ? candidates.sort((a, b) => Number(b.rw) - Number(a.rw))[0] : candidates.sort((a, b) => Number(a.rw) - Number(b.rw))[0]);
  }

  const totalFee = round2(Number(input.totalFee || 0));
  if (!chosen) {
    return {
      drgCode: null,
      drgName: '未入组（QY/歧义或编码缺失）',
      mdcCode: mainDiag?.mdc_code || 'UNKNOWN',
      mdcName: '未匹配MDC',
      adrgCode: targetAdrg || 'NONE',
      groupType: 'medical',
      rw: 0,
      stdFee: 0,
      stdDays: 0,
      drgPayAmt: round2(totalFee * 0.85),
      policyBonus: 0,
      matchedPolicies: [],
      totalFee,
      surplusAmt: round2(totalFee * 0.85 - totalFee),
      feeRatio: 1,
      caseType: 'ungrouped',
      ccLevel,
      diagDetails,
      recommendedSurgeries,
      pollingGroups: [],
      similarGroups: [],
    };
  }

  let stdFee = Number(chosen.std_fee);
  let policyBonus = 0;
  const matchedPolicies: DrgPredictResult['matchedPolicies'] = [];
  const allInputCodes = new Set([input.mainDiagCode, ...otherCodes, ...operCodes, chosen.drg_code]);

  if (input.applyPolicies !== false) {
    for (const p of activePolicies) {
      const mCodes = fromJson<string[]>(p.match_codes_json, []);
      if (mCodes.some((mc) => allInputCodes.has(mc))) {
        if (p.policy_type === 'base_group_same_price' && Number(chosen.is_base_group) === 1) {
          const basePrice = Number(chosen.base_price) || Number(p.fixed_price);
          stdFee = basePrice;
          matchedPolicies.push({ code: p.code, name: p.name, policyType: p.policy_type, impactAmt: 0 });
        } else if (p.policy_type === 'new_tech' || p.policy_type === 'special_drug_consumable') {
          const bonus = round2(Number(p.extra_amount) * Number(p.reimburse_ratio || 1));
          policyBonus = round2(policyBonus + bonus);
          matchedPolicies.push({ code: p.code, name: p.name, policyType: p.policy_type, impactAmt: bonus });
        }
      }
    }
  }

  const feeRatio = stdFee > 0 ? round2(totalFee / stdFee) : 1;
  const lowMult = Number(chosen.low_multiplier || 0.4);
  const highMult = Number(chosen.high_multiplier || 2.5);
  const caseType: DrgPredictResult['caseType'] =
    feeRatio > highMult ? 'high_outlier' : feeRatio < lowMult ? 'low_outlier' : 'normal';

  const basePay =
    caseType === 'high_outlier'
      ? round2(stdFee * 1.65)
      : caseType === 'low_outlier'
      ? round2(totalFee * 0.92)
      : stdFee;
  const drgPayAmt = round2(basePay + policyBonus);
  const surplusAmt = round2(drgPayAmt - totalFee);

  // Polling groups (same MDC alternatives, Wanda P13)
  const mdcGroups = allCatalog
    .filter((c) => c.mdc_code === chosen.mdc_code)
    .sort((a, b) => Number(b.rw) - Number(a.rw))
    .slice(0, 6);
  const pollingGroups = mdcGroups.map((g) => ({
    drgCode: g.drg_code,
    drgName: g.drg_name,
    groupType: g.group_type === 'surgical' ? '外科组' : g.group_type === 'procedure' ? '操作组' : '内科组',
    rw: Number(g.rw),
    stdDays: Number(g.std_days),
    stdFee: Number(g.std_fee),
    estSurplus: round2(Number(g.std_fee) - totalFee),
    isCurrent: g.drg_code === chosen.drg_code,
  }));

  // Similar groups (Wanda P14)
  const similarGroups = mdcGroups.slice(0, 5).map((g, idx) => ({
    rank: idx + 1,
    probability: round2(Math.max(8, 42 - idx * 8.5)),
    score: Math.round(Number(g.rw) * 520),
    estFee: Number(g.std_fee),
    feeRatio: Number(g.std_fee) > 0 ? round2(totalFee / Number(g.std_fee)) : 1,
    drgCode: g.drg_code,
    drgName: g.drg_name,
    groupType: g.drg_code === chosen.drg_code ? '核心推荐' : '相近入组',
  }));

  return {
    drgCode: chosen.drg_code,
    drgName: chosen.drg_name,
    mdcCode: chosen.mdc_code,
    mdcName: chosen.mdc_name,
    adrgCode: chosen.adrg_code,
    groupType: chosen.group_type,
    rw: Number(chosen.rw),
    stdFee,
    stdDays: Number(chosen.std_days),
    drgPayAmt,
    policyBonus,
    matchedPolicies,
    totalFee,
    surplusAmt,
    feeRatio,
    caseType,
    ccLevel,
    diagDetails,
    recommendedSurgeries,
    pollingGroups,
    similarGroups,
  };
}

export async function compareSettlementMethods(input: DrgPredictInput) {
  const drgRes = await predictDrgGroup(input);
  const days = Math.max(1, Number(input.iptDays || 7));
  const totalFee = round2(Number(input.totalFee || 0));

  const perDiemRate =
    input.deptCategory === 'icu' ? 3200 : input.deptCategory === 'surgical' ? 1950 : 1380;
  const bedDayPay = round2(days * perDiemRate);

  const hasTcm = (input.tcmFee || 0) > 200 || input.mainDiagCode.startsWith('BNG');
  const tcmBasePay = hasTcm ? round2(Math.max(drgRes.stdFee * 1.06, 14800)) : round2(drgRes.stdFee * 0.88 + 1800);

  const methods = [
    {
      methodCode: '40',
      methodName: 'DRG病组结算',
      payAmount: drgRes.drgPayAmt,
      totalFee,
      estSurplus: round2(drgRes.drgPayAmt - totalFee),
      basis: `${drgRes.drgCode || '未入组'}（RW=${drgRes.rw}，标杆¥${drgRes.stdFee}，政策追加¥${drgRes.policyBonus}）`,
      breakdown: {
        basePayment: drgRes.stdFee,
        policyAddition: drgRes.policyBonus,
        drugAllowance: round2(totalFee * 0.28),
        consumableAllowance: round2(totalFee * 0.22),
        serviceAllowance: round2(totalFee * 0.25),
      },
      isBest: false,
    },
    {
      methodCode: '3',
      methodName: '按床日结算',
      payAmount: bedDayPay,
      totalFee,
      estSurplus: round2(bedDayPay - totalFee),
      basis: `住院 ${days} 天 × 床日支付标准 ¥${perDiemRate}/日`,
      breakdown: {
        basePayment: bedDayPay,
        policyAddition: 0,
        drugAllowance: round2(bedDayPay * 0.30),
        consumableAllowance: round2(bedDayPay * 0.15),
        serviceAllowance: round2(bedDayPay * 0.35),
      },
      isBest: false,
    },
    {
      methodCode: '60',
      methodName: '中医优势病种结算',
      payAmount: tcmBasePay,
      totalFee,
      estSurplus: round2(tcmBasePay - totalFee),
      basis: hasTcm ? '符合上海市中医优势病种按疗效价值付费目录（加成6%）' : '按中西医结合常规病种测算',
      breakdown: {
        basePayment: round2(tcmBasePay * 0.88),
        policyAddition: round2(tcmBasePay * 0.12),
        drugAllowance: round2(tcmBasePay * 0.35),
        consumableAllowance: round2(tcmBasePay * 0.10),
        serviceAllowance: round2(tcmBasePay * 0.40),
      },
      isBest: false,
    },
  ];

  methods.sort((a, b) => b.payAmount - a.payAmount);
  methods[0].isBest = true;

  return {
    bestMethod: methods[0],
    methods,
    drgDetail: drgRes,
  };
}

export async function buildMoreCombosForCase(caseId: string) {
  const db = getDb();
  const c = await db.queryOne<any>('SELECT * FROM case_record WHERE id = ?', [caseId]);
  if (!c) return null;
  const diags = await db.query<any>('SELECT * FROM case_diag WHERE case_id = ? AND source_doc = ? ORDER BY sort_no ASC', [caseId, 'setl']);
  const opers = await db.query<any>('SELECT * FROM case_oper WHERE case_id = ? AND source_doc = ? ORDER BY sort_no ASC', [caseId, 'setl']);
  const fees = await db.query<any>('SELECT * FROM case_fee_item WHERE case_id = ?', [caseId]);

  const mainDiag = diags.find((d) => d.is_main)?.diag_code || c.main_diag_code;
  const otherDiags = diags.filter((d) => !d.is_main).map((d) => d.diag_code);
  const operCodes = opers.map((o) => o.oper_code);

  const currentRes = await predictDrgGroup({
    mainDiagCode: mainDiag,
    otherDiagCodes: otherDiags,
    operCodes,
    totalFee: Number(c.total_fee),
    iptDays: Number(c.act_ipt_days),
  });

  // Detect suspected missing surgery from fee items (Contract Item 57)
  const hasSurgeryFee = fees.some((f) => f.med_chrgitm_type === '06' || String(f.hilist_name).includes('手术') || String(f.hilist_name).includes('麻醉'));
  const missingSurgeryAlert = hasSurgeryFee && operCodes.length === 0;
  const suggestedOper = currentRes.recommendedSurgeries[0];

  const combos: Array<{
    comboId: string;
    strategy: string;
    mainDiagCode: string;
    otherDiagCodes: string[];
    operCodes: string[];
    drgCode: string | null;
    drgName: string;
    rw: number;
    stdFee: number;
    estSurplus: number;
    surplusDelta: number;
    complianceNote: string;
  }> = [];

  // Combo 1: Current
  combos.push({
    comboId: 'COMBO_CURRENT',
    strategy: '当前申报组合',
    mainDiagCode: mainDiag,
    otherDiagCodes: otherDiags,
    operCodes,
    drgCode: currentRes.drgCode,
    drgName: currentRes.drgName,
    rw: currentRes.rw,
    stdFee: currentRes.stdFee,
    estSurplus: currentRes.surplusAmt,
    surplusDelta: 0,
    complianceNote: '当前医保结算清单实际填报组合',
  });

  // Combo 2: If missing surgery or add recommended surgery
  if (suggestedOper && !operCodes.includes(suggestedOper.code)) {
    const sim = await predictDrgGroup({
      mainDiagCode: mainDiag,
      otherDiagCodes: otherDiags,
      operCodes: [suggestedOper.code, ...operCodes],
      totalFee: Number(c.total_fee),
      iptDays: Number(c.act_ipt_days),
    });
    combos.push({
      comboId: 'COMBO_ADD_SURGERY',
      strategy: missingSurgeryAlert ? '疑似漏填手术补录优选' : '补充对应核心手术操作参考',
      mainDiagCode: mainDiag,
      otherDiagCodes: otherDiags,
      operCodes: [suggestedOper.code, ...operCodes],
      drgCode: sim.drgCode,
      drgName: sim.drgName,
      rw: sim.rw,
      stdFee: sim.stdFee,
      estSurplus: sim.surplusAmt,
      surplusDelta: round2(sim.surplusAmt - currentRes.surplusAmt),
      complianceNote: '需核查手术记录单及麻醉单确认已实际实施该操作',
    });
  }

  // Combo 3: Swap secondary diagnosis as primary
  if (otherDiags.length > 0) {
    const swappedMain = otherDiags[0];
    const swappedOther = [mainDiag, ...otherDiags.slice(1)];
    const sim = await predictDrgGroup({
      mainDiagCode: swappedMain,
      otherDiagCodes: swappedOther,
      operCodes,
      totalFee: Number(c.total_fee),
      iptDays: Number(c.act_ipt_days),
    });
    combos.push({
      comboId: 'COMBO_SWAP_DIAG',
      strategy: '主次诊断顺序调整优选',
      mainDiagCode: swappedMain,
      otherDiagCodes: swappedOther,
      operCodes,
      drgCode: sim.drgCode,
      drgName: sim.drgName,
      rw: sim.rw,
      stdFee: sim.stdFee,
      estSurplus: sim.surplusAmt,
      surplusDelta: round2(sim.surplusAmt - currentRes.surplusAmt),
      complianceNote: '需遵循主要诊断选择原则（本次住院消耗医疗资源最多者）',
    });
  }

  // Combo 4: Add documented CC/MCC reference if NONE
  if (currentRes.ccLevel === 'NONE') {
    const sim = await predictDrgGroup({
      mainDiagCode: mainDiag,
      otherDiagCodes: [...otherDiags, 'E87.600'],
      operCodes,
      totalFee: Number(c.total_fee),
      iptDays: Number(c.act_ipt_days),
    });
    combos.push({
      comboId: 'COMBO_CHECK_CC',
      strategy: '核查病程补全合并症（CC）参考',
      mainDiagCode: mainDiag,
      otherDiagCodes: [...otherDiags, 'E87.600'],
      operCodes,
      drgCode: sim.drgCode,
      drgName: sim.drgName,
      rw: sim.rw,
      stdFee: sim.stdFee,
      estSurplus: sim.surplusAmt,
      surplusDelta: round2(sim.surplusAmt - currentRes.surplusAmt),
      complianceNote: '请核查检验报告是否存在已治疗的低钾血症/贫血等漏填CC诊断',
    });
  }

  return {
    caseId,
    missingSurgeryAlert,
    missingSurgeryHint: missingSurgeryAlert
      ? `检测到费用明细含手术/麻醉项目但清单无手术编码，推荐核查补录 ${suggestedOper?.code || ''} ${suggestedOper?.name || ''}`
      : null,
    combos,
  };
}
