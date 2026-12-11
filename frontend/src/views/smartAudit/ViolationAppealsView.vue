<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>违规申诉反馈与扣款管理</h2>
        <p>支持省本级/省异地/市本级违规单导入及失败修正、人工录入纸质扣款单、分发科室医生、申诉辅助建议与图片/Word上传、医保办审核下载及扣款台账</p>
      </div>
      <div class="page-header-actions">
        <el-button size="small" plain @click="downloadFile('/api/smart-audit/bills/template', '医保违规单导入模板.xlsx')">下载违规单模板</el-button>
        <el-button size="small" type="primary" plain @click="manualDialog = true">+ 人工录入纸质扣款单</el-button>
      </div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="tab">
        <!-- Tab 1: 违规单导入与申诉分发 (Items 78–82) -->
        <el-tab-pane label="违规单导入、分发与申诉审核" name="bills">
          <div class="filter-bar">
            <el-select v-model="importSource" size="small" style="width: 120px">
              <el-option label="省本级" value="provincial" />
              <el-option label="省异地" value="provincial_remote" />
              <el-option label="市本级" value="municipal" />
            </el-select>
            <el-upload :show-file-list="false" :http-request="handleBillUpload" accept=".xlsx,.csv">
              <el-button type="primary" size="small">导入医保局违规单</el-button>
            </el-upload>
            <el-button type="success" size="small" :disabled="selectedIds.length === 0" @click="dispatchBills">分发至科室/医生 ({{ selectedIds.length }})</el-button>
            <el-select v-model="sourceFilter" size="small" style="width: 130px" @change="loadAll">
              <el-option label="全部来源" value="all" />
              <el-option label="省本级" value="provincial" />
              <el-option label="省异地" value="provincial_remote" />
              <el-option label="市本级" value="municipal" />
              <el-option label="纸质人工录入" value="manual_paper" />
            </el-select>
          </div>

          <el-table :data="bills" border size="small" @selection-change="(rows: any[]) => (selectedIds = rows.map((r) => r.id))">
            <el-table-column type="selection" width="42" />
            <el-table-column prop="bill_no" label="违规单号" width="125" />
            <el-table-column label="违规单类型" width="105">
              <template #default="{ row }">{{ srcLabel(row.bill_source) }}</template>
            </el-table-column>
            <el-table-column prop="medcasno" label="病案号" width="115" />
            <el-table-column prop="psn_name" label="患者姓名" width="85" />
            <el-table-column prop="dept_name" label="科室" width="115" />
            <el-table-column prop="doctor_name" label="责任医生" width="85" />
            <el-table-column prop="rule_name" label="违规规则" min-width="180" show-overflow-tooltip />
            <el-table-column prop="suspected_amt" label="疑点金额" width="90" />
            <el-table-column label="状态" width="115">
              <template #default="{ row }">
                <el-tag v-if="row.import_status === 'error'" size="small" type="danger">导入失败</el-tag>
                <el-tag v-else size="small" :type="row.dispatch_status === 'ybb_approved' ? 'success' : row.dispatch_status === 'deducted' ? 'danger' : 'warning'">
                  {{ dispLabel(row.dispatch_status) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="210" fixed="right">
              <template #default="{ row }">
                <el-button v-if="row.import_status === 'error'" link type="warning" size="small" @click="fixErrBill(row)">手动修正</el-button>
                <el-button v-if="row.dispatch_status === 'dispatched' || row.dispatch_status === 'undispatched'" link type="primary" size="small" @click="openAppealModal(row)">医生填写申诉</el-button>
                <el-button v-if="row.appeal" link type="success" size="small" @click="openReviewModal(row)">医保办审核</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- Tab 2: 扣款管理台账 (Item 83) -->
        <el-tab-pane label="单据扣款管理" name="deductions">
          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">违规单扣款总额</div><div class="kpi-value red">¥{{ deducts.totalBillDeductAmt ?? 0 }}</div></div>
            <div class="kpi-card"><div class="kpi-label">人工审核扣款总额</div><div class="kpi-value red">¥{{ deducts.totalAuditDeductAmt ?? 0 }}</div></div>
            <div class="kpi-card"><div class="kpi-label">违规单扣款笔数</div><div class="kpi-value">{{ deducts.billDeducts?.length ?? 0 }}</div></div>
          </div>
          <el-table :data="deducts.billDeducts" border size="small">
            <el-table-column prop="bill_no" label="扣款单号" width="130" />
            <el-table-column prop="medcasno" label="病案号" width="115" />
            <el-table-column prop="psn_name" label="患者姓名" width="90" />
            <el-table-column prop="dept_name" label="科室" width="120" />
            <el-table-column prop="rule_name" label="违规原因" min-width="200" />
            <el-table-column prop="suspected_cnt" label="认定疑点数" width="95" />
            <el-table-column prop="deduction_amt" label="认定扣款金额(元)" width="130" />
            <el-table-column prop="handler_name" label="经办人" width="105" />
            <el-table-column prop="operator_name" label="操作人" width="95" />
            <el-table-column prop="updated_at" label="操作时间" width="155" />
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- Manual Paper Deduction Bill Dialog (Item 79) -->
    <el-dialog v-model="manualDialog" title="医保办人工录入纸质扣款单据" width="480px">
      <el-form label-width="95px" size="small">
        <el-form-item label="病案号"><el-input v-model="mForm.medcasno" placeholder="BA202600035" /></el-form-item>
        <el-form-item label="患者姓名"><el-input v-model="mForm.psn_name" /></el-form-item>
        <el-form-item label="违规规则"><el-input v-model="mForm.rule_name" /></el-form-item>
        <el-form-item label="违规项目"><el-input v-model="mForm.item_name" /></el-form-item>
        <el-form-item label="疑点金额"><el-input-number v-model="mForm.suspected_amt" :min="1" /></el-form-item>
        <el-form-item label="扣款金额"><el-input-number v-model="mForm.deduction_amt" :min="0" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="manualDialog = false">取消</el-button>
        <el-button type="primary" @click="submitManual">保存纸质单据</el-button>
      </template>
    </el-dialog>

    <!-- Doctor Appeal Dialog with AI/KB Assist & File Upload (Item 81) -->
    <el-dialog v-model="appealDialog" title="临床医生申诉材料生成与上传" width="560px">
      <div v-if="assist" class="qc-callout" style="margin-bottom: 10px">
        <div><b>系统辅助申诉重点：</b>{{ assist.appealFocus }}</div>
        <div><b>系统辅助申诉建议：</b>{{ assist.appealAdvice }}</div>
      </div>
      <el-form label-width="95px" size="small">
        <el-form-item label="申诉说明正文"><el-input v-model="appealContent" type="textarea" :rows="4" /></el-form-item>
        <el-form-item label="上传图片/Word">
          <input type="file" multiple accept="image/*,.doc,.docx,.pdf" @change="(e: any) => (appealFiles = Array.from(e.target.files || []))" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="appealDialog = false">取消</el-button>
        <el-button type="primary" @click="submitAppeal">提交申诉材料</el-button>
      </template>
    </el-dialog>

    <!-- YBB Appeal Review & File Download Dialog (Item 82) -->
    <el-dialog v-model="reviewDialog" title="医保办审核申诉材料与附件下载" width="540px">
      <el-form label-width="95px" size="small">
        <el-form-item label="调整申诉正文"><el-input v-model="revForm.appealContent" type="textarea" :rows="3" /></el-form-item>
        <el-form-item label="医保办审核意见"><el-input v-model="revForm.ybbComment" type="textarea" :rows="2" /></el-form-item>
        <el-form-item label="已传附件下载" v-if="revAttachments.length">
          <el-button v-for="f in revAttachments" :key="f.fileId" size="small" link type="primary" @click="downloadFile(f.url, f.originalName)">
            下载 {{ f.originalName }}
          </el-button>
        </el-form-item>
        <el-form-item label="审核结论">
          <el-radio-group v-model="revForm.status">
            <el-radio value="approved">申诉通过（免予扣款）</el-radio>
            <el-radio value="rejected">驳回申诉（维持扣款）</el-radio>
          </el-radio-group>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="reviewDialog = false">取消</el-button>
        <el-button type="primary" @click="submitReview">确认审核结果</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api, downloadFile } from '../../api/client';

const tab = ref('bills');
const importSource = ref('municipal');
const sourceFilter = ref('all');
const bills = ref<any[]>([]);
const selectedIds = ref<string[]>([]);
const deducts = ref<any>({ billDeducts: [], auditDeducts: [] });

const manualDialog = ref(false);
const mForm = reactive({ medcasno: 'BA202600035', psn_name: '纸质扣款患者', rule_name: '纸质医保稽核扣款项', item_name: '人血白蛋白注射液', suspected_amt: 860, deduction_amt: 860 });

const appealDialog = ref(false);
const curBill = ref<any>(null);
const assist = ref<any>(null);
const appealContent = ref('');
const appealFiles = ref<File[]>([]);

const reviewDialog = ref(false);
const revForm = reactive({ id: '', appealContent: '', ybbComment: '核查病历依据充分，同意申诉免扣', status: 'approved' });
const revAttachments = ref<any[]>([]);

function srcLabel(s: string) {
  return s === 'provincial' ? '省本级' : s === 'provincial_remote' ? '省异地' : s === 'municipal' ? '市本级' : '纸质录入';
}
function dispLabel(s: string) {
  return s === 'undispatched' ? '待分发' : s === 'dispatched' ? '已发临床申诉' : s === 'appealed' ? '待医保办审核' : s === 'ybb_approved' ? '申诉通过' : '已认定扣款';
}

async function loadAll() {
  const [bRes, dRes] = await Promise.all([
    api.get('/api/smart-audit/bills', { params: { billSource: sourceFilter.value } }),
    api.get('/api/smart-audit/deductions'),
  ]);
  bills.value = bRes.data.data;
  deducts.value = dRes.data.data;
}

async function handleBillUpload(opt: any) {
  const fd = new FormData();
  fd.append('file', opt.file);
  fd.append('billSource', importSource.value);
  const resp = await api.post('/api/smart-audit/bills/import', fd);
  ElMessage.success(resp.data.msg);
  await loadAll();
}

async function fixErrBill(row: any) {
  await api.put(`/api/smart-audit/bills/${row.id}/fix`, { medcasno: 'BA202600035', suspected_amt: 680 });
  ElMessage.success('失败违规单已手动修正匹配');
  await loadAll();
}

async function dispatchBills() {
  const resp = await api.post('/api/smart-audit/bills/dispatch', { ids: selectedIds.value });
  ElMessage.success(resp.data.msg);
  await loadAll();
}

async function submitManual() {
  await api.post('/api/smart-audit/bills/manual', mForm);
  ElMessage.success('纸质扣款单据录入成功');
  manualDialog.value = false;
  await loadAll();
}

async function openAppealModal(row: any) {
  curBill.value = row;
  const resp = await api.get(`/api/smart-audit/appeals/assist/${row.id}`);
  assist.value = resp.data.data;
  appealContent.value = assist.value.draftTemplate;
  appealFiles.value = [];
  appealDialog.value = true;
}

async function submitAppeal() {
  const fd = new FormData();
  fd.append('billId', curBill.value.id);
  fd.append('appealFocus', assist.value?.appealFocus || '');
  fd.append('appealAdvice', assist.value?.appealAdvice || '');
  fd.append('appealContent', appealContent.value);
  appealFiles.value.forEach((f) => fd.append('files', f));
  await api.post('/api/smart-audit/appeals', fd);
  ElMessage.success('医生申诉材料已提交至医保办');
  appealDialog.value = false;
  await loadAll();
}

function openReviewModal(row: any) {
  revForm.id = row.appeal.id;
  revForm.appealContent = row.appeal.appeal_content;
  revForm.ybbComment = row.appeal.ybb_comment || '核查佐证材料齐全，予以通过';
  revForm.status = 'approved';
  revAttachments.value = row.appeal.attachments || [];
  reviewDialog.value = true;
}

async function submitReview() {
  await api.put(`/api/smart-audit/appeals/${revForm.id}/review`, revForm);
  ElMessage.success('医保办申诉审核已完成');
  reviewDialog.value = false;
  await loadAll();
}

onMounted(loadAll);
</script>
