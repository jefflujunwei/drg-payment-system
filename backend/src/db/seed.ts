import bcrypt from 'bcryptjs';
import { DbAdapter, toJson, nowStr } from './adapter';
import { ensureSchema } from './schema';
import {
  SEED_CAMPUSES,
  SEED_DEPTS,
  SEED_MED_GROUPS,
  SEED_DOCTORS,
  SEED_ICD10,
  SEED_ICD9,
  SEED_DRG_CATALOG,
  SEED_LOCAL_POLICIES,
  SEED_DICTS,
} from './seedCatalogs';
import {
  SEED_ROLES,
  SEED_MENUS,
  SEED_QC_RULES,
  SEED_ANNOTATION_PRESETS,
  SEED_AUDIT_RULES,
  SEED_SELF_CHECK_POLICIES,
} from './seedRulesAndMenus';

// Deterministic PRNG for reproducible, auditable seed data
function createRng(seed = 20261211) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const SURNAMES = ['王', '李', '张', '刘', '陈', '杨', '黄', '赵', '周', '吴', '徐', '孙', '马', '朱', '胡', '郭', '何', '林', '罗', '高', '郑', '梁', '谢', '宋', '唐', '许', '韩', '冯', '邓', '曹'];
const GIVEN_NAMES = ['建国', '秀英', '伟', '芳', '敏', '静', '强', '磊', '洋', '艳', '勇', '军', '杰', '娟', '涛', '明', '超', '秀兰', '霞', '平', '刚', '桂英', '文华', '志强', '玉梅', '海燕', '德华', '国庆', '慧敏', '晓峰'];

const DEPT_TEMPLATES: Record<string, { mainDiags: string[]; mainOpers: (string | null)[]; drgs: string[]; poolFee: [number, number] }> = {
  D01: { mainDiags: ['C22.000', 'C22.100', 'D18.005'], mainOpers: ['50.2200', '50.3x00', '50.2201'], drgs: ['HB11', 'HB13', 'HB15'], poolFee: [28000, 72000] },
  D02: { mainDiags: ['C22.000', 'C25.000', 'D18.005'], mainOpers: ['50.2201', '52.7x00', '50.2200'], drgs: ['HB11', 'HB13', 'HB15'], poolFee: [26000, 68000] },
  D03: { mainDiags: ['K80.000', 'K80.300', 'C24.000'], mainOpers: ['51.2300', '51.8700', '51.4100'], drgs: ['HC29', 'HC13', 'HC15'], poolFee: [9500, 32000] },
  D04: { mainDiags: ['C22.000', 'D18.005'], mainOpers: ['99.2503', '50.2901'], drgs: ['HB23', 'HB25'], poolFee: [14000, 30000] },
  D05: { mainDiags: ['K74.600', 'K25.000', 'K29.500', 'BNG080'], mainOpers: [null, '44.4300', null], drgs: ['HJ11', 'HJ13', 'HJ15', 'GJ11', 'GS19'], poolFee: [5500, 29000] },
  D06: { mainDiags: ['Z51.100', 'Z51.801', 'C16.900'], mainOpers: ['99.2500', null], drgs: ['RW16', 'RW23'], poolFee: [7500, 22000] },
  D07: { mainDiags: ['M17.100', 'M51.202', 'S72.000'], mainOpers: ['81.5400', '80.5101', '81.5100'], drgs: ['IB13', 'IB15', 'IB25'], poolFee: [18000, 52000] },
  D08: { mainDiags: ['N18.500', 'Z49.100'], mainOpers: ['39.9500'], drgs: ['LL19'], poolFee: [6800, 16500] },
  D09: { mainDiags: ['I20.000', 'I21.400', 'I48.900', 'I50.900'], mainOpers: ['36.0601', '37.3401', '88.5500', null], drgs: ['FM11', 'FM15', 'FU13', 'FR11'], poolFee: [15000, 48000] },
  D10: { mainDiags: ['A41.900', 'J96.000', 'K72.900'], mainOpers: ['96.7200', null], drgs: ['TT11', 'EJ11', 'HJ11'], poolFee: [32000, 95000] },
};

