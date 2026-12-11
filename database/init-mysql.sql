-- ============================================================================
-- 中国人民解放军海军军医大学第三附属医院
-- 疾病诊断相关分组（DRG）支付管理系统 V1.0 — 独立 MySQL 8.4.5 初始化建表脚本
-- 兼容万达信息医保支付方式改革与智能审核一体化接口规范 V3.0
-- ============================================================================

CREATE DATABASE IF NOT EXISTS drg_payment_sys
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE drg_payment_sys;

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS sys_campus (
    id VARCHAR(64) PRIMARY KEY,
    code VARCHAR(32) NOT NULL UNIQUE,
    name VARCHAR(128) NOT NULL,
    address VARCHAR(255) NOT NULL,
    fixmedins_code VARCHAR(64) NOT NULL,
    fixmedins_name VARCHAR(128) NOT NULL,
    med_region_code VARCHAR(32) NOT NULL,
    med_region_name VARCHAR(64) NOT NULL,
    status TINYINT NOT NULL DEFAULT 1,
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sys_dept (
    id VARCHAR(64) PRIMARY KEY,
    code VARCHAR(32) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    campus_code VARCHAR(32) NOT NULL,
    dept_category VARCHAR(32) NOT NULL,
    mgmt_dept_code VARCHAR(32) NOT NULL,
    mgmt_dept_name VARCHAR(100) NOT NULL,
    yb_dept_code VARCHAR(32) NOT NULL,
    yb_dept_name VARCHAR(100) NOT NULL,
    bed_count INT NOT NULL DEFAULT 40,
    status TINYINT NOT NULL DEFAULT 1
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sys_med_group (
    id VARCHAR(64) PRIMARY KEY,
    code VARCHAR(32) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    dept_code VARCHAR(32) NOT NULL,
    leader_code VARCHAR(32) NOT NULL,
    leader_name VARCHAR(64) NOT NULL,
    status TINYINT NOT NULL DEFAULT 1
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sys_doctor (
    id VARCHAR(64) PRIMARY KEY,
    code VARCHAR(32) NOT NULL UNIQUE,
    name VARCHAR(64) NOT NULL,
    dept_code VARCHAR(32) NOT NULL,
    med_group_code VARCHAR(32) NOT NULL,
    title VARCHAR(32) NOT NULL,
    doc_type VARCHAR(16) NOT NULL,
    yb_code VARCHAR(64) NOT NULL,
    status TINYINT NOT NULL DEFAULT 1
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sys_role (
    id VARCHAR(64) PRIMARY KEY,
    code VARCHAR(32) NOT NULL UNIQUE,
    name VARCHAR(64) NOT NULL,
    description VARCHAR(255),
    data_scope VARCHAR(32) NOT NULL DEFAULT 'all',
    status TINYINT NOT NULL DEFAULT 1,
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sys_menu (
    id VARCHAR(64) PRIMARY KEY,
    parent_id VARCHAR(64),
    code VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    path VARCHAR(128),
    icon VARCHAR(64),
    menu_type VARCHAR(16) NOT NULL DEFAULT 'menu',
    perm_code VARCHAR(128),
    module_key VARCHAR(32) NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    visible TINYINT NOT NULL DEFAULT 1,
    status TINYINT NOT NULL DEFAULT 1
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sys_role_menu (
    id VARCHAR(64) PRIMARY KEY,
    role_id VARCHAR(64) NOT NULL,
    menu_id VARCHAR(64) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sys_user (
    id VARCHAR(64) PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    real_name VARCHAR(64) NOT NULL,
    role_id VARCHAR(64) NOT NULL,
    role_code VARCHAR(32) NOT NULL,
    dept_code VARCHAR(32),
    doctor_code VARCHAR(32),
    phone VARCHAR(32),
    email VARCHAR(128),
    status TINYINT NOT NULL DEFAULT 1,
    last_login_at VARCHAR(32),
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sys_audit_log (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64),
    username VARCHAR(64),
    module VARCHAR(64) NOT NULL,
    action VARCHAR(64) NOT NULL,
    target_id VARCHAR(64),
    detail_json TEXT,
    ip_addr VARCHAR(64),
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS dict_item (
    id VARCHAR(64) PRIMARY KEY,
    dict_type VARCHAR(64) NOT NULL,
    dict_name VARCHAR(100) NOT NULL,
    item_code VARCHAR(32) NOT NULL,
    item_name VARCHAR(128) NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    extra_json TEXT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS dict_icd10 (
    code VARCHAR(32) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    pinyin VARCHAR(64) NOT NULL,
    cc_level VARCHAR(16) NOT NULL DEFAULT 'NONE',
    mdc_code VARCHAR(16) NOT NULL,
    adrg_hint VARCHAR(16) NOT NULL,
    is_tcm TINYINT NOT NULL DEFAULT 0,
    exclude_codes_json TEXT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS dict_icd9 (
    code VARCHAR(32) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    pinyin VARCHAR(64) NOT NULL,
    is_main_surgery TINYINT NOT NULL DEFAULT 1,
    surgery_level VARCHAR(16) NOT NULL DEFAULT '三级',
    mdc_code VARCHAR(16) NOT NULL,
    adrg_hint VARCHAR(16) NOT NULL,
    related_diag_prefixes_json TEXT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS drg_catalog (
    drg_code VARCHAR(16) PRIMARY KEY,
    drg_name VARCHAR(200) NOT NULL,
    mdc_code VARCHAR(16) NOT NULL,
    mdc_name VARCHAR(128) NOT NULL,
    adrg_code VARCHAR(16) NOT NULL,
    group_type VARCHAR(16) NOT NULL,
    rw DECIMAL(10,4) NOT NULL,
    std_fee DECIMAL(12,2) NOT NULL,
    std_days DECIMAL(6,2) NOT NULL,
    is_base_group TINYINT NOT NULL DEFAULT 0,
    base_price DECIMAL(12,2) NOT NULL DEFAULT 0,
    cc_type VARCHAR(8) NOT NULL DEFAULT '9',
    point_value DECIMAL(10,2) NOT NULL DEFAULT 100,
    low_multiplier DECIMAL(6,2) NOT NULL DEFAULT 0.40,
    high_multiplier DECIMAL(6,2) NOT NULL DEFAULT 2.50
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS local_policy_rule (
    id VARCHAR(64) PRIMARY KEY,
    policy_type VARCHAR(32) NOT NULL,
    code VARCHAR(64) NOT NULL,
    name VARCHAR(160) NOT NULL,
    match_codes_json TEXT NOT NULL,
    extra_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
    reimburse_ratio DECIMAL(6,4) NOT NULL DEFAULT 1.0,
    fixed_price DECIMAL(12,2) NOT NULL DEFAULT 0,
    region_name VARCHAR(64) NOT NULL DEFAULT '上海市',
    enabled TINYINT NOT NULL DEFAULT 1,
    effective_date VARCHAR(32) NOT NULL,
    description TEXT,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS drg_target_config (
    id VARCHAR(64) PRIMARY KEY,
    target_type VARCHAR(16) NOT NULL,
    target_code VARCHAR(32) NOT NULL,
    target_name VARCHAR(128) NOT NULL,
    period VARCHAR(16) NOT NULL,
    target_cmi DECIMAL(8,4) NOT NULL,
    target_surplus DECIMAL(14,2) NOT NULL,
    target_avg_fee DECIMAL(12,2) NOT NULL,
    target_avg_days DECIMAL(6,2) NOT NULL,
    benchmark_cmi DECIMAL(8,4) NOT NULL,
    benchmark_avg_fee DECIMAL(12,2) NOT NULL,
    benchmark_avg_days DECIMAL(6,2) NOT NULL,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS case_record (
    id VARCHAR(64) PRIMARY KEY,
    mdtrt_id VARCHAR(64) NOT NULL,
    setl_id VARCHAR(64) NOT NULL,
    medcasno VARCHAR(40) NOT NULL,
    ipt_otp_no VARCHAR(40) NOT NULL,
    psn_no VARCHAR(40) NOT NULL,
    psn_name VARCHAR(64) NOT NULL,
    gend VARCHAR(4) NOT NULL,
    age INT NOT NULL,
    certno VARCHAR(32) NOT NULL,
    med_type VARCHAR(16) NOT NULL DEFAULT '2101',
    visit_scene VARCHAR(24) NOT NULL DEFAULT 'inpatient',
    case_stage VARCHAR(24) NOT NULL DEFAULT 'discharged',
    campus_code VARCHAR(32) NOT NULL,
    adm_dept_code VARCHAR(32) NOT NULL,
    adm_dept_name VARCHAR(100) NOT NULL,
    dscg_dept_code VARCHAR(32) NOT NULL,
    dscg_dept_name VARCHAR(100) NOT NULL,
    mgmt_dept_code VARCHAR(32) NOT NULL,
    mgmt_dept_name VARCHAR(100) NOT NULL,
    ward_name VARCHAR(64) NOT NULL,
    med_group_code VARCHAR(32) NOT NULL,
    med_group_name VARCHAR(100) NOT NULL,
    doctor_code VARCHAR(32) NOT NULL,
    doctor_name VARCHAR(64) NOT NULL,
    adm_time VARCHAR(32) NOT NULL,
    dscg_time VARCHAR(32),
    act_ipt_days INT NOT NULL DEFAULT 1,
    dscg_way VARCHAR(8) NOT NULL DEFAULT '1',
    adm_way_code VARCHAR(8) NOT NULL DEFAULT '2',
    insutype VARCHAR(16) NOT NULL DEFAULT '310',
    psn_type VARCHAR(16) NOT NULL DEFAULT '11',
    hi_type VARCHAR(8) NOT NULL DEFAULT '1',
    poolarea_no VARCHAR(16) NOT NULL DEFAULT '310000',
    poolarea_name VARCHAR(64) NOT NULL DEFAULT '上海市本级',
    pay_loc VARCHAR(8) NOT NULL DEFAULT '2',
    clr_way VARCHAR(16) NOT NULL DEFAULT '40',
    ownpay_flag VARCHAR(4) NOT NULL DEFAULT '0',
    main_diag_code VARCHAR(32) NOT NULL,
    main_diag_name VARCHAR(255) NOT NULL,
    main_oper_code VARCHAR(32),
    main_oper_name VARCHAR(255),
    clinical_diag_code VARCHAR(32),
    clinical_diag_name VARCHAR(255),
    pre_code_drg_code VARCHAR(16),
    pre_code_drg_name VARCHAR(200),
    pre_code_rw DECIMAL(10,4) DEFAULT 0,
    pre_code_surplus DECIMAL(12,2) DEFAULT 0,
    drg_code VARCHAR(16),
    drg_name VARCHAR(200),
    mdc_code VARCHAR(16),
    group_type VARCHAR(16),
    rw DECIMAL(10,4) NOT NULL DEFAULT 0,
    std_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
    drg_pay_amt DECIMAL(12,2) NOT NULL DEFAULT 0,
    total_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
    surplus_amt DECIMAL(12,2) NOT NULL DEFAULT 0,
    fee_ratio DECIMAL(8,4) NOT NULL DEFAULT 1,
    case_type VARCHAR(24) NOT NULL DEFAULT 'normal',
    drug_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
    consumable_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
    exam_lab_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
    medical_service_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
    nursing_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
    tcm_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
    other_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
    take_home_drug_flag TINYINT NOT NULL DEFAULT 0,
    unreasonable_adm_flag TINYINT NOT NULL DEFAULT 0,
    low_risk_death_flag TINYINT NOT NULL DEFAULT 0,
    readm_31days_flag TINYINT NOT NULL DEFAULT 0,
    prev_case_id VARCHAR(64),
    hemodialysis_flag TINYINT NOT NULL DEFAULT 0,
    year_tag VARCHAR(8) NOT NULL DEFAULT '2026',
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS case_diag (
    id VARCHAR(64) PRIMARY KEY,
    case_id VARCHAR(64) NOT NULL,
    source_doc VARCHAR(16) NOT NULL DEFAULT 'emr',
    inout_diag_type VARCHAR(8) NOT NULL DEFAULT '2',
    diag_type VARCHAR(8) NOT NULL DEFAULT '1',
    is_main TINYINT NOT NULL DEFAULT 0,
    sort_no INT NOT NULL DEFAULT 1,
    diag_code VARCHAR(32) NOT NULL,
    diag_name VARCHAR(255) NOT NULL,
    adm_cond_type VARCHAR(8) NOT NULL DEFAULT '1',
    cc_level VARCHAR(16) NOT NULL DEFAULT 'NONE'
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS case_oper (
    id VARCHAR(64) PRIMARY KEY,
    case_id VARCHAR(64) NOT NULL,
    source_doc VARCHAR(16) NOT NULL DEFAULT 'emr',
    is_main TINYINT NOT NULL DEFAULT 0,
    sort_no INT NOT NULL DEFAULT 1,
    oper_code VARCHAR(32) NOT NULL,
    oper_name VARCHAR(255) NOT NULL,
    oper_date VARCHAR(32),
    anst_way VARCHAR(16) NOT NULL DEFAULT '1',
    oper_dr_name VARCHAR(64),
    oper_level VARCHAR(16) DEFAULT '三级'
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS case_fee_item (
    id VARCHAR(64) PRIMARY KEY,
    case_id VARCHAR(64) NOT NULL,
    feedetl_sn VARCHAR(64) NOT NULL,
    rx_drord_no VARCHAR(64),
    fee_ocur_time VARCHAR(32) NOT NULL,
    list_type VARCHAR(16) NOT NULL,
    med_chrgitm_type VARCHAR(16) NOT NULL,
    fee_category VARCHAR(32) NOT NULL,
    hilist_code VARCHAR(64) NOT NULL,
    hilist_name VARCHAR(200) NOT NULL,
    cnt DECIMAL(10,2) NOT NULL DEFAULT 1,
    pric DECIMAL(12,2) NOT NULL DEFAULT 0,
    det_item_fee_sumamt DECIMAL(12,2) NOT NULL DEFAULT 0,
    ownpay_amt DECIMAL(12,2) NOT NULL DEFAULT 0,
    selfpay_amt DECIMAL(12,2) NOT NULL DEFAULT 0,
    chrg_lv VARCHAR(8) NOT NULL DEFAULT '1',
    bilg_dept_code VARCHAR(32) NOT NULL,
    bilg_dept_name VARCHAR(100) NOT NULL,
    bilg_dr_code VARCHAR(32) NOT NULL,
    bilg_dr_name VARCHAR(64) NOT NULL,
    dscg_tkdrug_flag TINYINT NOT NULL DEFAULT 0,
    ownpay_flag TINYINT NOT NULL DEFAULT 0,
    self_pay_consent_flag TINYINT NOT NULL DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS drg_indicator_template (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    description VARCHAR(255),
    indicators_json TEXT NOT NULL,
    filters_json TEXT,
    created_by VARCHAR(64) NOT NULL,
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS settlement_import_batch (
    id VARCHAR(64) PRIMARY KEY,
    batch_no VARCHAR(64) NOT NULL,
    file_name VARCHAR(200) NOT NULL,
    file_format VARCHAR(16) NOT NULL,
    point_rate DECIMAL(10,4) NOT NULL DEFAULT 100,
    rate_mode VARCHAR(32) NOT NULL DEFAULT 'point_value',
    total_count INT NOT NULL DEFAULT 0,
    success_count INT NOT NULL DEFAULT 0,
    error_count INT NOT NULL DEFAULT 0,
    imported_by VARCHAR(64) NOT NULL,
    imported_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS settlement_import_record (
    id VARCHAR(64) PRIMARY KEY,
    batch_id VARCHAR(64) NOT NULL,
    row_no INT NOT NULL,
    setl_id VARCHAR(64),
    medcasno VARCHAR(40),
    psn_name VARCHAR(64),
    dept_name VARCHAR(100),
    nhsa_drg_code VARCHAR(16),
    nhsa_drg_name VARCHAR(200),
    nhsa_pay_amt DECIMAL(12,2) DEFAULT 0,
    hosp_drg_code VARCHAR(16),
    hosp_pay_amt DECIMAL(12,2) DEFAULT 0,
    diff_amt DECIMAL(12,2) DEFAULT 0,
    import_status VARCHAR(16) NOT NULL DEFAULT 'success',
    error_reason VARCHAR(255),
    reconcile_status VARCHAR(24) NOT NULL DEFAULT 'matched',
    raw_json TEXT,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS settlement_appeal (
    id VARCHAR(64) PRIMARY KEY,
    record_id VARCHAR(64) NOT NULL,
    case_id VARCHAR(64),
    medcasno VARCHAR(40) NOT NULL,
    psn_name VARCHAR(64) NOT NULL,
    dept_name VARCHAR(100),
    doctor_name VARCHAR(64),
    reason TEXT NOT NULL,
    clinical_note TEXT,
    attachments_json TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'submitted',
    ybb_opinion TEXT,
    updated_by VARCHAR(64),
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS qc_rule (
    id VARCHAR(64) PRIMARY KEY,
    rule_code VARCHAR(32) NOT NULL UNIQUE,
    rule_name VARCHAR(160) NOT NULL,
    domain VARCHAR(16) NOT NULL,
    scene VARCHAR(32) NOT NULL,
    category VARCHAR(32) NOT NULL,
    severity VARCHAR(16) NOT NULL,
    impact_grouping TINYINT NOT NULL DEFAULT 0,
    expression_type VARCHAR(64) NOT NULL,
    description TEXT,
    enabled TINYINT NOT NULL DEFAULT 1,
    sort_order INT NOT NULL DEFAULT 0,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS qc_issue (
    id VARCHAR(64) PRIMARY KEY,
    case_id VARCHAR(64) NOT NULL,
    setl_list_id VARCHAR(64),
    domain VARCHAR(16) NOT NULL,
    rule_id VARCHAR(64) NOT NULL,
    rule_code VARCHAR(32) NOT NULL,
    rule_name VARCHAR(160) NOT NULL,
    category VARCHAR(32) NOT NULL,
    severity VARCHAR(16) NOT NULL,
    field_name VARCHAR(64),
    message TEXT NOT NULL,
    suggestion TEXT,
    status VARCHAR(16) NOT NULL DEFAULT 'open',
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS qc_annotation (
    id VARCHAR(64) PRIMARY KEY,
    case_id VARCHAR(64) NOT NULL,
    setl_list_id VARCHAR(64),
    domain VARCHAR(16) NOT NULL,
    preset_type VARCHAR(64),
    content TEXT NOT NULL,
    author_code VARCHAR(32) NOT NULL,
    author_name VARCHAR(64) NOT NULL,
    target_user_code VARCHAR(32),
    target_user_name VARCHAR(64),
    reply_content TEXT,
    replied_at VARCHAR(32),
    accept_status VARCHAR(16) NOT NULL DEFAULT 'pending',
    accept_reason TEXT,
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS qc_annotation_preset (
    id VARCHAR(64) PRIMARY KEY,
    category VARCHAR(64) NOT NULL,
    title VARCHAR(128) NOT NULL,
    template_text TEXT NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    enabled TINYINT NOT NULL DEFAULT 1
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS qc_sample_task (
    id VARCHAR(64) PRIMARY KEY,
    task_no VARCHAR(64) NOT NULL,
    task_name VARCHAR(160) NOT NULL,
    start_date VARCHAR(32),
    end_date VARCHAR(32),
    issue_filter VARCHAR(64),
    sample_ratio INT NOT NULL DEFAULT 10,
    total_cases INT NOT NULL DEFAULT 0,
    checked_cases INT NOT NULL DEFAULT 0,
    reviewers_json TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'in_progress',
    created_by VARCHAR(64) NOT NULL,
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS qc_sample_item (
    id VARCHAR(64) PRIMARY KEY,
    task_id VARCHAR(64) NOT NULL,
    case_id VARCHAR(64) NOT NULL,
    medcasno VARCHAR(40) NOT NULL,
    psn_name VARCHAR(64) NOT NULL,
    dept_name VARCHAR(100) NOT NULL,
    reviewer_code VARCHAR(32) NOT NULL,
    reviewer_name VARCHAR(64) NOT NULL,
    check_status VARCHAR(24) NOT NULL DEFAULT 'pending',
    score INT DEFAULT 100,
    comment TEXT,
    checked_at VARCHAR(32)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS qc_manual_workload (
    id VARCHAR(64) PRIMARY KEY,
    stat_month VARCHAR(16) NOT NULL,
    coder_code VARCHAR(32) NOT NULL,
    coder_name VARCHAR(64) NOT NULL,
    dept_name VARCHAR(100),
    manual_cases INT NOT NULL DEFAULT 0,
    review_hours DECIMAL(8,2) NOT NULL DEFAULT 0,
    remark VARCHAR(255),
    created_by VARCHAR(64) NOT NULL,
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sys_kv_config (
    config_key VARCHAR(64) PRIMARY KEY,
    config_value_json TEXT NOT NULL,
    description VARCHAR(255),
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS setl_list (
    id VARCHAR(64) PRIMARY KEY,
    setl_id VARCHAR(64) NOT NULL UNIQUE,
    case_id VARCHAR(64) NOT NULL,
    medcasno VARCHAR(40) NOT NULL,
    psn_name VARCHAR(64) NOT NULL,
    campus_code VARCHAR(32) NOT NULL,
    dept_code VARCHAR(32) NOT NULL,
    dept_name VARCHAR(100) NOT NULL,
    doctor_code VARCHAR(32) NOT NULL,
    doctor_name VARCHAR(64) NOT NULL,
    drg_code VARCHAR(16),
    drg_name VARCHAR(200),
    rw DECIMAL(10,4) NOT NULL DEFAULT 0,
    total_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
    est_surplus DECIMAL(12,2) NOT NULL DEFAULT 0,
    case_type VARCHAR(24) NOT NULL DEFAULT 'normal',
    clr_way VARCHAR(16) NOT NULL DEFAULT '40',
    is_hemodialysis TINYINT NOT NULL DEFAULT 0,
    is_read TINYINT NOT NULL DEFAULT 0,
    is_doubtful TINYINT NOT NULL DEFAULT 0,
    emr_inconsistent TINYINT NOT NULL DEFAULT 0,
    missing_surgery_flag TINYINT NOT NULL DEFAULT 0,
    missing_surgery_hint VARCHAR(255),
    audit_status VARCHAR(24) NOT NULL DEFAULT 'pending',
    current_node_seq INT NOT NULL DEFAULT 1,
    current_node_name VARCHAR(64) NOT NULL DEFAULT '编码初审',
    assignee_code VARCHAR(32),
    assignee_name VARCHAR(64),
    due_time VARCHAR(32),
    solidified_version INT NOT NULL DEFAULT 0,
    archive_status VARCHAR(24) NOT NULL DEFAULT 'unarchived',
    archived_at VARCHAR(32),
    upload_status VARCHAR(24) NOT NULL DEFAULT 'not_uploaded',
    nhsa_serial_no VARCHAR(64),
    uploaded_at VARCHAR(32),
    upload_fail_reason VARCHAR(255),
    regen_reason VARCHAR(64),
    before_drg_code VARCHAR(16),
    before_rw DECIMAL(10,4) DEFAULT 0,
    before_surplus DECIMAL(12,2) DEFAULT 0,
    adjust_type VARCHAR(64),
    adjust_summary TEXT,
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS setl_list_snapshot (
    id VARCHAR(64) PRIMARY KEY,
    setl_list_id VARCHAR(64) NOT NULL,
    version_no INT NOT NULL,
    node_name VARCHAR(64) NOT NULL,
    operator_name VARCHAR(64) NOT NULL,
    action_type VARCHAR(24) NOT NULL,
    remark TEXT,
    snapshot_json TEXT NOT NULL,
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS setl_workflow_node (
    id VARCHAR(64) PRIMARY KEY,
    seq_no INT NOT NULL,
    node_name VARCHAR(64) NOT NULL,
    role_code VARCHAR(32) NOT NULL,
    assignee_code VARCHAR(32) NOT NULL,
    assignee_name VARCHAR(64) NOT NULL,
    audit_type VARCHAR(24) NOT NULL DEFAULT 'manual',
    sla_hours INT NOT NULL DEFAULT 24,
    timeout_action VARCHAR(24) NOT NULL DEFAULT 'mark_overdue',
    enabled TINYINT NOT NULL DEFAULT 1
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS setl_auto_approve_rule (
    id VARCHAR(64) PRIMARY KEY,
    rule_name VARCHAR(128) NOT NULL,
    max_major_issues INT NOT NULL DEFAULT 0,
    max_general_issues INT NOT NULL DEFAULT 1,
    require_emr_consistent TINYINT NOT NULL DEFAULT 1,
    max_fee_ratio DECIMAL(6,2) NOT NULL DEFAULT 2.0,
    min_fee_ratio DECIMAL(6,2) NOT NULL DEFAULT 0.4,
    enabled TINYINT NOT NULL DEFAULT 1,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS nhsa_upload_config (
    id VARCHAR(64) PRIMARY KEY,
    campus_code VARCHAR(32) NOT NULL UNIQUE,
    campus_name VARCHAR(100) NOT NULL,
    fixmedins_code VARCHAR(64) NOT NULL,
    fixmedins_name VARCHAR(128) NOT NULL,
    med_region_code VARCHAR(32) NOT NULL,
    med_region_name VARCHAR(64) NOT NULL,
    gateway_url VARCHAR(255) NOT NULL,
    encrypt_mode VARCHAR(32) NOT NULL DEFAULT 'SM2_SM4',
    app_key VARCHAR(128) NOT NULL,
    sign_token VARCHAR(128),
    sign_expire_at VARCHAR(32),
    sla_days INT NOT NULL DEFAULT 10,
    enabled TINYINT NOT NULL DEFAULT 1,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS nhsa_upload_log (
    id VARCHAR(64) PRIMARY KEY,
    setl_list_id VARCHAR(64),
    setl_id VARCHAR(64),
    campus_code VARCHAR(32) NOT NULL,
    api_type VARCHAR(24) NOT NULL,
    upload_mode VARCHAR(24) NOT NULL DEFAULT 'manual',
    status VARCHAR(16) NOT NULL,
    nhsa_serial_no VARCHAR(64),
    req_payload_json TEXT,
    resp_payload_json TEXT,
    error_msg VARCHAR(255),
    operator_name VARCHAR(64) NOT NULL,
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS nhsa_upload_ticket (
    id VARCHAR(64) PRIMARY KEY,
    ticket_no VARCHAR(64) NOT NULL,
    setl_list_id VARCHAR(64) NOT NULL,
    setl_id VARCHAR(64) NOT NULL,
    medcasno VARCHAR(40) NOT NULL,
    psn_name VARCHAR(64) NOT NULL,
    issue_type VARCHAR(32) NOT NULL,
    issue_desc TEXT NOT NULL,
    engineer_code VARCHAR(32) NOT NULL,
    engineer_name VARCHAR(64) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'open',
    resolution_note TEXT,
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS audit_rule (
    id VARCHAR(64) PRIMARY KEY,
    rule_code VARCHAR(32) NOT NULL UNIQUE,
    rule_name VARCHAR(160) NOT NULL,
    category VARCHAR(32) NOT NULL,
    alert_level VARCHAR(16) NOT NULL DEFAULT 'yellow',
    sev_deg VARCHAR(8) NOT NULL DEFAULT '2',
    force_block TINYINT NOT NULL DEFAULT 0,
    scene_outpatient TINYINT NOT NULL DEFAULT 1,
    scene_inpatient TINYINT NOT NULL DEFAULT 1,
    scene_nurse TINYINT NOT NULL DEFAULT 0,
    scene_discharge TINYINT NOT NULL DEFAULT 1,
    trigger_stage VARCHAR(24) NOT NULL DEFAULT 'single_item',
    joint_items_json TEXT,
    target_item_keywords_json TEXT,
    dept_whitelist_json TEXT,
    doctor_whitelist_json TEXT,
    source_type VARCHAR(24) NOT NULL DEFAULT 'system',
    description TEXT,
    appeal_guide TEXT,
    enabled TINYINT NOT NULL DEFAULT 1,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS audit_rule_log (
    id VARCHAR(64) PRIMARY KEY,
    rule_id VARCHAR(64) NOT NULL,
    rule_code VARCHAR(32) NOT NULL,
    rule_name VARCHAR(160) NOT NULL,
    action VARCHAR(32) NOT NULL,
    before_json TEXT,
    after_json TEXT,
    operator_name VARCHAR(64) NOT NULL,
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS audit_violation (
    id VARCHAR(64) PRIMARY KEY,
    case_id VARCHAR(64),
    medcasno VARCHAR(40),
    psn_name VARCHAR(64) NOT NULL,
    visit_type VARCHAR(16) NOT NULL DEFAULT 'inpatient',
    scene VARCHAR(32) NOT NULL,
    poolarea_name VARCHAR(64) NOT NULL DEFAULT '上海市本级',
    dept_code VARCHAR(32) NOT NULL,
    dept_name VARCHAR(100) NOT NULL,
    doctor_code VARCHAR(32) NOT NULL,
    doctor_name VARCHAR(64) NOT NULL,
    drg_code VARCHAR(16),
    drg_name VARCHAR(200),
    rule_id VARCHAR(64) NOT NULL,
    rule_code VARCHAR(32) NOT NULL,
    rule_name VARCHAR(160) NOT NULL,
    rule_category VARCHAR(32) NOT NULL,
    alert_level VARCHAR(16) NOT NULL,
    sev_deg VARCHAR(8) NOT NULL,
    item_code VARCHAR(64),
    item_name VARCHAR(200),
    joint_items_json TEXT,
    violation_amt DECIMAL(12,2) NOT NULL DEFAULT 0,
    deduction_amt DECIMAL(12,2) NOT NULL DEFAULT 0,
    is_blocked TINYINT NOT NULL DEFAULT 0,
    override_reason TEXT,
    self_pay_choice VARCHAR(16) NOT NULL DEFAULT 'yb',
    self_pay_consent_no VARCHAR(64),
    compliance_action VARCHAR(32) NOT NULL DEFAULT 'overridden',
    review_status VARCHAR(24) NOT NULL DEFAULT 'pending',
    fee_ocur_time VARCHAR(32) NOT NULL,
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS violation_bill (
    id VARCHAR(64) PRIMARY KEY,
    bill_no VARCHAR(64) NOT NULL,
    bill_source VARCHAR(32) NOT NULL,
    batch_no VARCHAR(64),
    case_id VARCHAR(64),
    medcasno VARCHAR(40),
    psn_name VARCHAR(64),
    dept_code VARCHAR(32),
    dept_name VARCHAR(100),
    doctor_code VARCHAR(32),
    doctor_name VARCHAR(64),
    rule_code VARCHAR(32),
    rule_name VARCHAR(160),
    item_name VARCHAR(200),
    violation_time VARCHAR(32),
    suspected_cnt INT NOT NULL DEFAULT 1,
    suspected_amt DECIMAL(12,2) NOT NULL DEFAULT 0,
    deduction_amt DECIMAL(12,2) NOT NULL DEFAULT 0,
    import_status VARCHAR(16) NOT NULL DEFAULT 'success',
    error_reason VARCHAR(255),
    dispatch_status VARCHAR(24) NOT NULL DEFAULT 'undispatched',
    handler_name VARCHAR(64),
    operator_name VARCHAR(64),
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS violation_appeal (
    id VARCHAR(64) PRIMARY KEY,
    bill_id VARCHAR(64) NOT NULL,
    case_id VARCHAR(64),
    medcasno VARCHAR(40),
    psn_name VARCHAR(64),
    doctor_code VARCHAR(32),
    doctor_name VARCHAR(64),
    appeal_focus TEXT,
    appeal_advice TEXT,
    appeal_content TEXT NOT NULL,
    attachments_json TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'submitted',
    ybb_comment TEXT,
    reviewed_by VARCHAR(64),
    created_at VARCHAR(32) NOT NULL,
    updated_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS self_check_policy (
    id VARCHAR(64) PRIMARY KEY,
    policy_no VARCHAR(64) NOT NULL,
    title VARCHAR(200) NOT NULL,
    policy_type VARCHAR(24) NOT NULL,
    province VARCHAR(32) NOT NULL,
    focus_domain VARCHAR(32) NOT NULL,
    issue_date VARCHAR(32) NOT NULL,
    content TEXT NOT NULL,
    converted_rule_id VARCHAR(64),
    adopted_self_check TINYINT NOT NULL DEFAULT 0,
    adopted_daily_audit TINYINT NOT NULL DEFAULT 0,
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS self_check_plan (
    id VARCHAR(64) PRIMARY KEY,
    plan_name VARCHAR(160) NOT NULL,
    policy_ids_json TEXT,
    rule_ids_json TEXT,
    start_date VARCHAR(32),
    end_date VARCHAR(32),
    dept_scope_json TEXT,
    auto_schedule TINYINT NOT NULL DEFAULT 0,
    status VARCHAR(24) NOT NULL DEFAULT 'draft',
    last_run_at VARCHAR(32),
    found_count INT NOT NULL DEFAULT 0,
    found_amt DECIMAL(14,2) NOT NULL DEFAULT 0,
    created_by VARCHAR(64) NOT NULL,
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS self_check_result (
    id VARCHAR(64) PRIMARY KEY,
    plan_id VARCHAR(64) NOT NULL,
    case_id VARCHAR(64) NOT NULL,
    medcasno VARCHAR(40) NOT NULL,
    psn_name VARCHAR(64) NOT NULL,
    dept_code VARCHAR(32) NOT NULL,
    dept_name VARCHAR(100) NOT NULL,
    doctor_code VARCHAR(32) NOT NULL,
    doctor_name VARCHAR(64) NOT NULL,
    rule_code VARCHAR(32) NOT NULL,
    rule_name VARCHAR(160) NOT NULL,
    focus_domain VARCHAR(32) NOT NULL,
    item_name VARCHAR(200),
    violation_amt DECIMAL(12,2) NOT NULL DEFAULT 0,
    dispatch_status VARCHAR(24) NOT NULL DEFAULT 'pending',
    doctor_feedback TEXT,
    feedback_at VARCHAR(32),
    created_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 核心业务查询索引
CREATE INDEX idx_case_dept ON case_record (dscg_dept_code);
CREATE INDEX idx_case_drg ON case_record (drg_code);
CREATE INDEX idx_case_stage ON case_record (case_stage);
CREATE INDEX idx_case_year ON case_record (year_tag);
CREATE INDEX idx_case_diag_case ON case_diag (case_id, source_doc);
CREATE INDEX idx_case_oper_case ON case_oper (case_id, source_doc);
CREATE INDEX idx_case_fee_case ON case_fee_item (case_id);
CREATE INDEX idx_qc_issue_case ON qc_issue (case_id, domain);
CREATE INDEX idx_setl_list_status ON setl_list (audit_status, upload_status);
CREATE INDEX idx_audit_viol_dept ON audit_violation (dept_code, visit_type);
CREATE INDEX idx_viol_bill_src ON violation_bill (bill_source, dispatch_status);
CREATE INDEX idx_sc_res_plan ON self_check_result (plan_id);

SET FOREIGN_KEY_CHECKS = 1;
