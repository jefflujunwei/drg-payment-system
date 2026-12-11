<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>医保结算管理（结算导入管理 &amp; 结算核对申诉）</h2>
        <p>支持医保结算单 Excel/XML/CSV 一键导入自动转换、点费/费率灵活录入、异常数据手动处理，以及重点病例分组核对与医生申诉闭环</p>
      </div>
      <div class="page-header-actions">
        <el-button plain size="small" @click="downloadFile('/api/drg/settlement/import/template', '医保结算单导入模板.xlsx')">下载标准导入模板</el-button>
      </div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="tab">
        <!-- Tab 1: 结算导入管理 (Item 15) -->
        <el-tab-pane label="结算导入管理" name="import">
          <div class="filter-bar">
            <el-input-number v-model="pointRate" :min="100" :step="100" size="small" />
            <el-select v-model="rateMode" size="small" style="width: 150px">
              <el-option label="按基础费率(元/RW)" value="point_value" />
              <el-option label="按浮动点值系数" value="floating_rate" />
            </el-select>
            <el-upload :show-file-list="false" :http-request="handleUpload" accept=".xlsx,.xml,.csv">
              <el-button type="primary" size="small">上传结算单 (Excel / XML / CSV)</el-button>
            </el-upload>
            <el-button type="success" plain size="small" @click="simulateImportBatch">模拟导入含异常行回盘数据</el-button>
          </div>

          <el-table :data="batches" border size="small" style="margin-bottom: 14px">
            <el-table-column prop="batch_no" label="导入批次号" width="160" />
            <el-table-column prop="file_name" label="结算单文件名" min-width="220" />
            <el-table-column prop="file_format" label="自动识别格式" width="110" />
            <el-table-column prop="point_rate" label="录入费率/点值" width="120" />
            <el-table-column prop="total_count" label="总记录数" width="90" />
            <el-table-column prop="success_count" label="成功数" width="80" />
            <el-table-column prop="error_count" label="异常数" width="80">
              <template #default="{ row }">
                <el-tag size="small" :type="row.error_count > 0 ? 'danger' : 'success'">{{ row.error_count }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="imported_at" label="导入时间" width="160" />
          </el-table>
        </el-tab-pane>

        <!-- Tab 2: 结算核对与申诉 (Item 16) -->
        <el-tab-pane label="重点病例结算核对与异常修正" name="reconcile">
          <el-table :data="records" border size="small">
            <el-table-column prop="row_no" label="行号" width="60" />
            <el-table-column prop="setl_id" label="结算ID" width="135" />
            <el-table-column prop="medcasno" label="病案号" width="120" />
            <el-table-column prop="psn_name" label="患者姓名" width="90" />
            <el-table-column prop="hosp_drg_code" label="院内DRG" width="90" />
            <el-table-column prop="nhsa_drg_code" label="局端DRG" width="90" />
            <el-table-column prop="diff_amt" label="金额差异(元)" width="110">
              <template #default="{ row }">
                <span :style="{ color: Number(row.diff_amt) < 0 ? '#f5222d' : '#16a34a', fontWeight: 600 }">{{ row.diff_amt }}</span>
              </template>
            </el-table-column>
            <el-table-column label="导入/核对状态" width="150">
              <template #default="{ row }">
                <el-tag v-if="row.import_status === 'error'" size="small" type="danger">导入异常</el-tag>
                <el-tag v-else-if="row.reconcile_status === 'matched'" size="small" type="success">核对一致</el-tag>
                <el-tag v-else-if="row.reconcile_status === 'appealing'" size="small" type="warning">申诉处理中</el-tag>
                <el-tag v-else-if="row.reconcile_status === 'confirmed'" size="small" type="success">医保办已确认</el-tag>
                <el-tag v-else size="small" type="danger">差异待排查</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="error_reason" label="异常原因说明" min-width="170" show-overflow-tooltip />
            <el-table-column label="操作" width="160" fixed="right">
              <template #default="{ row }">
                <el-button v-if="row.import_status === 'error'" link type="warning" size="small" @click="openFix(row)">手动修正</el-button>
                <el-button v-else-if="row.reconcile_status !== 'matched'" link type="primary" size="small" @click="openAppeal(row)">发起申诉</el-button>
                <span v-else style="color: #909399; font-size: 12px">已核对</span>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- Tab 3: 病例申诉列表（医保办审核修改确认） -->
        <el-tab-pane :label="`病例申诉处理 (${appeals.length})`" name="appeals">
          <el-table :data="appeals" border size="small">
            <el-table-column prop="medcasno" label="病案号" width="120" />
            <el-table-column prop="psn_name" label="患者姓名" width="90" />
            <el-table-column prop="dept_name" label="科室" width="120" />
            <el-table-column prop="doctor_name" label="申诉医生" width="95" />
            <el-table-column prop="reason" label="申诉理由" min-width="200" show-overflow-tooltip />
            <el-table-column label="状态" width="110">
              <template #default="{ row }">
                <el-tag size="small" :type="row.status === 'confirmed' ? 'success' : 'warning'">
                  {{ row.status === 'confirmed' ? '医保办已确认' : row.status === 'ybb_modified' ? '医保办已修改' : '待医保办确认' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="ybb_opinion" label="医保办审核意见" min-width="160" />
            <el-table-column label="操作" width="150" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" size="small" @click="openReviewAppeal(row)">修改 / 确认</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- Fix Error Dialog -->
    <el-dialog v-model="fixDialog" title="手动修正导入异常数据" width="440px">
      <el-form label-width="100px" size="small">
        <el-form-item label="院内结算ID"><el-input v-model="fixForm.setl_id" /></el-form-item>
        <el-form-item label="局端DRG编码"><el-input v-model="fixForm.nhsa_drg_code" /></el-form-item>
        <el-form-item label="局端结算金额"><el-input-number v-model="fixForm.nhsa_pay_amt" :min="0" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="fixDialog = false">取消</el-button>
        <el-button type="primary" @click="submitFix">确认修正</el-button>
      </template>
    </el-dialog>

    <!-- Doctor Appeal Dialog (with image upload) -->
    <el-dialog v-model="appealDialog" title="发起病例分组结算申诉" width="500px">
      <el-form label-width="95px" size="small">
        <el-form-item label="申诉理由"><el-input v-model="appealForm.reason" type="textarea" :rows="3" /></el-form-item>
        <el-form-item label="临床依据说明"><el-input v-model="appealForm.clinicalNote" type="textarea" :rows="2" /></el-form-item>
        <el-form-item label="佐证图片上传">
          <input type="file" multiple accept="image/*,.doc,.docx,.pdf" @change="onAppealFileChange" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="appealDialog = false">取消</el-button>
        <el-button type="primary" @click="submitAppeal">提交申诉</el-button>
      </template>
    </el-dialog>

    <!-- YBB Review Appeal Dialog -->
    <el-dialog v-model="reviewDialog" title="医保办申诉修改与确认" width="480px">
      <el-form label-width="95px" size="small">
        <el-form-item label="申诉内容调整"><el-input v-model="reviewForm.reason" type="textarea" :rows="3" /></el-form-item>
        <el-form-item label="医保办意见"><el-input v-model="reviewForm.ybbOpinion" type="textarea" :rows="2" /></el-form-item>
        <el-form-item label="处理结果">
          <el-radio-group v-model="reviewForm.status">
            <el-radio value="ybb_modified">修改留存</el-radio>
            <el-radio value="confirmed">审核确认上报医保局</el-radio>
          </el-radio-group>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="reviewDialog = false">取消</el-button>
        <el-button type="primary" @click="submitReview">保存处理结果</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api, downloadFile } from '../../api/client';

const tab = ref('reconcile');
const pointRate = ref(13300);
const rateMode = ref('point_value');
const batches = ref<any[]>([]);
const records = ref<any[]>([]);
const appeals = ref<any[]>([]);

const fixDialog = ref(false);
const fixForm = reactive({ id: '', setl_id: '', nhsa_drg_code: '', nhsa_pay_amt: 0 });
const appealDialog = ref(false);
const appealForm = reactive({ recordId: '', reason: '', clinicalNote: '' });
const appealFiles = ref<File[]>([]);
const reviewDialog = ref(false);
const reviewForm = reactive({ id: '', reason: '', ybbOpinion: '', status: 'confirmed' });

async function loadAll() {
  const [bRes, rRes] = await Promise.all([api.get('/api/drg/settlement/import/batches'), api.get('/api/drg/settlement/reconcile')]);
  batches.value = bRes.data.data;
  records.value = rRes.data.data.records;
  appeals.value = rRes.data.data.appeals;
}

async function handleUpload(opt: any) {
  const fd = new FormData();
  fd.append('file', opt.file);
  fd.append('pointRate', String(pointRate.value));
  fd.append('rateMode', rateMode.value);
  const resp = await api.post('/api/drg/settlement/import', fd);
  ElMessage.success(resp.data.msg);
  await loadAll();
}

async function simulateImportBatch() {
  const resp = await api.post('/api/drg/settlement/import', {
    pointRate: pointRate.value,
    rateMode: rateMode.value,
    rows: [
      { setl_id: 'SETL20260031', medcasno: 'BA202600031', psn_name: '回盘示例1', nhsa_drg_code: 'HB13', nhsa_pay_amt: 45500 },
      { setl_id: 'ERR_UNKNOWN_99', medcasno: 'BA_ERR', psn_name: '格式异常病例', nhsa_drg_code: 'XX00', nhsa_pay_amt: -500 },
    ],
  });
  ElMessage.success(resp.data.msg);
  tab.value = 'reconcile';
  await loadAll();
}

function openFix(row: any) {
  fixForm.id = row.id;
  fixForm.setl_id = 'SETL20260032';
  fixForm.nhsa_drg_code = 'HB15';
  fixForm.nhsa_pay_amt = 35200;
  fixDialog.value = true;
}

async function submitFix() {
  await api.put(`/api/drg/settlement/import/records/${fixForm.id}/fix`, fixForm);
  ElMessage.success('异常数据已手动修正');
  fixDialog.value = false;
  await loadAll();
}

function openAppeal(row: any) {
  appealForm.recordId = row.id;
  appealForm.reason = `病例 ${row.medcasno} 局端分组(${row.nhsa_drg_code})与院内实际诊疗(${row.hosp_drg_code})存在差异，申请复核。`;
  appealForm.clinicalNote = '已附手术记录及检验佐证。';
  appealFiles.value = [];
  appealDialog.value = true;
}

function onAppealFileChange(e: Event) {
  const input = e.target as HTMLInputElement;
  appealFiles.value = Array.from(input.files || []);
}

async function submitAppeal() {
  const fd = new FormData();
  fd.append('recordId', appealForm.recordId);
  fd.append('reason', appealForm.reason);
  fd.append('clinicalNote', appealForm.clinicalNote);
  appealFiles.value.forEach((f) => fd.append('files', f));
  await api.post('/api/drg/settlement/appeals', fd);
  ElMessage.success('病例申诉已提交');
  appealDialog.value = false;
  await loadAll();
}

function openReviewAppeal(row: any) {
  reviewForm.id = row.id;
  reviewForm.reason = row.reason;
  reviewForm.ybbOpinion = row.ybb_opinion || '经医保办核实病案与手术记录，同意申诉意见并上报市医保中心。';
  reviewForm.status = 'confirmed';
  reviewDialog.value = true;
}

async function submitReview() {
  await api.put(`/api/drg/settlement/appeals/${reviewForm.id}`, reviewForm);
  ElMessage.success('医保办审核确认已完成');
  reviewDialog.value = false;
  await loadAll();
}

onMounted(loadAll);
</script>
