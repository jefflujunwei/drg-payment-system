import crypto from 'crypto';
import { v4 as uuid } from 'uuid';
import { getDb, toJson, nowStr } from '../db/adapter';

function generateEncryptedSign(payload: string, appKey: string, mode: string): string {
  const digest = crypto.createHmac('sha256', appKey).update(payload).digest('hex');
  return `${mode}:${digest.slice(0, 32).toUpperCase()}`;
}

export async function nhsaSignIn(campusCode: string, operatorName: string) {
  const db = getDb();
  const cfg = await db.queryOne<any>('SELECT * FROM nhsa_upload_config WHERE campus_code = ?', [campusCode]);
  if (!cfg) {
    throw new Error(`未找到院区 ${campusCode} 的医保上报配置`);
  }
  const now = nowStr();
  const expireAt = nowStr(new Date(Date.now() + 8 * 3600 * 1000));
  const reqPayload = {
    infno: '9001',
    msgid: `MSG${Date.now()}`,
    fixmedins_code: cfg.fixmedins_code,
    fixmedins_name: cfg.fixmedins_name,
    mdtrtarea_admvs: cfg.med_region_code,
    encrypt_mode: cfg.encrypt_mode,
    sign_time: now,
  };
  const signature = generateEncryptedSign(JSON.stringify(reqPayload), cfg.app_key, cfg.encrypt_mode);
  const signToken = `NHSA_${campusCode}_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const respPayload = {
    infcode: 0,
    err_msg: null,
    output: {
      sign_no: signToken,
      sign_time: now,
      expire_at: expireAt,
      signature,
    },
  };

  await db.execute(
    'UPDATE nhsa_upload_config SET sign_token = ?, sign_expire_at = ?, updated_at = ? WHERE campus_code = ?',
    [signToken, expireAt, now, campusCode]
  );

  const logId = `NUL_${uuid().slice(0, 8).toUpperCase()}`;
  await db.execute(
    `INSERT INTO nhsa_upload_log (id,setl_list_id,setl_id,campus_code,api_type,upload_mode,status,nhsa_serial_no,req_payload_json,resp_payload_json,error_msg,operator_name,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [logId, null, null, campusCode, 'sign_in', 'manual', 'success', signToken, toJson({ ...reqPayload, signature }), toJson(respPayload), null, operatorName, now]
  );

  return {
    campusCode,
    fixmedinsCode: cfg.fixmedins_code,
    fixmedinsName: cfg.fixmedins_name,
    medRegionCode: cfg.med_region_code,
    encryptMode: cfg.encrypt_mode,
    signToken,
    expireAt,
    signature,
    logId,
  };
}

export async function nhsaUploadSetlList(
  setlListId: string,
  uploadMode: 'manual' | 'batch' | 'auto' | 'retry',
  operatorName: string,
  forceFail = false
) {
  const db = getDb();
  const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [setlListId]);
  if (!sl) throw new Error(`结算清单 ${setlListId} 不存在`);

  const cfg = await db.queryOne<any>('SELECT * FROM nhsa_upload_config WHERE campus_code = ?', [sl.campus_code]);
  if (!cfg) throw new Error(`院区 ${sl.campus_code} 尚未配置上报参数`);

  const now = nowStr();
  let signToken = cfg.sign_token;
  if (!signToken) {
    const signed = await nhsaSignIn(sl.campus_code, operatorName);
    signToken = signed.signToken;
  }

  const diags = await db.query<any>('SELECT diag_code, diag_name, is_main FROM case_diag WHERE case_id = ? AND source_doc = ?', [sl.case_id, 'setl']);
  const opers = await db.query<any>('SELECT oper_code, oper_name, is_main FROM case_oper WHERE case_id = ? AND source_doc = ?', [sl.case_id, 'setl']);

  const reqPayload = {
    infno: '4101A',
    sign_no: signToken,
    fixmedins_code: cfg.fixmedins_code,
    fixmedins_name: cfg.fixmedins_name,
    mdtrtarea_admvs: cfg.med_region_code,
    setl_id: sl.setl_id,
    medcasno: sl.medcasno,
    psn_name: sl.psn_name,
    drg_code: sl.drg_code,
    total_fee: sl.total_fee,
    diseinfo: diags,
    oprninfo: opers,
  };
  const signature = generateEncryptedSign(JSON.stringify(reqPayload), cfg.app_key, cfg.encrypt_mode);

  // Determine success or realistic failure
  let failReason: string | null = null;
  if (forceFail) {
    failReason = '医保局端校验不通过：医疗收费电子票据号与结算流水不匹配(ERR_4101_BILL)';
  } else if (!sl.drg_code) {
    failReason = '医保局端校验不通过：缺少有效DRG分组编码及主诊断信息(ERR_4101_DIAG)';
  }

  const status = failReason ? 'failed' : 'success';
  const serialNo = failReason ? null : `SHYB${now.replace(/[- :]/g, '').slice(0, 12)}${Math.floor(100 + Math.random() * 899)}`;
  const respPayload = failReason
    ? { infcode: -1, err_msg: failReason, output: null }
    : { infcode: 0, err_msg: null, output: { setl_list_id: serialNo, stas: '1', msg: '医保基金结算清单接收成功' } };

  await db.execute(
    'UPDATE setl_list SET upload_status = ?, nhsa_serial_no = ?, uploaded_at = ?, upload_fail_reason = ?, updated_at = ? WHERE id = ?',
    [status === 'success' ? 'uploaded' : 'failed', serialNo, status === 'success' ? now : sl.uploaded_at, failReason, now, setlListId]
  );

  const logId = `NUL_${uuid().slice(0, 8).toUpperCase()}`;
  await db.execute(
    `INSERT INTO nhsa_upload_log (id,setl_list_id,setl_id,campus_code,api_type,upload_mode,status,nhsa_serial_no,req_payload_json,resp_payload_json,error_msg,operator_name,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [logId, setlListId, sl.setl_id, sl.campus_code, 'upload', uploadMode, status, serialNo, toJson({ ...reqPayload, signature }), toJson(respPayload), failReason, operatorName, now]
  );

  // Auto-create ticket & assign to engineer on failure (Item 66: 问题自动识别与任务分派)
  let createdTicketId: string | null = null;
  if (failReason) {
    const existingOpen = await db.queryOne<any>(
      "SELECT id FROM nhsa_upload_ticket WHERE setl_list_id = ? AND status IN ('open','in_progress')",
      [setlListId]
    );
    if (!existingOpen) {
      createdTicketId = `TKT_${uuid().slice(0, 8).toUpperCase()}`;
      await db.execute(
        `INSERT INTO nhsa_upload_ticket (id,ticket_no,setl_list_id,setl_id,medcasno,psn_name,issue_type,issue_desc,engineer_code,engineer_name,status,resolution_note,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [createdTicketId, `UTK${Date.now().toString().slice(-8)}`, setlListId, sl.setl_id, sl.medcasno, sl.psn_name, 'code_invalid', failReason, 'engineer_wang', '万达驻场王工程师', 'open', null, now, now]
      );
    }
  } else {
    // Auto-resolve any open ticket on retry success
    await db.execute(
      "UPDATE nhsa_upload_ticket SET status = 'resolved', resolution_note = '重新上报成功，局端已返回有效流水号', updated_at = ? WHERE setl_list_id = ? AND status IN ('open','in_progress')",
      [now, setlListId]
    );
  }

  return {
    setlListId,
    setlId: sl.setl_id,
    status,
    nhsaSerialNo: serialNo,
    failReason,
    logId,
    createdTicketId,
    response: respPayload,
  };
}