const FEE_CATALOG = {
  drug: [
    { code: 'XY001', name: '替雷利珠单抗注射液(PD-1)', pric: 1450, list_type: '101', chrgitm: '09', lv: '2' },
    { code: 'XY002', name: '注射用头孢哌酮钠舒巴坦钠', pric: 68, list_type: '101', chrgitm: '09', lv: '1' },
    { code: 'XY003', name: '复方甘草酸苷注射液', pric: 42, list_type: '101', chrgitm: '09', lv: '2' },
    { code: 'XY004', name: '人血白蛋白注射液(10g)', pric: 430, list_type: '101', chrgitm: '09', lv: '2' },
    { code: 'XY005', name: '恩替卡韦分散片', pric: 18.5, list_type: '101', chrgitm: '09', lv: '1' },
    { code: 'XY006', name: '注射用谷胱甘肽', pric: 35, list_type: '101', chrgitm: '09', lv: '2' },
  ],
  consumable: [
    { code: 'HC001', name: '一次性腔镜直线切割吻合器', pric: 3200, list_type: '301', chrgitm: '08', lv: '2' },
    { code: 'HC002', name: '载药栓塞微球(DEB)', pric: 4800, list_type: '301', chrgitm: '08', lv: '2' },
    { code: 'HC003', name: '药物洗脱冠脉支架系统', pric: 780, list_type: '301', chrgitm: '08', lv: '1' },
    { code: 'HC004', name: '人工膝关节假体组件', pric: 6200, list_type: '301', chrgitm: '08', lv: '2' },
    { code: 'HC005', name: '中空纤维血液透析器', pric: 185, list_type: '301', chrgitm: '08', lv: '1' },
    { code: 'HC006', name: '胆道塑料内支架', pric: 1250, list_type: '301', chrgitm: '08', lv: '1' },
  ],
  exam_lab: [
    { code: 'JC001', name: '上腹部增强CT扫描', pric: 720, list_type: '201', chrgitm: '03', lv: '1' },
    { code: 'JC002', name: '肝胆胰核磁共振MRI平扫+增强', pric: 1180, list_type: '201', chrgitm: '03', lv: '2' },
    { code: 'JY001', name: '生化全套(肝肾功+电解质)', pric: 240, list_type: '201', chrgitm: '04', lv: '1' },
    { code: 'JY002', name: '肝功能常规检验', pric: 85, list_type: '201', chrgitm: '04', lv: '1' },
    { code: 'JY003', name: '甲胎蛋白AFP及肿瘤标志物联合检测', pric: 320, list_type: '201', chrgitm: '04', lv: '1' },
    { code: 'JC003', name: '彩色多普勒超声检查(肝胆脾)', pric: 140, list_type: '201', chrgitm: '03', lv: '1' },
  ],
  medical: [
    { code: 'YL001', name: '肝切除术手术费', pric: 5800, list_type: '201', chrgitm: '06', lv: '1' },
    { code: 'YL002', name: '全身麻醉及气管插管费', pric: 1850, list_type: '201', chrgitm: '06', lv: '1' },
    { code: 'YL003', name: '血液透析治疗费', pric: 420, list_type: '201', chrgitm: '05', lv: '1' },
    { code: 'YL004', name: '住院诊察费及多学科会诊费', pric: 120, list_type: '201', chrgitm: '02', lv: '1' },
    { code: 'YL005', name: '特级/重症监护床位费', pric: 360, list_type: '201', chrgitm: '01', lv: '1' },
  ],
  nursing: [
    { code: 'HL001', name: '一级护理费', pric: 45, list_type: '201', chrgitm: '07', lv: '1' },
    { code: 'HL002', name: '二级护理费', pric: 28, list_type: '201', chrgitm: '07', lv: '1' },
    { code: 'HL003', name: '术后引流管护理与大换药', pric: 65, list_type: '201', chrgitm: '07', lv: '1' },
  ],
  tcm: [
    { code: 'ZY001', name: '中药饮片(疏肝理气汤剂)', pric: 160, list_type: '102', chrgitm: '10', lv: '1' },
    { code: 'ZY002', name: '中医定向透药与针灸理疗', pric: 120, list_type: '201', chrgitm: '05', lv: '1' },
  ],
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function pad(n: number, len = 2): string {
  return String(n).padStart(len, '0');
}

export async function seedDatabase(db: DbAdapter, force = false): Promise<void> {
  await ensureSchema(db);
  const existing = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM sys_user');
  if (!force && existing && Number(existing.cnt) > 0) {
    console.log('[Seed] Database already seeded, skipping.');
    return;
  }

  const rng = createRng(20261211);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];
  const now = nowStr();

  await db.transaction(async () => {
    if (force) {
      const tables = [
        'self_check_result', 'self_check_plan', 'self_check_policy', 'violation_appeal', 'violation_bill',
        'audit_violation', 'audit_rule_log', 'audit_rule', 'nhsa_upload_ticket', 'nhsa_upload_log',
        'nhsa_upload_config', 'setl_auto_approve_rule', 'setl_workflow_node', 'setl_list_snapshot', 'setl_list',
        'sys_kv_config', 'qc_manual_workload', 'qc_sample_item', 'qc_sample_task', 'qc_annotation_preset',
        'qc_annotation', 'qc_issue', 'qc_rule', 'settlement_appeal', 'settlement_import_record',
        'settlement_import_batch', 'drg_indicator_template', 'case_fee_item', 'case_oper', 'case_diag',
        'case_record', 'drg_target_config', 'local_policy_rule', 'drg_catalog', 'dict_icd9', 'dict_icd10',
        'dict_item', 'sys_audit_log', 'sys_user', 'sys_role_menu', 'sys_menu', 'sys_role',
        'sys_doctor', 'sys_med_group', 'sys_dept', 'sys_campus',
      ];
      for (const t of tables) {
        await db.execute(`DELETE FROM ${t}`);
      }
    }

    // 1. Campuses, Depts, Med Groups, Doctors
    for (const c of SEED_CAMPUSES) {
      await db.execute(
        `INSERT INTO sys_campus (id,code,name,address,fixmedins_code,fixmedins_name,med_region_code,med_region_name,status,created_at) VALUES (?,?,?,?,?,?,?,?,1,?)`,
        [c.id, c.code, c.name, c.address, c.fixmedins_code, c.fixmedins_name, c.med_region_code, c.med_region_name, now]
      );
    }
    for (const d of SEED_DEPTS) {
      await db.execute(
        `INSERT INTO sys_dept (id,code,name,campus_code,dept_category,mgmt_dept_code,mgmt_dept_name,yb_dept_code,yb_dept_name,bed_count,status) VALUES (?,?,?,?,?,?,?,?,?,?,1)`,
        [d.id, d.code, d.name, d.campus_code, d.dept_category, d.mgmt_dept_code, d.mgmt_dept_name, d.yb_dept_code, d.yb_dept_name, d.bed_count]
      );
    }
    for (const g of SEED_MED_GROUPS) {
      await db.execute(
        `INSERT INTO sys_med_group (id,code,name,dept_code,leader_code,leader_name,status) VALUES (?,?,?,?,?,?,1)`,
        [g.id, g.code, g.name, g.dept_code, g.leader_code, g.leader_name]
      );
    }
    for (const doc of SEED_DOCTORS) {
      await db.execute(
        `INSERT INTO sys_doctor (id,code,name,dept_code,med_group_code,title,doc_type,yb_code,status) VALUES (?,?,?,?,?,?,?,?,1)`,
        [doc.id, doc.code, doc.name, doc.dept_code, doc.med_group_code, doc.title, doc.doc_type, doc.yb_code]
      );
    }

    // 2. RBAC Roles, Menus, Role-Menus, Users
    for (const r of SEED_ROLES) {
      await db.execute(
        `INSERT INTO sys_role (id,code,name,description,data_scope,status,created_at) VALUES (?,?,?,?,?,1,?)`,
        [r.id, r.code, r.name, r.description, r.data_scope, now]
      );
    }
    for (const m of SEED_MENUS) {
      await db.execute(
        `INSERT INTO sys_menu (id,parent_id,code,name,path,icon,menu_type,perm_code,module_key,sort_order,visible,status) VALUES (?,?,?,?,?,?,?,?,?,?,1,1)`,
        [m.id, m.parent_id, m.code, m.name, m.path, m.icon, m.menu_type, m.perm_code, m.module_key, m.sort_order]
      );
    }

    let rmSeq = 1;
    const grantRoleMenus = async (roleId: string, moduleKeys: string[]) => {
      for (const m of SEED_MENUS) {
        if (moduleKeys.includes('*') || moduleKeys.includes(m.module_key)) {
          await db.execute(`INSERT INTO sys_role_menu (id,role_id,menu_id) VALUES (?,?,?)`, [`RM${pad(rmSeq++, 4)}`, roleId, m.id]);
        }
      }
    };
    await grantRoleMenus('ROLE_ADMIN', ['*']);
    await grantRoleMenus('ROLE_BIZ', ['*']); // drg_test gets full access for software testing
    await grantRoleMenus('ROLE_YBB', ['drg_ops', 'setl_qc', 'setl_upload', 'smart_audit']);
    await grantRoleMenus('ROLE_CODER', ['drg_ops', 'emr_qc', 'setl_qc']);
    await grantRoleMenus('ROLE_DOC', ['drg_ops', 'emr_qc', 'smart_audit']);
    await grantRoleMenus('ROLE_ENG', ['setl_upload', 'setl_qc']);

    const hashDrg = bcrypt.hashSync('WsWonders.300168', 8);
    const hashAdmin = bcrypt.hashSync('Admin@2026', 8);
    const hashCommon = bcrypt.hashSync('Drg@2026', 8);
    const seedUsers = [
      { id: 'USR01', username: 'drg_test', hash: hashDrg, real_name: '软测业务测试员', role_id: 'ROLE_BIZ', role_code: 'biz_role', dept_code: 'D01', doctor_code: null, phone: '13916855813', email: 'taopengyun@wondersgroup.com' },
      { id: 'USR02', username: 'admin', hash: hashAdmin, real_name: '信息科系统管理员', role_id: 'ROLE_ADMIN', role_code: 'super_admin', dept_code: null, doctor_code: null, phone: '13800138000', email: 'admin@ehbh.mil.cn' },
      { id: 'USR03', username: 'ybb_auditor', hash: hashCommon, real_name: '医保办王主任', role_id: 'ROLE_YBB', role_code: 'ybb_auditor', dept_code: null, doctor_code: null, phone: '13800138001', email: 'ybb@ehbh.mil.cn' },
      { id: 'USR04', username: 'coder_zhang', hash: hashCommon, real_name: '病案室张编码员', role_id: 'ROLE_CODER', role_code: 'emr_coder', dept_code: null, doctor_code: null, phone: '13800138002', email: 'coder@ehbh.mil.cn' },
      { id: 'USR05', username: 'doctor_li', hash: hashCommon, real_name: '李明浩（肝外一科）', role_id: 'ROLE_DOC', role_code: 'clinician', dept_code: 'D01', doctor_code: 'DR02', phone: '13800138003', email: 'limh@ehbh.mil.cn' },
      { id: 'USR06', username: 'engineer_wang', hash: hashCommon, real_name: '万达驻场王工程师', role_id: 'ROLE_ENG', role_code: 'upload_engineer', dept_code: null, doctor_code: null, phone: '13800138004', email: 'eng@wondersgroup.com' },
    ];
    for (const u of seedUsers) {
      await db.execute(
        `INSERT INTO sys_user (id,username,password_hash,real_name,role_id,role_code,dept_code,doctor_code,phone,email,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,?)`,
        [u.id, u.username, u.hash, u.real_name, u.role_id, u.role_code, u.dept_code, u.doctor_code, u.phone, u.email, now]
      );
    }

    // 3. Dictionaries, ICD-10, ICD-9, DRG Catalog, Policies, Targets
    let dictSeq = 1;
    for (const d of SEED_DICTS) {
      await db.execute(
        `INSERT INTO dict_item (id,dict_type,dict_name,item_code,item_name,sort_order,extra_json) VALUES (?,?,?,?,?,?,NULL)`,
        [`DICT${pad(dictSeq, 4)}`, d.dict_type, d.dict_name, d.item_code, d.item_name, dictSeq]
      );
      dictSeq++;
    }
    for (const icd of SEED_ICD10) {
      await db.execute(
        `INSERT INTO dict_icd10 (code,name,pinyin,cc_level,mdc_code,adrg_hint,is_tcm,exclude_codes_json) VALUES (?,?,?,?,?,?,?,?)`,
        [icd.code, icd.name, icd.pinyin, icd.cc_level, icd.mdc_code, icd.adrg_hint, icd.is_tcm, toJson(icd.exclude_codes)]
      );
    }
    for (const op of SEED_ICD9) {
      await db.execute(
        `INSERT INTO dict_icd9 (code,name,pinyin,is_main_surgery,surgery_level,mdc_code,adrg_hint,related_diag_prefixes_json) VALUES (?,?,?,?,?,?,?,?)`,
        [op.code, op.name, op.pinyin, op.is_main_surgery, op.surgery_level, op.mdc_code, op.adrg_hint, toJson(op.related_diag_prefixes)]
      );
    }
    for (const g of SEED_DRG_CATALOG) {
      await db.execute(
        `INSERT INTO drg_catalog (drg_code,drg_name,mdc_code,mdc_name,adrg_code,group_type,rw,std_fee,std_days,is_base_group,base_price,cc_type,point_value,low_multiplier,high_multiplier) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0.40,2.50)`,
        [g.drg_code, g.drg_name, g.mdc_code, g.mdc_name, g.adrg_code, g.group_type, g.rw, g.std_fee, g.std_days, g.is_base_group, g.base_price, g.cc_type, g.point_value]
      );
    }
    for (const p of SEED_LOCAL_POLICIES) {
      await db.execute(
        `INSERT INTO local_policy_rule (id,policy_type,code,name,match_codes_json,extra_amount,reimburse_ratio,fixed_price,region_name,enabled,effective_date,description,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [p.id, p.policy_type, p.code, p.name, toJson(p.match_codes), p.extra_amount, p.reimburse_ratio, p.fixed_price, p.region_name, p.enabled, p.effective_date, p.description, now]
      );
    }

    // Targets & Benchmarks for Depts and Top DRGs
    let tgtSeq = 1;
    for (const d of SEED_DEPTS) {
      const baseCmi = d.dept_category === 'surgical' ? 2.45 : d.dept_category === 'icu' ? 3.8 : 1.35;
      const baseFee = d.dept_category === 'surgical' ? 36000 : d.dept_category === 'icu' ? 54000 : 16500;
      await db.execute(
        `INSERT INTO drg_target_config (id,target_type,target_code,target_name,period,target_cmi,target_surplus,target_avg_fee,target_avg_days,benchmark_cmi,benchmark_avg_fee,benchmark_avg_days,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [`TGT${pad(tgtSeq++, 3)}`, 'dept', d.code, d.name, '2026', baseCmi, 85000, baseFee, 8.8, round2(baseCmi * 0.96), round2(baseFee * 1.03), 9.2, now]
      );
    }
    for (const g of SEED_DRG_CATALOG.slice(0, 16)) {
      await db.execute(
        `INSERT INTO drg_target_config (id,target_type,target_code,target_name,period,target_cmi,target_surplus,target_avg_fee,target_avg_days,benchmark_cmi,benchmark_avg_fee,benchmark_avg_days,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [`TGT${pad(tgtSeq++, 3)}`, 'drg', g.drg_code, g.drg_name, '2026', g.rw, 32000, g.std_fee, g.std_days, g.rw, round2(g.std_fee * 0.98), round2(g.std_days * 0.97), now]
      );
    }

    // 4. Rules, Presets, Workflow, Upload Configs, KV Configs
    for (const r of SEED_QC_RULES) {
      await db.execute(
        `INSERT INTO qc_rule (id,rule_code,rule_name,domain,scene,category,severity,impact_grouping,expression_type,description,enabled,sort_order,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?)`,
        [r.id, r.rule_code, r.rule_name, r.domain, r.scene, r.category, r.severity, r.impact_grouping, r.expression_type, r.description, r.sort_order, now]
      );
    }
    for (const ap of SEED_ANNOTATION_PRESETS) {
      await db.execute(
        `INSERT INTO qc_annotation_preset (id,category,title,template_text,sort_order,enabled) VALUES (?,?,?,?,?,1)`,
        [ap.id, ap.category, ap.title, ap.template_text, ap.sort_order]
      );
    }
    for (const ar of SEED_AUDIT_RULES) {
      await db.execute(
        `INSERT INTO audit_rule (id,rule_code,rule_name,category,alert_level,sev_deg,force_block,scene_outpatient,scene_inpatient,scene_nurse,scene_discharge,trigger_stage,joint_items_json,target_item_keywords_json,dept_whitelist_json,doctor_whitelist_json,source_type,description,appeal_guide,enabled,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)`,
        [ar.id, ar.rule_code, ar.rule_name, ar.category, ar.alert_level, ar.sev_deg, ar.force_block, ar.scene_outpatient, ar.scene_inpatient, ar.scene_nurse, ar.scene_discharge, ar.trigger_stage, toJson(ar.joint_items), toJson(ar.target_item_keywords), toJson(ar.dept_whitelist), toJson(ar.doctor_whitelist), ar.source_type, ar.description, ar.appeal_guide, now]
      );
      await db.execute(
        `INSERT INTO audit_rule_log (id,rule_id,rule_code,rule_name,action,before_json,after_json,operator_name,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
        [`ARL_${ar.id}`, ar.id, ar.rule_code, ar.rule_name, 'create', null, toJson({ enabled: 1, alert_level: ar.alert_level, force_block: ar.force_block }), '信息科系统管理员', '2026-01-05 09:00:00']
      );
    }
    for (const p of SEED_SELF_CHECK_POLICIES) {
      await db.execute(
        `INSERT INTO self_check_policy (id,policy_no,title,policy_type,province,focus_domain,issue_date,content,converted_rule_id,adopted_self_check,adopted_daily_audit,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [p.id, p.policy_no, p.title, p.policy_type, p.province, p.focus_domain, p.issue_date, p.content, p.converted_rule_id, p.adopted_self_check, p.adopted_daily_audit, now]
      );
    }

    const wfNodes = [
      { id: 'WFN01', seq_no: 1, node_name: '病案编码初审', role_code: 'emr_coder', assignee_code: 'coder_zhang', assignee_name: '病案室张编码员', audit_type: 'auto_or_manual', sla_hours: 24, timeout_action: 'mark_overdue' },
      { id: 'WFN02', seq_no: 2, node_name: '医保办复核', role_code: 'ybb_auditor', assignee_code: 'ybb_auditor', assignee_name: '医保办王主任', audit_type: 'manual', sla_hours: 48, timeout_action: 'mark_overdue' },
      { id: 'WFN03', seq_no: 3, node_name: '终审固化归档', role_code: 'biz_role', assignee_code: 'drg_test', assignee_name: '软测业务测试员', audit_type: 'manual', sla_hours: 24, timeout_action: 'escalate' },
    ];
    for (const n of wfNodes) {
      await db.execute(
        `INSERT INTO setl_workflow_node (id,seq_no,node_name,role_code,assignee_code,assignee_name,audit_type,sla_hours,timeout_action,enabled) VALUES (?,?,?,?,?,?,?,?,?,1)`,
        [n.id, n.seq_no, n.node_name, n.role_code, n.assignee_code, n.assignee_name, n.audit_type, n.sla_hours, n.timeout_action]
      );
    }

    await db.execute(
      `INSERT INTO setl_auto_approve_rule (id,rule_name,max_major_issues,max_general_issues,require_emr_consistent,max_fee_ratio,min_fee_ratio,enabled,updated_at) VALUES (?,?,?,?,?,?,?,1,?)`,
      ['AAR01', '标准无重大质控异常自动初审通过规则', 0, 1, 1, 2.0, 0.45, now]
    );
    await db.execute(
      `INSERT INTO setl_auto_approve_rule (id,rule_name,max_major_issues,max_general_issues,require_emr_consistent,max_fee_ratio,min_fee_ratio,enabled,updated_at) VALUES (?,?,?,?,?,?,?,1,?)`,
      ['AAR02', '基础病组同病同价快速自动审核规则', 0, 2, 1, 1.8, 0.5, now]
    );

    for (const c of SEED_CAMPUSES) {
      await db.execute(
        `INSERT INTO nhsa_upload_config (id,campus_code,campus_name,fixmedins_code,fixmedins_name,med_region_code,med_region_name,gateway_url,encrypt_mode,app_key,sign_token,sign_expire_at,sla_days,enabled,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,10,1,?)`,
        [`NUC_${c.code}`, c.code, c.name, c.fixmedins_code, c.fixmedins_name, c.med_region_code, c.med_region_name, 'https://nhsa-mock.shanghai.yb.local/fsi/api/v2/setl', 'SM2_SM4', `AK_EHBH_${c.code}_2026`, `SIGN_TOKEN_${c.code}_ACTIVE`, '2026-12-31 23:59:59', now]
      );
    }

    const kvDefaults: Array<[string, unknown, string]> = [
      ['inpatient_monitor_indicators', ['drg_code', 'rw', 'std_fee', 'total_fee', 'surplus_amt', 'fee_ratio', 'act_ipt_days', 'warning_level'], '在院监测自定义展示指标'],
      ['emr_rule_sort', [{ category: 'grouping', label: '分组影响类', order: 1 }, { category: 'coding', label: '编码准确类', order: 2 }, { category: 'logic', label: '逻辑校验类', order: 3 }, { category: 'completeness', label: '完整性类', order: 4 }, { category: 'normative', label: '规范性类', order: 5 }], '病案质检结果排序设置'],
      ['emr_issue_grading', { mode: 'by_grouping_impact', levels: [{ code: 'major', name: '重点问题病案', ruleCategories: ['grouping', 'coding', 'logic'], color: '#f56c6c' }, { code: 'general', name: '一般问题病案', ruleCategories: ['completeness', 'normative'], color: '#e6a23c' }, { code: 'hint', name: '提醒关注病案', ruleCategories: ['fee'], color: '#409eff' }] }, '问题病案分级设置'],
      ['emr_personalization', { showSurplus: true, showRw: true, showBenchmarkChart: true, showCcMccBadge: true, showClinicalDiff: true, autoPopupOnSave: true }, '第三方嵌入实时质控个性化设置'],
      ['setl_upload_schedule', { enabled: true, cronDesc: '每日 22:00 自动批量上报已终审清单', intervalMinutes: 60, autoRetryFailed: true, maxRetries: 3, lastRunAt: '2026-12-10 22:00:00' }, '结算清单定时自动上报配置'],
      ['setl_monthly_target', { monthlyAuditTarget: 180, dailyAuditTarget: 12, uploadSlaDays: 10 }, '结算清单月度/日审核目标'],
    ];
    for (const [k, v, desc] of kvDefaults) {
      await db.execute(`INSERT INTO sys_kv_config (config_key,config_value_json,description,updated_at) VALUES (?,?,?,?)`, [k, toJson(v), desc, now]);
    }

    // 5. Generate 240 Realistic Cases (180 in 2026 + 60 in 2025 for YoY)
    const drgMap = new Map(SEED_DRG_CATALOG.map((g) => [g.drg_code, g]));
    const icd10Map = new Map(SEED_ICD10.map((d) => [d.code, d]));
    const icd9Map = new Map(SEED_ICD9.map((o) => [o.code, o]));
    const ccDiags = SEED_ICD10.filter((d) => d.cc_level === 'CC');
    const mccDiags = SEED_ICD10.filter((d) => d.cc_level === 'MCC');
    const poolAreas = [
      { no: '310000', name: '上海市本级', payLoc: '2' },
      { no: '320000', name: '江苏省异地', payLoc: '4' },
      { no: '330000', name: '浙江省异地', payLoc: '4' },
      { no: '340000', name: '安徽省异地', payLoc: '4' },
      { no: '310114', name: '上海市嘉定区统筹', payLoc: '2' },
    ];
    const insuTypes = ['310', '310', '310', '390', '320'];

    const generatedCaseIds2026: Array<{
      id: string; setl_id: string; medcasno: string; psn_name: string; campus_code: string;
      dept_code: string; dept_name: string; doctor_code: string; doctor_name: string;
      drg_code: string | null; drg_name: string | null; rw: number; total_fee: number;
      surplus_amt: number; case_type: string; clr_way: string; hemodialysis: number;
      emr_inconsistent: number; missing_surgery: number; pre_code_drg: string | null;
      pre_code_rw: number; pre_code_surplus: number; case_stage: string; adm_time: string; dscg_time: string | null;
      main_diag_code: string; main_diag_name: string; main_oper_code: string | null;
    }> = [];

    let diagSeq = 1;
    let operSeq = 1;
    let feeSeq = 1;
    let issueSeq = 1;

    for (let i = 1; i <= 240; i++) {
      const is2025 = i > 180;
      const year = is2025 ? 2025 : 2026;
      const month = ((i - 1) % 12) + 1;
      const day = Math.min(26, ((i * 7) % 25) + 1);
      const dept = SEED_DEPTS[(i - 1) % SEED_DEPTS.length];
      const deptGroups = SEED_MED_GROUPS.filter((g) => g.dept_code === dept.code);
      const medGroup = deptGroups[i % deptGroups.length];
      const groupDocs = SEED_DOCTORS.filter((d) => d.med_group_code === medGroup.code);
      const doc = groupDocs[i % groupDocs.length];
      const tpl = DEPT_TEMPLATES[dept.code];

      const isActiveInHosp = !is2025 && i <= 30;
      const caseStage = isActiveInHosp
        ? (i <= 14 ? 'in_hospital' : i <= 22 ? 'pre_submit' : 'submitted')
        : 'discharged';
      const isHemodialysis = dept.code === 'D08' ? 1 : 0;
      const isUngrouped = !is2025 && i >= 165 && i <= 170;
      const isHighOutlier = !is2025 && !isUngrouped && i % 15 === 0;
      const isLowOutlier = !is2025 && !isUngrouped && i % 17 === 0;
      const isCodingChanged = !is2025 && !isActiveInHosp && i % 9 === 0;
      const isEmrInconsistent = !is2025 && !isActiveInHosp && i % 11 === 0;
      const isMissingSurgery = !is2025 && !isActiveInHosp && dept.dept_category === 'surgical' && i % 13 === 0;
      const isReadm31 = !is2025 && i > 50 && i % 19 === 0;
      const isLowRiskDeath = !is2025 && !isActiveInHosp && i % 29 === 0;

      const mainDiagCode = pick(tpl.mainDiags);
      const mainDiag = icd10Map.get(mainDiagCode)!;
      const rawOperCode = pick(tpl.mainOpers);
      const mainOperCode = isMissingSurgery ? null : rawOperCode;
      const mainOper = mainOperCode ? icd9Map.get(mainOperCode) : null;

      const drgCode = isUngrouped ? null : pick(tpl.drgs);
      const drgInfo = drgCode ? drgMap.get(drgCode)! : null;
      const rw = drgInfo ? drgInfo.rw : 0;
      const stdFee = drgInfo ? drgInfo.std_fee : 0;

      // Determine realistic total fee and ratio
      let multiplier = 0.78 + rng() * 0.44;
      if (is2025) multiplier = 0.85 + rng() * 0.45;
      if (isHighOutlier) multiplier = 2.62 + rng() * 0.55;
      if (isLowOutlier) multiplier = 0.25 + rng() * 0.12;
      const totalFee = drgInfo
        ? round2(stdFee * multiplier)
        : round2(tpl.poolFee[0] + rng() * (tpl.poolFee[1] - tpl.poolFee[0]));

      const drgPayAmt = drgInfo
        ? (isHighOutlier ? round2(stdFee * 1.65) : isLowOutlier ? round2(totalFee * 0.92) : stdFee)
        : round2(totalFee * 0.88);
      const surplusAmt = round2(drgPayAmt - totalFee);
      const feeRatio = stdFee > 0 ? round2(totalFee / stdFee) : 1;
      const caseType = isUngrouped ? 'ungrouped' : isHighOutlier ? 'high_outlier' : isLowOutlier ? 'low_outlier' : 'normal';

      const iptDays = drgInfo
        ? Math.max(1, Math.round(drgInfo.std_days * (0.75 + rng() * 0.6)))
        : Math.max(2, Math.round(5 + rng() * 10));

      const admDate = new Date(year, month - 1, day, 9 + (i % 8), 15, 0);
      const dscgDate = new Date(admDate.getTime() + iptDays * 86400000);
      const admTime = nowStr(admDate);
      const dscgTime = caseStage === 'in_hospital' ? null : nowStr(dscgDate);

      // Breakdown fees summing EXACTLY to totalFee
      const drugFee = round2(totalFee * (0.24 + rng() * 0.14));
      const consumableFee = round2(totalFee * (dept.dept_category === 'surgical' ? 0.26 : 0.10));
      const examLabFee = round2(totalFee * (0.14 + rng() * 0.08));
      const medicalFee = round2(totalFee * (0.18 + rng() * 0.08));
      const nursingFee = round2(totalFee * 0.06);
      const tcmFee = mainDiag.is_tcm ? round2(totalFee * 0.14) : round2(totalFee * 0.02);
      const otherFee = round2(Math.max(0, totalFee - drugFee - consumableFee - examLabFee - medicalFee - nursingFee - tcmFee));
      const exactTotal = round2(drugFee + consumableFee + examLabFee + medicalFee + nursingFee + tcmFee + otherFee);

      const pool = poolAreas[i % poolAreas.length];
      const insutype = insuTypes[i % insuTypes.length];
      const clrWay = mainDiag.is_tcm ? '60' : (isLowOutlier ? '3' : '40');
      const psnName = `${SURNAMES[i % SURNAMES.length]}${GIVEN_NAMES[(i * 3) % GIVEN_NAMES.length]}`;
      const caseId = `CASE${year}${pad(i, 4)}`;
      const setlId = `SETL${year}${pad(i, 4)}`;
      const medcasno = `BA${year}${pad(i, 5)}`;
      const iptNo = `ZY${year}${pad(i, 5)}`;
      const psnNo = `PSN310${pad(100000 + i, 6)}`;
      const gend = i % 2 === 0 ? '1' : '2';
      const age = 28 + ((i * 11) % 54);
      const certno = `310110${1942 + (i % 50)}${pad(month)}${pad(day)}${pad(1000 + i, 4)}`;

      // Pre-coding DRG for coding change analytics (Item 20, 26)
      let preCodeDrgCode = drgCode;
      let preCodeDrgName = drgInfo?.drg_name ?? null;
      let preCodeRw = rw;
      let preCodeSurplus = surplusAmt;
      if (isCodingChanged && drgInfo) {
        const lowerGroup = SEED_DRG_CATALOG.find((g) => g.mdc_code === drgInfo.mdc_code && g.rw < drgInfo.rw) ?? drgMap.get('HJ15')!;
        preCodeDrgCode = lowerGroup.drg_code;
        preCodeDrgName = lowerGroup.drg_name;
        preCodeRw = lowerGroup.rw;
        preCodeSurplus = round2(lowerGroup.std_fee - exactTotal);
      }

      const clinicalDiag = isCodingChanged || isEmrInconsistent ? icd10Map.get('K74.600')! : mainDiag;
      const prevCaseId = isReadm31 && generatedCaseIds2026.length > 5 ? generatedCaseIds2026[generatedCaseIds2026.length - 5].id : null;

      await db.execute(
        `INSERT INTO case_record (
          id,mdtrt_id,setl_id,medcasno,ipt_otp_no,psn_no,psn_name,gend,age,certno,
          med_type,visit_scene,case_stage,campus_code,adm_dept_code,adm_dept_name,dscg_dept_code,dscg_dept_name,
          mgmt_dept_code,mgmt_dept_name,ward_name,med_group_code,med_group_name,doctor_code,doctor_name,
          adm_time,dscg_time,act_ipt_days,dscg_way,adm_way_code,insutype,psn_type,hi_type,
          poolarea_no,poolarea_name,pay_loc,clr_way,ownpay_flag,
          main_diag_code,main_diag_name,main_oper_code,main_oper_name,clinical_diag_code,clinical_diag_name,
          pre_code_drg_code,pre_code_drg_name,pre_code_rw,pre_code_surplus,
          drg_code,drg_name,mdc_code,group_type,rw,std_fee,drg_pay_amt,total_fee,surplus_amt,fee_ratio,case_type,
          drug_fee,consumable_fee,exam_lab_fee,medical_service_fee,nursing_fee,tcm_fee,other_fee,
          take_home_drug_flag,unreasonable_adm_flag,low_risk_death_flag,readm_31days_flag,prev_case_id,hemodialysis_flag,
          year_tag,created_at,updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          caseId, `MDT${year}${pad(i, 5)}`, setlId, medcasno, iptNo, psnNo, psnName, gend, age, certno,
          isHemodialysis ? '2102' : '2101', isHemodialysis ? 'hemodialysis' : 'inpatient', caseStage, dept.campus_code,
          dept.code, dept.name, dept.code, dept.name, dept.mgmt_dept_code, dept.mgmt_dept_name,
          `${dept.name}一病区`, medGroup.code, medGroup.name, doc.code, doc.name,
          admTime, dscgTime, iptDays, isLowRiskDeath ? '5' : '1', i % 4 === 0 ? '1' : '2', insutype, '11', '1',
          pool.no, pool.name, pool.payLoc, clrWay, '0',
          mainDiag.code, mainDiag.name, mainOper?.code ?? null, mainOper?.name ?? null, clinicalDiag.code, clinicalDiag.name,
          preCodeDrgCode, preCodeDrgName, preCodeRw, preCodeSurplus,
          drgCode, drgInfo?.drg_name ?? null, drgInfo?.mdc_code ?? mainDiag.mdc_code, drgInfo?.group_type ?? 'medical',
          rw, stdFee, drgPayAmt, exactTotal, round2(drgPayAmt - exactTotal), feeRatio, caseType,
          drugFee, consumableFee, examLabFee, medicalFee, nursingFee, tcmFee, otherFee,
          i % 12 === 0 ? 1 : 0, i % 16 === 0 ? 1 : 0, isLowRiskDeath ? 1 : 0, isReadm31 ? 1 : 0, prevCaseId, isHemodialysis,
          String(year), admTime, now,
        ]
      );

      // Insert Diagnoses (emr + setl)
      const secDiag = drgInfo?.cc_type === '1' ? pick(mccDiags) : pick(ccDiags);
      const secDiag2 = pick(ccDiags);
      await db.execute(
        `INSERT INTO case_diag (id,case_id,source_doc,inout_diag_type,diag_type,is_main,sort_no,diag_code,diag_name,adm_cond_type,cc_level) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [`CD${pad(diagSeq++, 5)}`, caseId, 'emr', '2', mainDiag.is_tcm ? '2' : '1', 1, 1, mainDiag.code, mainDiag.name, '1', mainDiag.cc_level]
      );
      if (secDiag.code !== mainDiag.code) {
        await db.execute(
          `INSERT INTO case_diag (id,case_id,source_doc,inout_diag_type,diag_type,is_main,sort_no,diag_code,diag_name,adm_cond_type,cc_level) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [`CD${pad(diagSeq++, 5)}`, caseId, 'emr', '2', '1', 0, 2, secDiag.code, secDiag.name, '1', secDiag.cc_level]
        );
      }
      if (i % 3 === 0 && secDiag2.code !== mainDiag.code && secDiag2.code !== secDiag.code) {
        await db.execute(
          `INSERT INTO case_diag (id,case_id,source_doc,inout_diag_type,diag_type,is_main,sort_no,diag_code,diag_name,adm_cond_type,cc_level) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [`CD${pad(diagSeq++, 5)}`, caseId, 'emr', '2', '1', 0, 3, secDiag2.code, secDiag2.name, '1', secDiag2.cc_level]
        );
      }
      // Setl diagnoses (intentionally vary main diag for emr_inconsistent cases)
      const setlMainDiag = isEmrInconsistent ? icd10Map.get('K74.600')! : mainDiag;
      await db.execute(
        `INSERT INTO case_diag (id,case_id,source_doc,inout_diag_type,diag_type,is_main,sort_no,diag_code,diag_name,adm_cond_type,cc_level) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [`CD${pad(diagSeq++, 5)}`, caseId, 'setl', '2', setlMainDiag.is_tcm ? '2' : '1', 1, 1, setlMainDiag.code, setlMainDiag.name, '1', setlMainDiag.cc_level]
      );
      if (secDiag.code !== setlMainDiag.code) {
        await db.execute(
          `INSERT INTO case_diag (id,case_id,source_doc,inout_diag_type,diag_type,is_main,sort_no,diag_code,diag_name,adm_cond_type,cc_level) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [`CD${pad(diagSeq++, 5)}`, caseId, 'setl', '2', '1', 0, 2, secDiag.code, secDiag.name, '1', secDiag.cc_level]
        );
      }

      // Insert Operations (emr + setl)
      if (mainOper) {
        const opDate = admTime.slice(0, 10);
        await db.execute(
          `INSERT INTO case_oper (id,case_id,source_doc,is_main,sort_no,oper_code,oper_name,oper_date,anst_way,oper_dr_name,oper_level) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [`CO${pad(operSeq++, 5)}`, caseId, 'emr', 1, 1, mainOper.code, mainOper.name, opDate, '1', doc.name, mainOper.surgery_level]
        );
        if (!isEmrInconsistent) {
          await db.execute(
            `INSERT INTO case_oper (id,case_id,source_doc,is_main,sort_no,oper_code,oper_name,oper_date,anst_way,oper_dr_name,oper_level) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
            [`CO${pad(operSeq++, 5)}`, caseId, 'setl', 1, 1, mainOper.code, mainOper.name, opDate, '1', doc.name, mainOper.surgery_level]
          );
        }
      }

      // Insert Fee Items (with cross-department cost allocation on some items for Topic 13)
      const billingDeptAlt = SEED_DEPTS[(i + 3) % SEED_DEPTS.length];
      const feeParts: Array<{ cat: keyof typeof FEE_CATALOG; amt: number; altDept: boolean }> = [
        { cat: 'drug', amt: drugFee, altDept: false },
        { cat: 'consumable', amt: consumableFee, altDept: i % 4 === 0 },
        { cat: 'exam_lab', amt: examLabFee, altDept: i % 2 === 0 },
        { cat: 'medical', amt: medicalFee, altDept: i % 5 === 0 },
        { cat: 'nursing', amt: nursingFee, altDept: false },
        { cat: 'tcm', amt: round2(tcmFee + otherFee), altDept: false },
      ];
      for (const fp of feeParts) {
        if (fp.amt <= 0) continue;
        const item = pick(FEE_CATALOG[fp.cat]);
        const bDept = fp.altDept ? billingDeptAlt : dept;
        const cnt = Math.max(1, round2(fp.amt / Math.max(1, item.pric)));
        await db.execute(
          `INSERT INTO case_fee_item (id,case_id,feedetl_sn,rx_drord_no,fee_ocur_time,list_type,med_chrgitm_type,fee_category,hilist_code,hilist_name,cnt,pric,det_item_fee_sumamt,ownpay_amt,selfpay_amt,chrg_lv,bilg_dept_code,bilg_dept_name,bilg_dr_code,bilg_dr_name,dscg_tkdrug_flag,ownpay_flag,self_pay_consent_flag) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)`,
          [
            `FI${pad(feeSeq++, 6)}`, caseId, `SN${year}${pad(feeSeq, 6)}`, `RX${year}${pad(i, 4)}`, admTime,
            item.list_type, item.chrgitm, fp.cat, item.code, item.name, cnt, round2(fp.amt / cnt), fp.amt,
            round2(fp.amt * 0.08), round2(fp.amt * 0.12), item.lv, bDept.code, bDept.name, doc.code, doc.name,
            fp.cat === 'drug' && i % 12 === 0 ? 1 : 0, 0,
          ]
        );
      }

      if (!is2025) {
        generatedCaseIds2026.push({
          id: caseId, setl_id: setlId, medcasno, psn_name: psnName, campus_code: dept.campus_code,
          dept_code: dept.code, dept_name: dept.name, doctor_code: doc.code, doctor_name: doc.name,
          drg_code: drgCode, drg_name: drgInfo?.drg_name ?? null, rw, total_fee: exactTotal,
          surplus_amt: round2(drgPayAmt - exactTotal), case_type: caseType, clr_way: clrWay,
          hemodialysis: isHemodialysis, emr_inconsistent: isEmrInconsistent ? 1 : 0,
          missing_surgery: isMissingSurgery ? 1 : 0, pre_code_drg: preCodeDrgCode,
          pre_code_rw: preCodeRw, pre_code_surplus: preCodeSurplus, case_stage: caseStage,
          adm_time: admTime, dscg_time: dscgTime, main_diag_code: mainDiag.code,
          main_diag_name: mainDiag.name, main_oper_code: mainOper?.code ?? null,
        });

        // Generate QC Issues on EMR & Setl
        if (isMissingSurgery) {
          await db.execute(
            `INSERT INTO qc_issue (id,case_id,setl_list_id,domain,rule_id,rule_code,rule_name,category,severity,field_name,message,suggestion,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [`QCI${pad(issueSeq++, 5)}`, caseId, `SL_${setlId}`, 'emr', 'QCR02', 'EMR-002', '有手术费用但病案首页未填写主要手术操作编码', 'logic', 'major', 'main_oper_code', '费用明细中存在手术与麻醉费用，但首页主手术编码为空。', '建议补录对应主手术ICD-9-CM-3编码后重算分组。', 'open', now]
          );
          await db.execute(
            `INSERT INTO qc_issue (id,case_id,setl_list_id,domain,rule_id,rule_code,rule_name,category,severity,field_name,message,suggestion,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [`QCI${pad(issueSeq++, 5)}`, caseId, `SL_${setlId}`, 'setl', 'QCR10', 'SETL-002', '疑似手术缺漏：存在手术麻醉费但清单无手术编码', 'grouping', 'major', 'operlist', '大数据识别该病例疑似漏填主要手术操作，可能损失DRG权重。', '请在“更多组合”中核对推荐手术组合并补填。', 'open', now]
          );
        }
        if (isEmrInconsistent) {
          await db.execute(
            `INSERT INTO qc_issue (id,case_id,setl_list_id,domain,rule_id,rule_code,rule_name,category,severity,field_name,message,suggestion,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [`QCI${pad(issueSeq++, 5)}`, caseId, `SL_${setlId}`, 'setl', 'QCR09', 'SETL-001', '结算清单主诊断与病案首页主诊断不一致', 'logic', 'major', 'main_diag_code', `病案首页主诊为 ${mainDiag.code}，结算清单主诊为 K74.600，两份文书不一致。`, '请进入同屏质控比对确认后同步保存。', 'open', now]
          );
        }
        if (isCodingChanged) {
          await db.execute(
            `INSERT INTO qc_issue (id,case_id,setl_list_id,domain,rule_id,rule_code,rule_name,category,severity,field_name,message,suggestion,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [`QCI${pad(issueSeq++, 5)}`, caseId, `SL_${setlId}`, 'emr', 'QCR03', 'EMR-003', '编码后主诊断与临床出院诊断不一致', 'coding', 'major', 'main_diag_code', `临床主诊 K74.600 与编目主诊 ${mainDiag.code} 存在差异，入组由 ${preCodeDrgCode} 变为 ${drgCode}。`, '请病案室与临床医生核对确认最终主要诊断。', 'open', now]
          );
        }
        if (isHighOutlier) {
          await db.execute(
            `INSERT INTO qc_issue (id,case_id,setl_list_id,domain,rule_id,rule_code,rule_name,category,severity,field_name,message,suggestion,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [`QCI${pad(issueSeq++, 5)}`, caseId, `SL_${setlId}`, 'setl', 'QCR12', 'SETL-004', '费用极高倍率病例（偏差倍数>2.5）预警', 'fee', 'major', 'total_fee', `当前费用偏差倍数 ${feeRatio}，超出2.5倍高倍率线。`, '建议核查高值耗材或启动特例单议申报。', 'open', now]
          );
        }
        if (i % 7 === 0) {
          await db.execute(
            `INSERT INTO qc_issue (id,case_id,setl_list_id,domain,rule_id,rule_code,rule_name,category,severity,field_name,message,suggestion,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [`QCI${pad(issueSeq++, 5)}`, caseId, `SL_${setlId}`, 'emr', 'QCR05', 'EMR-005', '住院天数异常偏短或偏长预警', 'normative', 'general', 'act_ipt_days', '请复核住院天数及治疗经过记录完整性。', '核实无误可标记忽略。', 'open', now]
          );
        }
      }
    }

    // 6. Generate Setl Lists for Discharged 2026 Cases + Snapshots + Upload Logs & Tickets
    const discharged2026 = generatedCaseIds2026.filter((c) => c.case_stage === 'discharged');
    let snapSeq = 1;
    let logSeq = 1;
    let ticketSeq = 1;
    let annSeq = 1;

    for (let idx = 0; idx < discharged2026.length; idx++) {
      const c = discharged2026[idx];
      const slId = `SL_${c.setl_id}`;

      // Distribute audit_status & upload_status cleanly across all tabs
      let auditStatus: 'pending' | 'approved' | 'rejected' | 'overdue' = 'pending';
      let nodeSeq = 1;
      let nodeName = '病案编码初审';
      let assigneeCode = 'drg_test';
      let assigneeName = '软测业务测试员';
      let uploadStatus: 'not_uploaded' | 'uploaded' | 'failed' | 'revoked' = 'not_uploaded';
      let archiveStatus: 'unarchived' | 'archived' = 'unarchived';
      let nhsaSerial: string | null = null;
      let uploadedAt: string | null = null;
      let failReason: string | null = null;
      let dueTime = '2026-12-15 18:00:00';

      if (idx < 35) {
        auditStatus = 'pending';
        nodeSeq = idx % 2 === 0 ? 1 : 2;
        nodeName = nodeSeq === 1 ? '病案编码初审' : '医保办复核';
        assigneeCode = 'drg_test';
        assigneeName = '软测业务测试员';
      } else if (idx < 115) {
        auditStatus = 'approved';
        nodeSeq = 3;
        nodeName = '终审固化归档';
        if (idx < 85) {
          uploadStatus = 'uploaded';
          archiveStatus = 'archived';
          nhsaSerial = `SHYB2026${pad(idx + 1001, 6)}`;
          uploadedAt = '2026-12-08 22:05:12';
        } else if (idx < 98) {
          uploadStatus = 'failed';
          failReason = idx % 2 === 0 ? '医保医师编码与局端备案不一致(ERR_DOC_402)' : '手术操作日期超出入出院区间(ERR_OPR_409)';
        } else if (idx < 105) {
          uploadStatus = 'revoked';
          nhsaSerial = `SHYB2026${pad(idx + 1001, 6)}`;
        } else {
          uploadStatus = 'not_uploaded';
        }
      } else if (idx < 132) {
        auditStatus = 'rejected';
        nodeSeq = 1;
        nodeName = '病案编码初审';
      } else {
        auditStatus = 'overdue';
        nodeSeq = 2;
        nodeName = '医保办复核';
        dueTime = '2026-12-02 18:00:00';
      }

      const adjustType = idx % 4 === 0 ? '补录主要手术' : idx % 4 === 1 ? '修正主要诊断' : idx % 4 === 2 ? '补填CC/MCC并发症' : null;
      const adjustSummary = adjustType ? `质控核对后完成「${adjustType}」，预计结余提升 ${round2(Math.abs(c.surplus_amt - c.pre_code_surplus) + 1250)} 元` : null;

      await db.execute(
        `INSERT INTO setl_list (
          id,setl_id,case_id,medcasno,psn_name,campus_code,dept_code,dept_name,doctor_code,doctor_name,
          drg_code,drg_name,rw,total_fee,est_surplus,case_type,clr_way,is_hemodialysis,
          is_read,is_doubtful,emr_inconsistent,missing_surgery_flag,missing_surgery_hint,
          audit_status,current_node_seq,current_node_name,assignee_code,assignee_name,due_time,
          solidified_version,archive_status,archived_at,upload_status,nhsa_serial_no,uploaded_at,upload_fail_reason,regen_reason,
          before_drg_code,before_rw,before_surplus,adjust_type,adjust_summary,created_at,updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          slId, c.setl_id, c.id, c.medcasno, c.psn_name, c.campus_code, c.dept_code, c.dept_name, c.doctor_code, c.doctor_name,
          c.drg_code, c.drg_name, c.rw, c.total_fee, c.surplus_amt, c.case_type, c.clr_way, c.hemodialysis,
          idx % 3 === 0 ? 1 : 0, c.case_type === 'high_outlier' || c.emr_inconsistent ? 1 : 0, c.emr_inconsistent,
          c.missing_surgery, c.missing_surgery ? '费用含手术麻醉项目但清单缺失主手术，建议核查补录' : null,
          auditStatus, nodeSeq, nodeName, assigneeCode, assigneeName, dueTime,
          auditStatus === 'approved' ? 2 : 1, archiveStatus, archiveStatus === 'archived' ? '2026-12-09 10:00:00' : null,
          uploadStatus, nhsaSerial, uploadedAt, failReason, null,
          c.pre_code_drg, c.pre_code_rw, c.pre_code_surplus, adjustType, adjustSummary, c.adm_time, now,
        ]
      );

      if (auditStatus === 'approved' || idx < 20) {
        await db.execute(
          `INSERT INTO setl_list_snapshot (id,setl_list_id,version_no,node_name,operator_name,action_type,remark,snapshot_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
          [`SNAP${pad(snapSeq++, 5)}`, slId, 1, '病案编码初审', '病案室张编码员', auditStatus === 'approved' ? 'approve' : 'save', '系统初审固化快照', toJson({ drg_code: c.drg_code, rw: c.rw, total_fee: c.total_fee }), now]
        );
      }

      if (uploadStatus === 'uploaded' || uploadStatus === 'failed' || uploadStatus === 'revoked') {
        await db.execute(
          `INSERT INTO nhsa_upload_log (id,setl_list_id,setl_id,campus_code,api_type,upload_mode,status,nhsa_serial_no,req_payload_json,resp_payload_json,error_msg,operator_name,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            `NUL${pad(logSeq++, 5)}`, slId, c.setl_id, c.campus_code, uploadStatus === 'revoked' ? 'revoke' : 'upload',
            idx % 2 === 0 ? 'auto' : 'batch', uploadStatus === 'failed' ? 'failed' : 'success', nhsaSerial,
            toJson({ setl_id: c.setl_id, medcasno: c.medcasno, campus_code: c.campus_code, drg_code: c.drg_code }),
            toJson({ infcode: uploadStatus === 'failed' ? -1 : 0, serial_no: nhsaSerial, err_msg: failReason ?? '上传成功' }),
            failReason, '万达驻场王工程师', '2026-12-08 22:05:12',
          ]
        );
      }

      if (uploadStatus === 'failed') {
        await db.execute(
          `INSERT INTO nhsa_upload_ticket (id,ticket_no,setl_list_id,setl_id,medcasno,psn_name,issue_type,issue_desc,engineer_code,engineer_name,status,resolution_note,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            `TKT${pad(ticketSeq++, 4)}`, `UTK2026${pad(ticketSeq, 4)}`, slId, c.setl_id, c.medcasno, c.psn_name,
            idx % 2 === 0 ? 'code_invalid' : 'field_missing', failReason || '上传校验失败',
            'engineer_wang', '万达驻场王工程师', idx % 3 === 0 ? 'in_progress' : 'open', null, '2026-12-09 08:30:00', now,
          ]
        );
      }

      // Seed Annotations (for EMR embed reply & Setl message center)
      if (idx < 14) {
        await db.execute(
          `INSERT INTO qc_annotation (id,case_id,setl_list_id,domain,preset_type,content,author_code,author_name,target_user_code,target_user_name,reply_content,replied_at,accept_status,accept_reason,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            `ANN${pad(annSeq++, 4)}`, c.id, slId, idx % 2 === 0 ? 'setl' : 'emr',
            idx % 2 === 0 ? '主诊断选择不准确' : '疑似漏填主要手术操作',
            `请核查病例 ${c.medcasno}（${c.psn_name}）的主要诊断与手术操作填写是否与病程记录一致。`,
            'coder_zhang', '病案室张编码员', 'drg_test', '软测业务测试员',
            idx < 4 ? '已结合手术记录补充完善编码。' : null, idx < 4 ? '2026-12-09 14:20:00' : null,
            idx < 4 ? 'accepted' : 'pending', idx < 4 ? '核实确需调整' : null, '2026-12-09 10:15:00',
          ]
        );
      }
    }

    // 7. Sampling Tasks, Manual Workload, DRG Indicator Templates, Settlement Import & Appeals
    await db.execute(
      `INSERT INTO qc_sample_task (id,task_no,task_name,start_date,end_date,issue_filter,sample_ratio,total_cases,checked_cases,reviewers_json,status,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ['ST01', 'CY20261201', '2026年Q4重点外科病案首页互查任务', '2026-10-01', '2026-12-10', 'major', 15, 6, 4, toJson([{ code: 'coder_zhang', name: '病案室张编码员' }, { code: 'drg_test', name: '软测业务测试员' }]), 'in_progress', 'drg_test', '2026-12-01 09:00:00']
    );
    for (let s = 0; s < 6; s++) {
      const c = discharged2026[s];
      await db.execute(
        `INSERT INTO qc_sample_item (id,task_id,case_id,medcasno,psn_name,dept_name,reviewer_code,reviewer_name,check_status,score,comment,checked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [`STI0${s + 1}`, 'ST01', c.id, c.medcasno, c.psn_name, c.dept_name, s % 2 === 0 ? 'coder_zhang' : 'drg_test', s % 2 === 0 ? '病案室张编码员' : '软测业务测试员', s < 4 ? (s === 2 ? 'issue_found' : 'passed') : 'pending', s === 2 ? 84 : 96, s === 2 ? '次诊断遗漏低钾血症CC编码' : '首页填写规范完整', s < 4 ? '2026-12-05 15:00:00' : null]
      );
    }

    const workloads = [
      { id: 'WL01', month: '2026-10', code: 'coder_zhang', name: '病案室张编码员', dept: '病案统计科', cases: 420, hours: 152, remark: '10月常规编目及外科抽查' },
      { id: 'WL02', month: '2026-11', code: 'coder_zhang', name: '病案室张编码员', dept: '病案统计科', cases: 468, hours: 164, remark: '11月DRG重点核查专项' },
      { id: 'WL03', month: '2026-12', code: 'drg_test', name: '软测业务测试员', dept: '医保与病案质控办', cases: 235, hours: 88, remark: '12月同屏质控与复核' },
    ];
    for (const w of workloads) {
      await db.execute(
        `INSERT INTO qc_manual_workload (id,stat_month,coder_code,coder_name,dept_name,manual_cases,review_hours,remark,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [w.id, w.month, w.code, w.name, w.dept, w.cases, w.hours, w.remark, 'drg_test', now]
      );
    }

    const templates = [
      { id: 'TPL01', name: '院级DRG绩效核心指标模板', desc: '用于院领导月度经营分析会', indicators: ['case_count', 'drg_groups', 'cmi', 'total_rw', 'total_surplus', 'avg_fee', 'avg_days', 'time_index', 'cost_index'] },
      { id: 'TPL02', name: '临床科室成本与费用结构模板', desc: '药占比/耗占比/检查检验占比专项导出', indicators: ['case_count', 'total_fee', 'drug_ratio', 'consumable_ratio', 'exam_ratio', 'medical_ratio', 'total_surplus'] },
      { id: 'TPL03', name: '医保质量安全风险监控模板', desc: '高低倍率/中低风险死亡/31天再入院监控', indicators: ['case_count', 'high_outlier_ratio', 'low_outlier_ratio', 'low_risk_death_rate', 'readm_31_rate', 'ungrouped_count'] },
    ];
    for (const t of templates) {
      await db.execute(
        `INSERT INTO drg_indicator_template (id,name,description,indicators_json,filters_json,created_by,created_at) VALUES (?,?,?,?,?,?,?)`,
        [t.id, t.name, t.desc, toJson(t.indicators), toJson({ year: '2026' }), 'drg_test', now]
      );
    }

    // Settlement Import Batch & Reconcile Appeals (Items 15, 16)
    await db.execute(
      `INSERT INTO settlement_import_batch (id,batch_no,file_name,file_format,point_rate,rate_mode,total_count,success_count,error_count,imported_by,imported_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      ['SIB01', 'SHYB-202611-01', '上海市医保局2026年11月DRG月度结算回盘单.xlsx', 'xlsx', 13300, 'point_value', 10, 8, 2, 'drg_test', '2026-12-05 11:20:00']
    );
    for (let r = 0; r < 10; r++) {
      const c = discharged2026[r + 10];
      const isErr = r >= 8;
      const hasDiff = !isErr && r < 4;
      const nhsaPay = hasDiff ? round2(c.total_fee * 0.82) : round2(c.total_fee + c.surplus_amt);
      const hospPay = round2(c.total_fee + c.surplus_amt);
      await db.execute(
        `INSERT INTO settlement_import_record (id,batch_id,row_no,setl_id,medcasno,psn_name,dept_name,nhsa_drg_code,nhsa_drg_name,nhsa_pay_amt,hosp_drg_code,hosp_pay_amt,diff_amt,import_status,error_reason,reconcile_status,raw_json,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          `SIR0${r + 1}`, 'SIB01', r + 1, isErr ? `ERR_SETL_${r}` : c.setl_id, c.medcasno, c.psn_name, c.dept_name,
          hasDiff ? 'HJ15' : c.drg_code, hasDiff ? '肝胆疾病内科保守治疗，不伴并发症' : c.drg_name, nhsaPay,
          c.drg_code, hospPay, round2(nhsaPay - hospPay), isErr ? 'error' : 'success',
          isErr ? '结算ID未匹配院内病例或医保金额格式非法' : null,
          isErr ? 'diff_pending' : (r === 0 ? 'appealing' : hasDiff ? 'diff_pending' : 'matched'),
          toJson({ row: r + 1, setl_id: c.setl_id }), now,
        ]
      );
    }
    await db.execute(
      `INSERT INTO settlement_appeal (id,record_id,case_id,medcasno,psn_name,dept_name,doctor_name,reason,clinical_note,attachments_json,status,ybb_opinion,updated_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ['SA01', 'SIR01', discharged2026[10].id, discharged2026[10].medcasno, discharged2026[10].psn_name, discharged2026[10].dept_name, discharged2026[10].doctor_name, '局端分组误入内科保守组，实际开展腹腔镜肝部分切除术', '已附手术记录单及病理报告，申请按HB13外科手术组重新核定支付。', toJson([]), 'submitted', null, 'doctor_li', '2026-12-06 14:30:00', now]
    );

    // 8. Smart Audit Violations (120 rows), Violation Bills (24 rows), Appeals, Self-Check Plans & Results
    const scenes = ['outpatient_rx', 'inpatient_order', 'nurse_exec', 'pre_discharge', 'post_audit'];
    for (let v = 1; v <= 120; v++) {
      const c = generatedCaseIds2026[(v - 1) % generatedCaseIds2026.length];
      const rule = SEED_AUDIT_RULES[(v - 1) % SEED_AUDIT_RULES.length];
      const scene = scenes[v % scenes.length];
      const visitType = scene === 'outpatient_rx' ? 'outpatient' : 'inpatient';
      const amt = round2(180 + (v * 97) % 3600);
      const isBlocked = rule.force_block === 1 && v % 2 === 0 ? 1 : 0;
      const complianceAction = isBlocked ? 'blocked' : (v % 3 === 0 ? 'modified' : v % 3 === 1 ? 'overridden' : 'confirmed_deduct');
      const deductAmt = complianceAction === 'confirmed_deduct' ? amt : 0;
      const itemName = rule.target_item_keywords[0] || '诊疗收费项目';

      await db.execute(
        `INSERT INTO audit_violation (id,case_id,medcasno,psn_name,visit_type,scene,poolarea_name,dept_code,dept_name,doctor_code,doctor_name,drg_code,drg_name,rule_id,rule_code,rule_name,rule_category,alert_level,sev_deg,item_code,item_name,joint_items_json,violation_amt,deduction_amt,is_blocked,override_reason,self_pay_choice,self_pay_consent_no,compliance_action,review_status,fee_ocur_time,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          `AV${pad(v, 4)}`, c.id, c.medcasno, c.psn_name, visitType, scene,
          v % 4 === 0 ? '江苏省异地' : '上海市本级', c.dept_code, c.dept_name, c.doctor_code, c.doctor_name,
          c.drg_code, c.drg_name, rule.id, rule.rule_code, rule.rule_name, rule.category, rule.alert_level, rule.sev_deg,
          `ITEM${pad(v % 20 + 1, 3)}`, itemName, toJson(rule.joint_items), amt, deductAmt, isBlocked,
          complianceAction === 'overridden' ? '患者术后病情危重确需临床使用，已记录病程并告知患者' : null,
          v % 9 === 0 ? 'self_pay' : 'yb', v % 9 === 0 ? `ZFZQ2026${pad(v, 4)}` : null,
          complianceAction, deductAmt > 0 ? 'deducted' : (v % 4 === 0 ? 'approved_discharge' : 'pending'),
          c.adm_time, c.adm_time,
        ]
      );
    }

    const billSources = ['provincial', 'provincial_remote', 'municipal', 'manual_paper'];
    for (let b = 1; b <= 24; b++) {
      const c = discharged2026[b + 20];
      const rule = SEED_AUDIT_RULES[b % SEED_AUDIT_RULES.length];
      const src = billSources[b % billSources.length];
      const isErr = b >= 22;
      const amt = round2(450 + (b * 235) % 4800);
      const disp = isErr ? 'undispatched' : (b <= 6 ? 'undispatched' : b <= 13 ? 'dispatched' : b <= 18 ? 'appealed' : 'deducted');
      await db.execute(
        `INSERT INTO violation_bill (id,bill_no,bill_source,batch_no,case_id,medcasno,psn_name,dept_code,dept_name,doctor_code,doctor_name,rule_code,rule_name,item_name,violation_time,suspected_cnt,suspected_amt,deduction_amt,import_status,error_reason,dispatch_status,handler_name,operator_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          `VB${pad(b, 4)}`, `WGD2026${pad(b, 4)}`, src, `VBBATCH202611`, c.id, c.medcasno, c.psn_name,
          c.dept_code, c.dept_name, c.doctor_code, c.doctor_name, rule.rule_code, rule.rule_name,
          rule.target_item_keywords[0] || '医保收费项目', c.adm_time, 1 + (b % 3), amt, disp === 'deducted' ? amt : 0,
          isErr ? 'error' : 'success', isErr ? '违规单病案号与院内就诊号未自动匹配，请手动修正' : null,
          disp, '医保办王主任', 'drg_test', '2026-12-04 10:00:00', now,
        ]
      );
      if (disp === 'appealed') {
        await db.execute(
          `INSERT INTO violation_appeal (id,bill_id,case_id,medcasno,psn_name,doctor_code,doctor_name,appeal_focus,appeal_advice,appeal_content,attachments_json,status,ybb_comment,reviewed_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [`VA${pad(b, 4)}`, `VB${pad(b, 4)}`, c.id, c.medcasno, c.psn_name, c.doctor_code, c.doctor_name, rule.rule_name, rule.appeal_guide, '该患者符合指南临床适应症，附检验及病程记录申请复核免扣。', toJson([]), 'submitted', null, null, '2026-12-06 16:00:00', now]
        );
      }
    }

    // Self-Check Plans & Results (Items 90–95)
    await db.execute(
      `INSERT INTO self_check_plan (id,plan_name,policy_ids_json,rule_ids_json,start_date,end_date,dept_scope_json,auto_schedule,status,last_run_at,found_count,found_amt,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ['SCPL01', '2026年第四季度全院医保基金自查自纠专项方案', toJson(['SCP01', 'SCP02', 'SCP03', 'SCP04']), toJson(['AR03', 'AR04', 'AR06', 'AR08', 'AR09', 'AR10']), '2026-10-01', '2026-12-10', toJson(['D01', 'D03', 'D07', 'D08', 'D09']), 1, 'completed', '2026-12-10 08:00:00', 18, 28640, 'drg_test', '2026-12-01 10:00:00']
    );
    const focusDomains = ['骨科', '血液净化', '心血管内科', '检查', '检验', '康复理疗'];
    for (let sc = 1; sc <= 18; sc++) {
      const c = discharged2026[sc + 40];
      const rule = SEED_AUDIT_RULES[(sc + 2) % SEED_AUDIT_RULES.length];
      await db.execute(
        `INSERT INTO self_check_result (id,plan_id,case_id,medcasno,psn_name,dept_code,dept_name,doctor_code,doctor_name,rule_code,rule_name,focus_domain,item_name,violation_amt,dispatch_status,doctor_feedback,feedback_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          `SCR${pad(sc, 4)}`, 'SCPL01', c.id, c.medcasno, c.psn_name, c.dept_code, c.dept_name, c.doctor_code, c.doctor_name,
          rule.rule_code, rule.rule_name, focusDomains[sc % focusDomains.length], rule.target_item_keywords[0] || '重点核查项目',
          round2(680 + sc * 110), sc <= 6 ? 'feedback_submitted' : sc <= 12 ? 'dispatched' : 'pending',
          sc <= 6 ? '已自查整改并退费调整医嘱明细。' : null, sc <= 6 ? '2026-12-10 14:00:00' : null, '2026-12-10 08:05:00',
        ]
      );
    }
  });

  console.log('[Seed] Seeded full EHBH dual-campus DRG simulation dataset successfully.');
}
