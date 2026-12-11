import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { XMLParser } from 'fast-xml-parser';
import { env } from '../config/env';

export interface ExcelColumnDef {
  header: string;
  key: string;
  width?: number;
}

export async function generateExcelBuffer(
  sheetName: string,
  columns: ExcelColumnDef[],
  rows: Record<string, any>[]
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DRG支付管理系统 V1.0';
  wb.created = new Date();
  const ws = wb.addWorksheet(sheetName.slice(0, 31));

  ws.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width || 18,
  }));

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D5BBF' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
  headerRow.height = 24;

  for (const r of rows) {
    ws.addRow(r);
  }

  const arrayBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}

export interface ParsedRow {
  rowNo: number;
  data: Record<string, any>;
}

export async function parseTabularOrXmlFile(buffer: Buffer, fileName: string): Promise<{ format: 'xlsx' | 'xml' | 'csv'; rows: ParsedRow[] }> {
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.xml')) {
    const parser = new XMLParser({ ignoreAttributes: false, trimValues: true });
    const parsed = parser.parse(buffer.toString('utf8'));
    const findArray = (obj: any): any[] => {
      if (!obj || typeof obj !== 'object') return [];
      if (Array.isArray(obj)) return obj;
      for (const k of Object.keys(obj)) {
        const res = findArray(obj[k]);
        if (res.length > 0) return res;
      }
      return [];
    };
    const items = findArray(parsed);
    return {
      format: 'xml',
      rows: items.map((d, idx) => ({ rowNo: idx + 1, data: d })),
    };
  }

  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) return { format: 'csv', rows: [] };
    const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
    const rows: ParsedRow[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const obj: Record<string, any> = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] ?? '';
      });
      rows.push({ rowNo: i + 1, data: obj });
    }
    return { format: 'csv', rows };
  }

  // Default: Excel (.xlsx)
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);
  const ws = wb.worksheets[0];
  if (!ws) return { format: 'xlsx', rows: [] };

  const headers: string[] = [];
  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    headers[colNumber] = String(cell.text || cell.value || '').trim();
  });

  const rows: ParsedRow[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const obj: Record<string, any> = {};
    let hasValue = false;
    row.eachCell((cell, colNumber) => {
      const h = headers[colNumber];
      if (h) {
        const val = cell.text !== undefined && cell.text !== '' ? cell.text : cell.value;
        obj[h] = val ?? '';
        if (String(val ?? '').trim() !== '') hasValue = true;
      }
    });
    if (hasValue) rows.push({ rowNo: rowNumber, data: obj });
  });

  return { format: 'xlsx', rows };
}

