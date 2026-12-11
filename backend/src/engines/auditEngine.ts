import { v4 as uuid } from 'uuid';
import { getDb, fromJson, toJson, nowStr } from '../db/adapter';
import { predictDrgGroup } from './drgGrouper';

export interface RealtimeAuditItem {
  itemCode: string;
  itemName: string;
  qty: number;
  unitPrice: number;
  amount: number;
  days?: number;
}

export interface RealtimeAuditInput {
  caseId?: string;
  medcasno?: string;
  psnName: string;
  gend: string; // '1'男 '2'女
  age: number;
  visitType: 'outpatient' | 'inpatient';
  scene: 'outpatient_rx' | 'inpatient_order' | 'nurse_exec' | 'pre_discharge';
  triggerStage?: 'single_item' | 'save_order';
  deptCode: string;
  deptName: string;
  doctorCode: string;
  doctorName: string;
  mainDiagCode: string;
  otherDiagCodes?: string[];
  operCodes?: string[];
  totalFee?: number;
  iptDays?: number;
  items: RealtimeAuditItem[];
  includeDrg?: boolean;
  persistLog?: boolean;
}

export interface TriggeredAuditAlert {
  violationId: string;
  ruleId: string;
  ruleCode: string;
  ruleName: string;
  category: string;
  alertLevel: 'red' | 'yellow' | 'green';
  sevDeg: string;
  forceBlock: boolean;
  itemCode: string;
  itemName: string;
  jointItems: string[];
  violationAmt: number;
  reason: string;
  appealGuide: string;
}

