<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>在院预警审核、事后违规审核与人工审核扣款</h2>
        <p>支持按预警级别/严重程度多维筛查在院违规、限定项目医保/自费知情切换、事后联合判断/多项目关联违规核查，以及医保办人工手动添加扣款</p>
      </div>
      <div class="page-header-actions">
        <el-button type="danger" size="small" @click="openManualDeduct(null)">+ 人工审核新增手动扣款</el-button>
      </div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="tab">
        <!-- Item 75: 在院预警审核 -->
        <el-tab-pane label="在院预警审核" name="warnings">
          <div class="filter-bar">
            <el-select v-model="wq.alertLevel" size="small" style="width: 130px" @change="loadWarnings">
              <el-option label="全部预警级别" value="all" />
              <el-option label="红灯(明确违规)" value="red" />
              <el-option label="黄灯(高度可疑)" value="yellow" />
              <el-option label="绿灯(轻度提示)" value="green" />
            </el-select>
            <el-select v-model="wq.deptCode" clearable size="small" placeholder="科室" style="width: 135px" @change="loadWarnings">
              <el-option v-for="d in depts" :key="d.code" :label="d.name" :value="d.code" />
            </el-select>
            <el-select v-model="wq.doctorCode" clearable filterable size="small" placeholder="开单医生" style="width: 120px" @change="loadWarnings">
              <el-option v-for="doc in doctors" :key="doc.code" :label="doc.name" :value="doc.code" />
            </el-select>
            <el-input v-model="wq.ruleCode" size="small" placeholder="规则编码" style="width: 105px" clearable @keyup.enter="loadWarnings" />
            <el-date-picker v-model="wq.startDate" type="date" value-format="YYYY-MM-DD" size="small" placeholder="发生起期" style="width: 130px" clearable @change="loadWarnings" />
            <el-date-picker v-model="wq.endDate" type="date" value-format="YYYY-MM-DD" size="small" placeholder="发生止期" style="width: 130px" clearable @change="loadWarnings" />
            <el-input v-model="wq.keyword" size="small" placeholder="患者/病案号/项目/规则" style="width: 175px" clearable @keyup.enter="loadWarnings" />
            <el-button type="primary" size="small" @click="loadWarnings">查询刷新</el-button>
            <el-switch v-model="autoRefresh" size="small" active-text="自动更新(30s)" @change="toggleAutoRefresh" />
          </div>
          <el-table :data="warnings" border size="small" max-height="460">
            <el-table-column prop="medcasno" label="病案号" width="104" />
            <el-table-column prop="psn_name" label="姓名" width="70" />
            <el-table-column prop="dept_name" label="科室" width="94" show-overflow-tooltip />
            <el-table-column prop="doctor_name" label="医生" width="68" />
            <el-table-column prop="item_name" label="违规项目" width="118" show-overflow-tooltip />
            <el-table-column prop="rule_name" label="触发规则" min-width="150" show-overflow-tooltip />
            <el-table-column label="预警级别" width="84">
              <template #default="{ row }">
                <el-tag size="small" :type="row.alert_level === 'red' ? 'danger' : row.alert_level === 'yellow' ? 'warning' : 'success'">
                  {{ row.alert_level === 'red' ? '明确违规' : row.alert_level === 'yellow' ? '高度可疑' : '轻度提示' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="violation_amt" label="金额" width="76" />
            <el-table-column label="支付/知情" width="112" show-overflow-tooltip>
              <template #default="{ row }">
                <el-tag size="small" :type="row.self_pay_choice === 'self_pay' ? 'warning' : 'primary'">
                  {{ row.self_pay_choice === 'self_pay' ? `自费(${row.self_pay_consent_no || '已签'})` : '医保统筹' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="148" fixed="right">
              <template #default="{ row }">
                <el-button link type="warning" size="small" @click="toggleSelfPay(row)">{{ row.self_pay_choice === 'self_pay' ? '切回医保' : '转自费' }}</el-button>
                <el-button link type="danger" size="small" @click="openManualDeduct(row)">扣款</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- Items 76 & 77: 事后违规审核（按违规原因 & 联合判断多项目关联） -->
        <el-tab-pane label="事后违规审核（含联合判断）" name="post">
          <div class="filter-bar">
            <el-checkbox v-model="onlyJoint" @change="loadPostAudit">仅看联合判断 / 多项目关联违规</el-checkbox>
          </div>
          <el-table :data="postData.byReason" border size="small" style="margin-bottom: 12px">
            <el-table-column prop="ruleCode" label="规则编码" width="110" />
            <el-table-column prop="ruleName" label="违规原因汇总" />
            <el-table-column prop="count" label="违规例次" width="95" />
            <el-table-column prop="totalAmt" label="涉及金额(元)" width="120" />
            <el-table-column prop="deductAmt" label="已认定扣款(元)" width="130" />
          </el-table>
          <el-table :data="postData.list" border size="small" max-height="320">
            <el-table-column prop="medcasno" label="病案号" width="115" />
            <el-table-column prop="psn_name" label="患者" width="80" />
            <el-table-column prop="dept_name" label="科室" width="120" />
            <el-table-column prop="rule_name" label="违规原因" min-width="190" show-overflow-tooltip />
            <el-table-column label="联合判断关联项目" min-width="170">
              <template #default="{ row }">
                <el-tag v-for="j in row.jointItems" :key="j" size="small" type="warning" style="margin: 2px">{{ j }}</el-tag>
                <span v-if="!row.jointItems?.length" style="color: #909399">单项规则</span>
              </template>
            </el-table-column>
            <el-table-column prop="violation_amt" label="疑点金额" width="90" />
            <el-table-column prop="deduction_amt" label="扣款金额" width="90" />
            <el-table-column label="操作" width="110" fixed="right">
              <template #default="{ row }">
                <el-button link type="danger" size="small" @click="openManualDeduct(row)">添加扣款</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>

    <el-dialog v-model="deductDialog" title="人工审核 — 手动添加扣款" width="460px">
      <el-form label-width="95px" size="small">
        <el-form-item label="患者/病案号"><el-input v-model="deductForm.psnName" /></el-form-item>
        <el-form-item label="违规项目"><el-input v-model="deductForm.itemName" /></el-form-item>
        <el-form-item label="手动扣款金额"><el-input-number v-model="deductForm.deductionAmt" :min="1" :step="50" /></el-form-item>
        <el-form-item label="扣款依据说明"><el-input v-model="deductForm.reason" type="textarea" :rows="2" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="deductDialog = false">取消</el-button>
        <el-button type="danger" @click="submitDeduct">确认扣款</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';
import { useAuthStore } from '../../stores/auth';

const auth = useAuthStore();
const depts = computed(() => auth.orgData?.depts || []);
const doctors = computed(() => auth.orgData?.doctors || []);
const tab = ref('warnings');
const wq = reactive({ alertLevel: 'all', deptCode: '', doctorCode: '', ruleCode: '', startDate: '', endDate: '', keyword: '' });
const warnings = ref<any[]>([]);
const autoRefresh = ref(false);
let refreshTimer: number | null = null;

function toggleAutoRefresh(val: any) {
  if (refreshTimer) {
    window.clearInterval(refreshTimer);
    refreshTimer = null;
  }
  if (val) {
    refreshTimer = window.setInterval(() => {
      loadWarnings();
    }, 30000);
    ElMessage.info('已开启在院预警 30 秒自动轮询刷新');
  }
}

onBeforeUnmount(() => {
  if (refreshTimer) window.clearInterval(refreshTimer);
});
const onlyJoint = ref(false);
const postData = ref<any>({ byReason: [], list: [] });

const deductDialog = ref(false);
const deductForm = reactive({ violationId: '', psnName: '', itemName: '', deductionAmt: 350, reason: '医保办人工核查确认存在超标准/重复收费，执行扣款' });

async function loadWarnings() {
  warnings.value = (await api.get('/api/smart-audit/warnings', { params: wq })).data.data;
}

async function loadPostAudit() {
  postData.value = (await api.get('/api/smart-audit/post-audit', { params: { onlyJoint: onlyJoint.value ? '1' : '0' } })).data.data;
}

async function toggleSelfPay(row: any) {
  const next = row.self_pay_choice === 'self_pay' ? 'yb' : 'self_pay';
  const resp = await api.post(`/api/smart-audit/warnings/${row.id}/self-pay-consent`, { choice: next });
  ElMessage.success(resp.data.msg);
  await loadWarnings();
}

function openManualDeduct(row: any | null) {
  deductForm.violationId = row?.id || '';
  deductForm.psnName = row ? `${row.psn_name} (${row.medcasno})` : '人工抽检患者';
  deductForm.itemName = row?.item_name || '重复/分解收费项目';
  deductForm.deductionAmt = Number(row?.violation_amt || 420);
  deductDialog.value = true;
}

async function submitDeduct() {
  const resp = await api.post('/api/smart-audit/manual-deduction', deductForm);
  ElMessage.success(resp.data.msg);
  deductDialog.value = false;
  await Promise.all([loadWarnings(), loadPostAudit()]);
}

onMounted(async () => {
  if (!auth.orgData) await auth.loadOrgData();
  await Promise.all([loadWarnings(), loadPostAudit()]);
});
</script>