function findChineseFontPath(): string | null {
  const candidates = [
    path.join(env.fontsDir, 'NotoSansSC-Regular.ttf'),
    path.join(env.fontsDir, 'simhei.ttf'),
    'C:\\Windows\\Fonts\\simhei.ttf',
    'C:\\Windows\\Fonts\\STXIHEI.TTF',
    'C:\\Windows\\Fonts\\simkai.ttf',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
    '/usr/share/fonts/truetype/noto/NotoSansSC-Regular.ttf',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export async function generateSetlListPdfBuffer(
  detail: {
    setlList: any;
    caseRecord: any;
    campus: any;
    diags: any[];
    opers: any[];
    fees: any[];
  },
  template: 'default' | 'compact' = 'default'
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const isCompact = template === 'compact';
    const doc = new PDFDocument({
      size: 'A4',
      margin: isCompact ? 24 : 40,
      info: {
        Title: `医疗保障基金结算清单-${detail.setlList.medcasno}`,
        Author: '海军军医大学第三附属医院 DRG支付管理系统',
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const fontPath = findChineseFontPath();
    if (fontPath) {
      doc.registerFont('CJK', fontPath);
      doc.font('CJK');
    }

    const sl = detail.setlList;
    const c = detail.caseRecord || {};
    const titleSize = isCompact ? 13 : 16;
    const h2Size = isCompact ? 9.5 : 11;
    const bodySize = isCompact ? 8 : 9.5;
    const lineGap = isCompact ? 2 : 5;

    // Header
    doc.fontSize(titleSize).text('医疗保障基金结算清单', { align: 'center' });
    doc.moveDown(0.2);
    doc
      .fontSize(bodySize)
      .text(
        `定点医疗机构：${detail.campus?.fixmedins_name || '中国人民解放军海军军医大学第三附属医院'}    机构编码：${detail.campus?.fixmedins_code || 'H31011000018'}    模板：${isCompact ? '紧凑模板' : '默认标准模板'}`,
        { align: 'center' }
      );
    doc.moveDown(0.4);

    // Draw divider
    const drawDivider = () => {
      doc.moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke('#1D5BBF');
      doc.moveDown(0.35);
    };

    drawDivider();

    // Section 1: Basic Info
    doc.fontSize(h2Size).fillColor('#1D5BBF').text('一、患者与住院基本信息');
    doc.fillColor('#222222').fontSize(bodySize);
    doc.text(
      `清单流水号：${sl.setl_id}    病案号：${sl.medcasno}    住院号：${c.ipt_otp_no || '-'}    医保局回执号：${sl.nhsa_serial_no || '未上报'}`,
      { lineGap }
    );
    doc.text(
      `患者姓名：${sl.psn_name}    性别：${c.gend === '1' ? '男' : '女'}    年龄：${c.age || '-'}岁    险种类型：${c.insutype === '310' ? '职工医保' : c.insutype === '390' ? '城乡居民医保' : '公务员补助'}    统筹区：${c.poolarea_name || '上海市本级'}`,
      { lineGap }
    );
    doc.text(
      `入院科室：${c.adm_dept_name || sl.dept_name}    出院科室：${sl.dept_name}    主诊医师：${sl.doctor_name}    住院天数：${c.act_ipt_days || '-'}天`,
      { lineGap }
    );
    doc.text(
      `入院时间：${c.adm_time || '-'}    出院时间：${c.dscg_time || '-'}    结算方式：${sl.clr_way === '40' ? 'DRG病组支付' : sl.clr_way === '3' ? '按床日结算' : '中医优势病种'}`,
      { lineGap }
    );
    doc.moveDown(0.4);

    // Section 2: DRG Grouping & Payment
    doc.fontSize(h2Size).fillColor('#1D5BBF').text('二、DRG 分组与结算汇总');
    doc.fillColor('#222222').fontSize(bodySize);
    doc.text(
      `DRG病组编码：${sl.drg_code || '未入组'}    病组名称：${sl.drg_name || '-'}    权重(RW)：${sl.rw}    审核状态：${sl.audit_status}    上报状态：${sl.upload_status}`,
      { lineGap }
    );
    doc.text(
      `住院总费用：¥${Number(sl.total_fee || 0).toFixed(2)}    DRG支付标准：¥${Number(c.std_fee || 0).toFixed(2)}    预计结余/超支：¥${Number(sl.est_surplus || 0).toFixed(2)}`,
      { lineGap }
    );
    doc.moveDown(0.4);

    // Section 3: Diagnoses
    doc.fontSize(h2Size).fillColor('#1D5BBF').text('三、疾病诊断信息（医保版 ICD-10）');
    doc.fillColor('#222222').fontSize(bodySize);
    for (const d of detail.diags) {
      doc.text(
        `  [${Number(d.is_main) === 1 ? '主要诊断' : '其他诊断'}] ${d.diag_code}  ${d.diag_name}   (CC/MCC级别: ${d.cc_level || 'NONE'})`,
        { lineGap: isCompact ? 1 : 3 }
      );
    }
    doc.moveDown(0.4);

    // Section 4: Operations
    doc.fontSize(h2Size).fillColor('#1D5BBF').text('四、手术及操作信息（医保版 ICD-9-CM-3）');
    doc.fillColor('#222222').fontSize(bodySize);
    if (detail.opers.length === 0) {
      doc.text('  无手术及操作记录', { lineGap });
    } else {
      for (const o of detail.opers) {
        doc.text(
          `  [${Number(o.is_main) === 1 ? '主要手术' : '其他手术'}] ${o.oper_code}  ${o.oper_name}   日期：${o.oper_date || '-'}   术者：${o.oper_dr_name || sl.doctor_name}`,
          { lineGap: isCompact ? 1 : 3 }
        );
      }
    }
    doc.moveDown(0.4);

    // Section 5: Fee Summary & Items
    doc.fontSize(h2Size).fillColor('#1D5BBF').text('五、医疗收费结构与明细');
    doc.fillColor('#222222').fontSize(bodySize);
    doc.text(
      `药品费：¥${Number(c.drug_fee || 0).toFixed(2)}   耗材费：¥${Number(c.consumable_fee || 0).toFixed(2)}   检查检验费：¥${Number(c.exam_lab_fee || 0).toFixed(2)}   医疗服务费：¥${Number(c.medical_service_fee || 0).toFixed(2)}   护理费：¥${Number(c.nursing_fee || 0).toFixed(2)}`,
      { lineGap }
    );
    const maxItems = isCompact ? 6 : 16;
    for (const f of detail.fees.slice(0, maxItems)) {
      doc.text(
        `  • ${f.hilist_code} ${f.hilist_name} | 数量:${f.cnt} | 单价:¥${Number(f.pric).toFixed(2)} | 金额:¥${Number(f.det_item_fee_sumamt).toFixed(2)} | 开单科室:${f.bilg_dept_name}`,
        { lineGap: isCompact ? 1 : 2 }
      );
    }

    doc.moveDown(0.6);
    drawDivider();
    doc
      .fontSize(isCompact ? 7.5 : 8.5)
      .fillColor('#666666')
      .text(`打印生成时间：${new Date().toISOString().slice(0, 19).replace('T', ' ')}    系统版本：疾病诊断相关分组（DRG）支付管理系统 V1.0`, {
        align: 'right',
      });

    doc.end();
  });
}

export async function generateSelfCheckReportPdfBuffer(stats: {
  planName: string;
  totalFound: number;
  totalAmt: number;
  byDomain: Array<{ focus_domain: string; cnt: number; amt: number }>;
  byDept: Array<{ dept_name: string; cnt: number; amt: number }>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const fontPath = findChineseFontPath();
    if (fontPath) {
      doc.registerFont('CJK', fontPath);
      doc.font('CJK');
    }

    doc.fontSize(16).text('医院医保基金自查自纠统计分析报告', { align: 'center' });
    doc.moveDown(0.4);
    doc.fontSize(10).text(`方案名称：${stats.planName}`);
    doc.text(`检出疑点病例数：${stats.totalFound} 例    涉及金额合计：¥${stats.totalAmt.toFixed(2)}`);
    doc.moveDown(0.6);

    doc.fontSize(12).fillColor('#1D5BBF').text('一、按飞检重点领域分布');
    doc.fillColor('#222222').fontSize(10);
    for (const d of stats.byDomain) {
      doc.text(`  • ${d.focus_domain}：${d.cnt} 例，涉及金额 ¥${Number(d.amt).toFixed(2)}`);
    }
    doc.moveDown(0.5);

    doc.fontSize(12).fillColor('#1D5BBF').text('二、按临床科室违规分布');
    doc.fillColor('#222222').fontSize(10);
    for (const d of stats.byDept) {
      doc.text(`  • ${d.dept_name}：${d.cnt} 例，涉及金额 ¥${Number(d.amt).toFixed(2)}`);
    }

    doc.end();
  });
}
