<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>医保结算清单上报管理</h2>
        <p>可视化管理清单上传，支持多维搜索、手动/定时/批量一键上报、未上传批量退回、已上报撤销重报、上报日志与统计，以及默认/紧凑双模板 PDF 预览导出</p>
      </div>
      <div class="page-header-actions">
        <el-button type="primary" size="small" :disabled="selectedIds.length === 0" @click="batchUpload">批量一键上报 ({{ selectedIds.length }})</el-button>
        <el-button type="success" plain size="small" @click="triggerScheduleNow">立即执行定时自动上报</el-button>
        <el-button type="danger" plain size="small" :disabled="selectedIds.length === 0" @click="openBatchReject">批量退回审核</el-button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">待上传清单</div><div class="kpi-value amber">{{ summary.not_uploaded ?? 0 }}</div></div>
      <div class="kpi-card"><div class="kpi-label">已成功上报</div><div class="kpi-value green">{{ summary.uploaded ?? 0 }}</div></div>
      <div class="kpi-card"><div class="kpi-label">上报失败待处理</div><div class="kpi-value red">{{ summary.failed ?? 0 }}</div></div>
      <div class="kpi-card"><div class="kpi-label">已撤销重报</div><div class="kpi-value blue">{{ summary.revoked ?? 0 }}</div></div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="tab" @tab-change="onTabChange">
        <!-- Tab 1: 上传列表 -->
        <el-tab-pane label="清单上传列表" name="list">
          <div class="filter-bar">
            <el-select v-model="q.uploadStatus" size="small" style="width: 125px" @change="loadList">
              <el-option label="全部上传状态" value="all" />
              <el-option label="未上传" value="not_uploaded" />
              <el-option label="已上传" value="uploaded" />
              <el-option label="上传失败" value="failed" />
              <el-option label="已撤销" value="revoked" />
            </el-select>
            <el-select v-model="q.campusCode" size="small" style="width: 120px" @change="loadList">
              <el-option label="全部院区" value="all" />
              <el-option label="杨浦院区" value="YANGPU" />
              <el-option label="嘉定院区" value="JIADING" />
            </el-select>
            <el-input v-model="q.psnName" size="small" placeholder="姓名" style="width: 95px" clearable @keyup.enter="loadList" />
            <el-input v-model="q.iptNo" size="small" placeholder="住院号" style="width: 115px" clearable @keyup.enter="loadList" />
            <el-input v-model="q.medcasno" size="small" placeholder="病案号" style="width: 115px" clearable @keyup.enter="loadList" />
            <el-input v-model="q.doctorName" size="small" placeholder="医生" style="width: 95px" clearable @keyup.enter="loadList" />
            <el-input v-model="q.mainDiag" size="small" placeholder="主诊断" style="width: 120px" clearable @keyup.enter="loadList" />
            <el-input v-model="q.mainOper" size="small" placeholder="主手术" style="width: 120px" clearable @keyup.enter="loadList" />
            <el-input v-model="q.keyword" size="small" placeholder="综合关键词" style="width: 125px" clearable @keyup.enter="loadList" />
            <el-button type="primary" size="small" @click="loadList">查询</el-button>
          </div>

          <el-table :data="list" border size="small" @selection-change="(rows: any[]) => (selectedIds = rows.map((r) => r.id))">
            <el-table-column type="selection" width="42" />
            <el-table-column prop="setl_id" label="结算ID" width="130" />
            <el-table-column prop="medcasno" label="病案号" width="115" />
            <el-table-column prop="psn_name" label="姓名" width="80" />
            <el-table-column prop="campus_name" label="院区" width="145" show-overflow-tooltip />
            <el-table-column prop="doctor_name" label="主诊医生" width="85" />
            <el-table-column prop="main_diag_name" label="主诊断" min-width="140" show-overflow-tooltip />
            <el-table-column prop="drg_code" label="DRG" width="75" />
            <el-table-column label="上报状态" width="95">
              <template #default="{ row }">
                <el-tag size="small" :type="row.upload_status === 'uploaded' ? 'success' : row.upload_status === 'failed' ? 'danger' : row.upload_status === 'revoked' ? 'warning' : 'info'">
                  {{ statusLabel(row.upload_status) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="nhsa_serial_no" label="局端流水号" width="140" show-overflow-tooltip />
            <el-table-column label="操作" width="260" fixed="right">
              <template #default="{ row }">
                <el-button v-if="row.upload_status !== 'uploaded'" link :type="row.upload_status === 'failed' ? 'danger' : 'primary'" size="small" @click="uploadSingle(row.id, row.upload_status === 'failed' ? 'retry' : 'manual')">
                  {{ row.upload_status === 'failed' ? '失败重报' : '手动上报' }}
                </el-button>
                <el-button v-if="row.upload_status === 'uploaded'" link type="warning" size="small" @click="revokeReupload(row.id)">撤销重报</el-button>
                <el-button link type="success" size="small" @click="openPdfPreview(row, 'default')">PDF默认</el-button>
                <el-button link type="info" size="small" @click="openPdfPreview(row, 'compact')">PDF紧凑</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div style="margin-top: 10px; display: flex; justify-content: flex-end">
            <el-pagination v-model:current-page="q.page" v-model:page-size="q.pageSize" :total="total" layout="total, prev, pager, next" @change="loadList" />
          </div>
        </el-tab-pane>

        <!-- Tab 2: 上报日志 (Item 57) -->
        <el-tab-pane label="清单上报日志" name="logs">
          <el-table :data="logs" border size="small">
            <el-table-column prop="created_at" label="上报时间" width="160" />
            <el-table-column prop="campus_code" label="院区" width="95" />
            <el-table-column prop="api_type" label="接口类型" width="110" />
            <el-table-column prop="upload_mode" label="上报方式" width="90" />
            <el-table-column prop="setl_id" label="结算ID" width="130" />
            <el-table-column label="上报结果" width="90">
              <template #default="{ row }">
                <el-tag size="small" :type="row.status === 'success' ? 'success' : 'danger'">{{ row.status === 'success' ? '成功' : '失败' }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="nhsa_serial_no" label="回执/签到流水号" width="170" />
            <el-table-column label="接口返回信息" min-width="220" show-overflow-tooltip>
              <template #default="{ row }">{{ row.error_msg || JSON.stringify(row.respPayload?.output || row.respPayload) }}</template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- Tab 3: 上报统计 (Item 58) -->
        <el-tab-pane label="上报与诊断统计" name="stats">
          <div class="filter-bar">
            <el-input v-model="statRange.startDate" size="small" style="width: 140px" />
            <span>至</span>
            <el-input v-model="statRange.endDate" size="small" style="width: 140px" />
            <el-button type="primary" size="small" @click="loadStats">统计查询</el-button>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px">
            <EChartBox title="双院区上报完成情况" :option="campusChartOpt" height="240px" />
            <EChartBox title="已上报清单 TOP 主诊断统计" :option="diagChartOpt" height="240px" />
          </div>
          <el-table :data="stats.byDiag" border size="small">
            <el-table-column prop="main_diag_code" label="主诊断编码" width="120" />
            <el-table-column prop="main_diag_name" label="主诊断名称" />
            <el-table-column prop="uploadedCount" label="已上报清单数" width="130" />
            <el-table-column prop="totalFee" label="涉及总费用(元)" width="140" />
          </el-table>
        </el-tab-pane>

        <!-- Tab 4: 定时策略 -->
        <el-tab-pane label="定时自动上报策略" name="schedule">
          <el-form label-width="150px" size="small" style="max-width: 520px">
            <el-form-item label="启用定时自动上报"><el-switch v-model="schedule.enabled" /></el-form-item>
            <el-form-item label="执行周期说明"><el-input v-model="schedule.cronDesc" /></el-form-item>
            <el-form-item label="自动重传失败清单"><el-switch v-model="schedule.autoRetryFailed" /></el-form-item>
            <el-form-item label="上次执行时间"><el-input v-model="schedule.lastRunAt" disabled /></el-form-item>
            <el-button type="primary" size="small" @click="saveSchedule">保存定时策略</el-button>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- Dual-Template PDF & Structured Preview Modal (Item 59) -->
    <el-dialog v-model="pdfVisible" :title="`医保结算清单预览与 PDF 导出 — ${pdfRow?.medcasno || ''}`" width="80%" top="4vh">
      <div class="filter-bar">
        <el-radio-group v-model="pdfTemplate" size="small" @change="refreshPdf">
          <el-radio-button value="default">默认标准模板</el-radio-button>
          <el-radio-button value="compact">紧凑打印模板</el-radio-button>
        </el-radio-group>
        <el-radio-group v-model="previewMode" size="small">
          <el-radio-button value="structured">结构化清单预览</el-radio-button>
          <el-radio-button value="pdf">PDF 嵌入预览</el-radio-button>
        </el-radio-group>
        <el-button type="primary" size="small" @click="downloadPdf">下载 PDF 文件 ({{ pdfTemplate === 'compact' ? '紧凑版' : '默认版' }})</el-button>
      </div>
      <div v-if="previewMode === 'structured' && previewDetail" style="max-height: 68vh; overflow: auto; padding: 12px; border: 1px solid #dcdfe6; border-radius: 4px; background: #fff">
        <h3 style="text-align: center; margin: 0 0 10px">医疗保障基金结算清单（{{ pdfTemplate === 'compact' ? '紧凑打印模板' : '默认标准模板' }}）</h3>
        <el-descriptions :column="3" border size="small" style="margin-bottom: 12px">
          <el-descriptions-item label="定点医疗机构">{{ previewDetail.campus?.fixmedins_name || previewDetail.campus?.name || '东方肝胆外科医院' }}</el-descriptions-item>
          <el-descriptions-item label="结算流水号">{{ previewDetail.setlList?.setl_id }}</el-descriptions-item>
          <el-descriptions-item label="病案号">{{ previewDetail.setlList?.medcasno }}</el-descriptions-item>
          <el-descriptions-item label="患者姓名">{{ previewDetail.setlList?.psn_name }}</el-descriptions-item>
          <el-descriptions-item label="出院科室">{{ previewDetail.setlList?.dept_name }}</el-descriptions-item>
          <el-descriptions-item label="主诊医生">{{ previewDetail.setlList?.doctor_name }}</el-descriptions-item>
          <el-descriptions-item label="DRG 分组">{{ previewDetail.setlList?.drg_code || '未入组' }} {{ previewDetail.setlList?.drg_name || '' }}</el-descriptions-item>
          <el-descriptions-item label="总费用">¥{{ previewDetail.setlList?.total_fee }}</el-descriptions-item>
          <el-descriptions-item label="医保统筹支付">¥{{ previewDetail.caseRecord?.hifp_pay ?? previewDetail.setlList?.drg_pay_amt }}</el-descriptions-item>
        </el-descriptions>
        <div style="font-weight: 600; margin-bottom: 6px">诊断信息（{{ previewDetail.diags?.length || 0 }}）</div>
        <el-table :data="previewDetail.diags || []" border size="small" style="margin-bottom: 12px">
          <el-table-column prop="sort_no" label="序号" width="60" />
          <el-table-column label="主/次" width="75"><template #default="{ row }">{{ Number(row.is_main) === 1 ? '主诊断' : '次诊断' }}</template></el-table-column>
          <el-table-column prop="diag_code" label="ICD-10编码" width="120" />
          <el-table-column prop="diag_name" label="诊断名称" />
          <el-table-column prop="cc_level" label="CC/MCC" width="90" />
        </el-table>
        <div style="font-weight: 600; margin-bottom: 6px">手术及操作信息（{{ previewDetail.opers?.length || 0 }}）</div>
        <el-table :data="previewDetail.opers || []" border size="small">
          <el-table-column prop="sort_no" label="序号" width="60" />
          <el-table-column prop="oper_code" label="ICD-9编码" width="120" />
          <el-table-column prop="oper_name" label="手术操作名称" />
          <el-table-column prop="oper_date" label="手术日期" width="120" />
          <el-table-column prop="oper_dr_name" label="术者" width="95" />
        </el-table>
      </div>
      <iframe v-else-if="pdfUrl" :src="pdfUrl" style="width: 100%; height: 68vh; border: 1px solid #dcdfe6; border-radius: 4px"></iframe>
    </el-dialog>

    <!-- Batch Reject to Workflow Node Dialog (Item 55) -->
    <el-dialog v-model="batchRejectDialog" title="批量退回未上传清单至指定审核流程" width="460px">
      <el-form label-width="95px" size="small">
        <el-form-item label="退回清单数"><b>{{ selectedIds.length }} 份</b></el-form-item>
        <el-form-item label="退回目标节点">
          <el-radio-group v-model="batchRejectForm.targetNodeSeq">
            <el-radio :value="1">节点 1：病案编码初审</el-radio>
            <el-radio :value="2">节点 2：医保办复核</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="退回原因">
          <el-input v-model="batchRejectForm.reason" type="textarea" :rows="2" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="batchRejectDialog = false">取消</el-button>
        <el-button type="danger" @click="confirmBatchReject">确认批量退回</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api, downloadFile, fetchBlobUrl } from '../../api/client';
import EChartBox from '../../components/EChartBox.vue';

const tab = ref('list');
const q = reactive({
  uploadStatus: 'all',
  campusCode: 'all',
  psnName: '',
  iptNo: '',
  medcasno: '',
  doctorName: '',
  mainDiag: '',
  mainOper: '',
  keyword: '',
  page: 1,
  pageSize: 15,
});
const summary = ref<any>({});
const list = ref<any[]>([]);
const total = ref(0);
const selectedIds = ref<string[]>([]);
const logs = ref<any[]>([]);
const statRange = reactive({ startDate: '2026-01-01', endDate: '2026-12-31' });
const stats = ref<any>({ byCampus: [], byDiag: [] });
const schedule = ref<any>({ enabled: true, cronDesc: '每日 22:00 自动批量上报', autoRetryFailed: true, lastRunAt: '' });

const pdfVisible = ref(false);
const pdfRow = ref<any>(null);
const pdfTemplate = ref<'default' | 'compact'>('default');
const previewMode = ref<'structured' | 'pdf'>('structured');
const previewDetail = ref<any>(null);
const pdfUrl = ref('');

const batchRejectDialog = ref(false);
const batchRejectForm = reactive({ targetNodeSeq: 1, reason: '上报前核验存在编码/字段缺漏，退回重审' });

function statusLabel(s: string) {
  return s === 'uploaded' ? '已上报' : s === 'failed' ? '上报失败' : s === 'revoked' ? '已撤销' : '待上传';
}

async function loadList() {
  const resp = await api.get('/api/setl-upload/list', { params: q });
  summary.value = resp.data.data.summary;
  list.value = resp.data.data.list;
  total.value = resp.data.data.total;
}

async function loadLogs() {
  logs.value = (await api.get('/api/setl-upload/logs')).data.data;
}

async function loadStats() {
  stats.value = (await api.get('/api/setl-upload/stats', { params: statRange })).data.data;
}

function onTabChange(name: any) {
  if (name === 'logs') loadLogs();
  if (name === 'stats') loadStats();
}

async function uploadSingle(id: string, mode: 'manual' | 'retry' = 'manual') {
  const resp = await api.post('/api/setl-upload/upload', { ids: [id], uploadMode: mode });
  ElMessage.success(resp.data.msg);
  await loadList();
}

async function batchUpload() {
  const resp = await api.post('/api/setl-upload/upload', { ids: selectedIds.value, uploadMode: 'batch' });
  ElMessage.success(resp.data.msg);
  await loadList();
}

async function triggerScheduleNow() {
  const resp = await api.post('/api/setl-upload/schedule/trigger-now', {});
  ElMessage.success(resp.data.msg);
  await loadList();
}

function openBatchReject() {
  batchRejectForm.targetNodeSeq = 1;
  batchRejectForm.reason = '上报前核验存在编码/字段缺漏，退回重审';
  batchRejectDialog.value = true;
}

async function confirmBatchReject() {
  const resp = await api.post('/api/setl-upload/batch-reject', {
    ids: selectedIds.value,
    targetNodeSeq: batchRejectForm.targetNodeSeq,
    reason: batchRejectForm.reason,
  });
  ElMessage.success(resp.data.msg);
  batchRejectDialog.value = false;
  await loadList();
}

async function revokeReupload(id: string) {
  const resp = await api.post('/api/setl-upload/revoke-reupload', { setlListId: id, reuploadImmediately: true });
  ElMessage.success(resp.data.msg);
  await loadList();
}

async function saveSchedule() {
  await api.put('/api/setl-upload/schedule', schedule.value);
  ElMessage.success('定时自动上报策略已保存');
}

async function openPdfPreview(row: any, tpl: 'default' | 'compact') {
  pdfRow.value = row;
  pdfTemplate.value = tpl;
  previewMode.value = 'structured';
  pdfVisible.value = true;
  const [prevRes] = await Promise.all([api.get(`/api/setl-upload/${row.id}/preview`), refreshPdf()]);
  previewDetail.value = prevRes.data.data;
}

async function refreshPdf() {
  if (!pdfRow.value) return;
  if (pdfUrl.value) URL.revokeObjectURL(pdfUrl.value);
  pdfUrl.value = await fetchBlobUrl(`/api/setl-upload/${pdfRow.value.id}/pdf?template=${pdfTemplate.value}`);
}

function downloadPdf() {
  if (!pdfRow.value) return;
  downloadFile(`/api/setl-upload/${pdfRow.value.id}/pdf?template=${pdfTemplate.value}`, `医保结算清单-${pdfRow.value.setl_id}-${pdfTemplate.value}.pdf`);
}

const campusChartOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  legend: { data: ['已上报', '上报失败'], top: 0 },
  xAxis: { type: 'category', data: (stats.value.byCampus || []).map((c: any) => c.campus_name || c.campus_code) },
  yAxis: { type: 'value' },
  series: [
    { name: '已上报', type: 'bar', data: (stats.value.byCampus || []).map((c: any) => c.uploaded), itemStyle: { color: '#16a34a' } },
    { name: '上报失败', type: 'bar', data: (stats.value.byCampus || []).map((c: any) => c.failed), itemStyle: { color: '#ef4444' } },
  ],
}));

const diagChartOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  xAxis: { type: 'category', data: (stats.value.byDiag || []).slice(0, 8).map((d: any) => d.main_diag_code) },
  yAxis: { type: 'value' },
  series: [{ type: 'bar', data: (stats.value.byDiag || []).slice(0, 8).map((d: any) => d.uploadedCount), itemStyle: { color: '#2684ff' } }],
}));

onMounted(async () => {
  await loadList();
  schedule.value = (await api.get('/api/setl-upload/schedule')).data.data;
});
</script>