export async function nhsaUpdateSetlStatus(
  setlListId: string,
  action: 'submit' | 'revoke',
  operatorName: string
) {
  const db = getDb();
  const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [setlListId]);
  if (!sl) throw new Error(`结算清单 ${setlListId} 不存在`);
  const cfg = await db.queryOne<any>('SELECT * FROM nhsa_upload_config WHERE campus_code = ?', [sl.campus_code]);
  const now = nowStr();

  const newStatus = action === 'revoke' ? 'revoked' : 'uploaded';
  const reqPayload = {
    infno: '4102',
    fixmedins_code: cfg?.fixmedins_code || 'H31011000018',
    setl_id: sl.setl_id,
    setl_list_id: sl.nhsa_serial_no,
    stas_type: action === 'revoke' ? '0' : '1',
  };
  const respPayload = {
    infcode: 0,
    err_msg: null,
    output: { setl_id: sl.setl_id, new_status: newStatus, updated_at: now },
  };

  await db.execute('UPDATE setl_list SET upload_status = ?, updated_at = ? WHERE id = ?', [newStatus, now, setlListId]);
  const logId = `NUL_${uuid().slice(0, 8).toUpperCase()}`;
  await db.execute(
    `INSERT INTO nhsa_upload_log (id,setl_list_id,setl_id,campus_code,api_type,upload_mode,status,nhsa_serial_no,req_payload_json,resp_payload_json,error_msg,operator_name,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [logId, setlListId, sl.setl_id, sl.campus_code, action === 'revoke' ? 'revoke' : 'update_status', 'manual', 'success', sl.nhsa_serial_no, toJson(reqPayload), toJson(respPayload), null, operatorName, now]
  );

  return { setlListId, setlId: sl.setl_id, uploadStatus: newStatus, logId, response: respPayload };
}

export async function nhsaQuerySetlResult(setlListId: string, operatorName: string) {
  const db = getDb();
  const sl = await db.queryOne<any>('SELECT * FROM setl_list WHERE id = ?', [setlListId]);
  if (!sl) throw new Error(`结算清单 ${setlListId} 不存在`);
  const cfg = await db.queryOne<any>('SELECT * FROM nhsa_upload_config WHERE campus_code = ?', [sl.campus_code]);
  const now = nowStr();

  const reqPayload = {
    infno: '4103',
    fixmedins_code: cfg?.fixmedins_code || 'H31011000018',
    setl_id: sl.setl_id,
    medcasno: sl.medcasno,
  };
  const respPayload = {
    infcode: 0,
    err_msg: null,
    output: {
      setl_id: sl.setl_id,
      nhsa_serial_no: sl.nhsa_serial_no || '尚未生成',
      upload_status: sl.upload_status,
      nhsa_audit_result: sl.upload_status === 'uploaded' ? '医保局已受理并纳入月度DRG分组结算' : sl.upload_status === 'failed' ? `校验退回：${sl.upload_fail_reason}` : '暂未提交至局端',
      nhsa_drg_code: sl.drg_code,
      query_time: now,
    },
  };

  const logId = `NUL_${uuid().slice(0, 8).toUpperCase()}`;
  await db.execute(
    `INSERT INTO nhsa_upload_log (id,setl_list_id,setl_id,campus_code,api_type,upload_mode,status,nhsa_serial_no,req_payload_json,resp_payload_json,error_msg,operator_name,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [logId, setlListId, sl.setl_id, sl.campus_code, 'query', 'manual', 'success', sl.nhsa_serial_no, toJson(reqPayload), toJson(respPayload), null, operatorName, now]
  );

  return { setlListId, logId, result: respPayload.output };
}