export async function runRealtimeAudit(input: RealtimeAuditInput) {
  const db = getDb();
  const rules = await db.query<any>('SELECT * FROM audit_rule WHERE enabled = 1');

  const sceneColMap: Record<RealtimeAuditInput['scene'], string> = {
    outpatient_rx: 'scene_outpatient',
    inpatient_order: 'scene_inpatient',
    nurse_exec: 'scene_nurse',
    pre_discharge: 'scene_discharge',
  };
  const sceneCol = sceneColMap[input.scene];
  const triggerStage = input.triggerStage || 'save_order';

  const alerts: TriggeredAuditAlert[] = [];
  const whitelistedRules: string[] = [];
  const itemNamesAll = input.items.map((it) => it.itemName).join(' | ');

  for (const r of rules) {
    if (Number(r[sceneCol]) !== 1) continue;
    if (triggerStage === 'single_item' && r.trigger_stage === 'save_order') continue;

    // Check dept & doctor whitelist (Item 89)
    const deptWL = fromJson<string[]>(r.dept_whitelist_json, []);
    const docWL = fromJson<string[]>(r.doctor_whitelist_json, []);
    if (deptWL.includes(input.deptCode) || docWL.includes(input.doctorCode)) {
      whitelistedRules.push(`${r.rule_code} ${r.rule_name}`);
      continue;
    }

    const keywords = fromJson<string[]>(r.target_item_keywords_json, []);
    const jointItems = fromJson<string[]>(r.joint_items_json, []);

    let matchedItem: RealtimeAuditItem | null = null;
    let reason = '';

    // Rule-specific realistic clinical evaluation
    if (r.rule_code === 'YB-RED-001') {
      matchedItem = input.items.find((it) => {
        if (input.gend === '1' && (it.itemName.includes('妇科') || it.itemName.includes('子宫'))) return true;
        if (input.gend === '2' && it.itemName.includes('前列腺')) return true;
        return false;
      }) || null;
      if (matchedItem) reason = `患者性别(${input.gend === '1' ? '男' : '女'})与开具项目「${matchedItem.itemName}」不符，触发红灯强制拦截。`;
    } else if (r.rule_code === 'YB-RED-002') {
      const isTumorDiag = input.mainDiagCode.startsWith('C') || input.mainDiagCode.startsWith('Z51');
      matchedItem = input.items.find((it) => keywords.some((k) => it.itemName.includes(k))) || null;
      if (matchedItem && !isTumorDiag) {
        reason = `当前主诊断(${input.mainDiagCode})不属于高值抗肿瘤特药「${matchedItem.itemName}」医保限定适应症范围。`;
      } else {
        matchedItem = null;
      }
    } else if (jointItems.length >= 2) {
      const matchedList = input.items.filter((it) => jointItems.some((j) => it.itemName.includes(j)));
      if (matchedList.length >= 2) {
        matchedItem = matchedList[0];
        reason = `联合判定违规：同时开具关联项目（${matchedList.map((m) => m.itemName).join(' + ')}），${r.description}`;
      } else if (r.rule_code === 'YB-YEL-006') {
        const examSum = input.items.filter((it) => keywords.some((k) => it.itemName.includes(k))).reduce((s, x) => s + Number(x.amount || 0), 0);
        const total = input.items.reduce((s, x) => s + Number(x.amount || 0), 0);
        if (total > 0 && examSum / total >= 0.7) {
          matchedItem = input.items.find((it) => keywords.some((k) => it.itemName.includes(k))) || input.items[0];
          reason = `检查类费用占比达 ${Math.round((examSum / total) * 100)}%，疑似低标入院。`;
        }
      }
    } else {
      matchedItem = input.items.find((it) => keywords.some((k) => it.itemName.includes(k))) || null;
      if (matchedItem) {
        if (r.rule_code === 'YB-YEL-004' && (matchedItem.days || 0) <= 14 && matchedItem.qty <= 5) {
          matchedItem = null; // Within normal course
        } else {
          reason = `项目「${matchedItem.itemName}」触发规则「${r.rule_name}」：${r.description || ''}`;
        }
      }
    }

    if (matchedItem) {
      const violationId = `AV_${uuid().slice(0, 8).toUpperCase()}`;
      alerts.push({
        violationId,
        ruleId: r.id,
        ruleCode: r.rule_code,
        ruleName: r.rule_name,
        category: r.category,
        alertLevel: r.alert_level,
        sevDeg: r.sev_deg,
        forceBlock: Number(r.force_block) === 1 || r.alert_level === 'red',
        itemCode: matchedItem.itemCode,
        itemName: matchedItem.itemName,
        jointItems,
        violationAmt: Number(matchedItem.amount || 0),
        reason,
        appealGuide: r.appeal_guide || '请按医保规范补充临床说明及佐证材料。',
      });
    }
  }

  let drgResult = null;
  if (input.includeDrg && input.mainDiagCode) {
    const itemsSum = input.items.reduce((s, i) => s + Number(i.amount || 0), 0);
    drgResult = await predictDrgGroup({
      mainDiagCode: input.mainDiagCode,
      otherDiagCodes: input.otherDiagCodes,
      operCodes: input.operCodes,
      totalFee: input.totalFee || itemsSum,
      iptDays: input.iptDays || 7,
    });
  }

  // Persist audit violations when triggered
  if (input.persistLog !== false && alerts.length > 0) {
    const now = nowStr();
    for (const a of alerts) {
      await db.execute(
        `INSERT INTO audit_violation (id,case_id,medcasno,psn_name,visit_type,scene,poolarea_name,dept_code,dept_name,doctor_code,doctor_name,drg_code,drg_name,rule_id,rule_code,rule_name,rule_category,alert_level,sev_deg,item_code,item_name,joint_items_json,violation_amt,deduction_amt,is_blocked,override_reason,self_pay_choice,self_pay_consent_no,compliance_action,review_status,fee_ocur_time,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,NULL,'yb',NULL,?,?,?,?)`,
        [
          a.violationId, input.caseId || null, input.medcasno || 'RT_SIM_001', input.psnName, input.visitType,
          input.scene, '上海市本级', input.deptCode, input.deptName, input.doctorCode, input.doctorName,
          drgResult?.drgCode || null, drgResult?.drgName || null, a.ruleId, a.ruleCode, a.ruleName, a.category,
          a.alertLevel, a.sevDeg, a.itemCode, a.itemName, toJson(a.jointItems), a.violationAmt,
          a.forceBlock ? 1 : 0, a.forceBlock ? 'blocked' : 'overridden', 'pending', now, now,
        ]
      );
    }
  }

  const redAlerts = alerts.filter((a) => a.alertLevel === 'red');
  const yellowAlerts = alerts.filter((a) => a.alertLevel === 'yellow');
  const greenAlerts = alerts.filter((a) => a.alertLevel === 'green');

  return {
    canProceed: !alerts.some((a) => a.forceBlock),
    requiresOverrideReason: yellowAlerts.length > 0 && !alerts.some((a) => a.forceBlock),
    summary: {
      totalAlerts: alerts.length,
      redCount: redAlerts.length,
      yellowCount: yellowAlerts.length,
      greenCount: greenAlerts.length,
      checkedItems: itemNamesAll,
      whitelistedSkipped: whitelistedRules,
    },
    redAlerts,
    yellowAlerts,
    greenAlerts,
    allAlerts: alerts,
    drgPrediction: drgResult,
  };
}
