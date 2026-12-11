<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>医保结算清单全流程上传服务与异常工单</h2>
        <p>提供时限内全流程上传监控、上传异常自动识别与服务工程师分派跟踪、自费转医保/医保反交易/跨月冲销重新生成服务，以及失败清单补传</p>
      </div>
      <div class="page-header-actions">
        <el-button type="warning" plain size="small" @click="ticketDialog = true">+ 手动分派异常排查工单</el-button>
        <el-button type="primary" size="small" @click="regenDialog = true">重新生成与上传（冲销/反交易）</el-button>
        <el-button type="success" size="small" @click="retryAllFailed">一键修复并补传全部失败清单</el-button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">清单上传时限要求</div><div class="kpi-value blue">出院后 {{ ov.slaDays ?? 10 }} 天内</div></div>
      <div class="kpi-card"><div class="kpi-label">全院上报成功率</div><div class="kpi-value green">{{ ov.uploadRate ?? 0 }}%</div><div class="kpi-sub">已上报 {{ ov.uploadedCount }} / {{ ov.totalLists }}</div></div>
      <div class="kpi-card"><div class="kpi-label">待处理失败清单</div><div class="kpi-value red">{{ ov.failedCount ?? 0 }} 份</div></div>
      <div class="kpi-card"><div class="kpi-label">活跃运维工单 / 已闭环</div><div class="kpi-value amber">{{ ov.openTickets ?? 0 }} / {{ ov.resolvedTickets ?? 0 }}</div></div>
    </div>

    <!-- Tickets Table (Item 66: 问题自动识别与任务分派) -->
    <div class="panel-card">
      <div style="font-weight: 600; margin-bottom: 10px">上传异常自动识别与服务工程师处理工单</div>
      <el-table :data="tickets" border size="small">
        <el-table-column prop="ticket_no" label="工单编号" width="130" />
        <el-table-column prop="setl_id" label="结算ID" width="130" />
        <el-table-column prop="medcasno" label="病案号" width="115" />
        <el-table-column prop="psn_name" label="患者姓名" width="85" />
        <el-table-column prop="issue_desc" label="自动识别异常原因" min-width="230" show-overflow-tooltip />
        <el-table-column prop="engineer_name" label="分派服务工程师" width="135" />
        <el-table-column label="处理进度" width="100">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'resolved' ? 'success' : row.status === 'in_progress' ? 'warning' : 'danger'">
              {{ row.status === 'resolved' ? '已解决' : row.status === 'in_progress' ? '排查处理中' : '待分派处理' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="resolution_note" label="处理结果说明" min-width="160" />
        <el-table-column label="操作" width="240" fixed="right">
          <template #default="{ row }">
            <el-button v-if="row.status !== 'resolved'" link type="primary" size="small" @click="updateTicket(row, 'in_progress')">跟进处理</el-button>
            <el-button v-if="row.status !== 'resolved'" link type="warning" size="small" @click="openReassign(row)">转派工程师</el-button>
            <el-button v-if="row.status !== 'resolved'" link type="success" size="small" @click="retrySingle(row.setl_list_id)">补传并闭环</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- Regenerate Service Dialog (Item 67: 自费转医保/医保反交易/跨月冲销) -->
    <el-dialog v-model="regenDialog" title="非技术原因重新生成结算清单并上传" width="480px">
      <el-form label-width="110px" size="small">
        <el-form-item label="选择结算清单">
          <el-select v-model="regenForm.setlListId" filterable style="width: 100%">
            <el-option v-for="s in listOpts" :key="s.id" :label="`${s.setl_id} ${s.psn_name} (${s.medcasno})`" :value="s.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="重生成业务场景">
          <el-radio-group v-model="regenForm.reasonType">
            <el-radio value="self_to_yb">自费转医保</el-radio>
            <el-radio value="reverse_tx">医保反交易</el-radio>
            <el-radio value="cross_month_offset">跨月冲销</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="业务说明"><el-input v-model="regenForm.remark" type="textarea" placeholder="填写财务/医保结算冲销单据号及说明" /></el-form-item>
        <el-form-item label="生成后立即上传"><el-switch v-model="regenForm.uploadAfterRegen" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="regenDialog = false">取消</el-button>
        <el-button type="primary" @click="submitRegen">执行重生成并上传</el-button>
      </template>
    </el-dialog>

    <!-- Manual Assign Ticket Dialog (Item 66) -->
    <el-dialog v-model="ticketDialog" title="手动分派上传异常排查工单" width="480px">
      <el-form label-width="110px" size="small">
        <el-form-item label="涉及结算清单">
          <el-select v-model="ticketForm.setlListId" filterable style="width: 100%">
            <el-option v-for="s in listOpts" :key="s.id" :label="`${s.setl_id} ${s.psn_name} (${s.upload_status})`" :value="s.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="异常问题类型">
          <el-select v-model="ticketForm.issueType" style="width: 100%">
            <el-option label="字段/编码缺失" value="field_missing" />
            <el-option label="院内HIS数据不一致" value="his_mismatch" />
            <el-option label="医保局端接口超时/报错" value="gateway_error" />
          </el-select>
        </el-form-item>
        <el-form-item label="分派服务工程师">
          <el-select v-model="ticketForm.engineerCode" style="width: 100%">
            <el-option v-for="e in engineers" :key="e.code" :label="e.name" :value="e.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="异常问题描述"><el-input v-model="ticketForm.issueDesc" type="textarea" :rows="2" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="ticketDialog = false">取消</el-button>
        <el-button type="primary" @click="createTicket">确认分派工单</el-button>
      </template>
    </el-dialog>

    <!-- Reassign Engineer Dialog -->
    <el-dialog v-model="reassignDialog" title="转派运维服务工程师" width="420px">
      <el-form label-width="100px" size="small">
        <el-form-item label="目标工程师">
          <el-select v-model="reassignForm.engineerCode" style="width: 100%">
            <el-option v-for="e in engineers" :key="e.code" :label="e.name" :value="e.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="转派说明"><el-input v-model="reassignForm.note" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="reassignDialog = false">取消</el-button>
        <el-button type="primary" @click="confirmReassign">确认转派</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';

const ov = ref<any>({});
const tickets = ref<any[]>([]);
const listOpts = ref<any[]>([]);
const engineers = [
  { code: 'engineer_wang', name: '万达驻场王工程师' },
  { code: 'engineer_chen', name: '医保接口陈工程师' },
  { code: 'info_li', name: '院内信息科李工' },
];
const regenDialog = ref(false);
const regenForm = reactive({ setlListId: '', reasonType: 'self_to_yb', remark: '患者补办医保转入统筹结算', uploadAfterRegen: true });
const ticketDialog = ref(false);
const ticketForm = reactive({ setlListId: '', issueType: 'field_missing', engineerCode: 'engineer_wang', issueDesc: '局端校验提示诊断/手术编码字段缺失，需驻场排查补录' });
const reassignDialog = ref(false);
const reassignForm = reactive({ ticketId: '', engineerCode: 'engineer_chen', note: '转派医保接口组协同处理' });

async function loadAll() {
  const [oRes, tRes, lRes] = await Promise.all([
    api.get('/api/setl-upload/service/overview'),
    api.get('/api/setl-upload/service/tickets'),
    api.get('/api/setl-upload/list', { params: { pageSize: 30 } }),
  ]);
  ov.value = oRes.data.data;
  tickets.value = tRes.data.data;
  listOpts.value = lRes.data.data.list;
  if (!regenForm.setlListId && listOpts.value.length) regenForm.setlListId = listOpts.value[0].id;
  if (!ticketForm.setlListId && listOpts.value.length) ticketForm.setlListId = listOpts.value[0].id;
}

async function createTicket() {
  const eng = engineers.find((e) => e.code === ticketForm.engineerCode) || engineers[0];
  const resp = await api.post('/api/setl-upload/service/tickets', {
    setlListId: ticketForm.setlListId,
    issueType: ticketForm.issueType,
    issueDesc: ticketForm.issueDesc,
    engineerCode: eng.code,
    engineerName: eng.name,
  });
  ElMessage.success(resp.data.msg);
  ticketDialog.value = false;
  await loadAll();
}

function openReassign(row: any) {
  reassignForm.ticketId = row.id;
  reassignForm.engineerCode = row.engineer_code === 'engineer_wang' ? 'engineer_chen' : 'engineer_wang';
  reassignDialog.value = true;
}

async function confirmReassign() {
  const eng = engineers.find((e) => e.code === reassignForm.engineerCode) || engineers[0];
  await api.put(`/api/setl-upload/service/tickets/${reassignForm.ticketId}`, {
    engineerCode: eng.code,
    engineerName: eng.name,
    status: 'in_progress',
    resolutionNote: reassignForm.note,
  });
  ElMessage.success(`工单已转派至 ${eng.name}`);
  reassignDialog.value = false;
  await loadAll();
}

async function updateTicket(row: any, status: string) {
  await api.put(`/api/setl-upload/service/tickets/${row.id}`, { status, resolutionNote: '工程师已定位字段编码差异并协调信息科修正' });
  ElMessage.success('工单状态已更新');
  await loadAll();
}

async function retrySingle(slId: string) {
  const resp = await api.post('/api/setl-upload/service/retry-failed', { ids: [slId], autoFixBeforeRetry: true });
  ElMessage.success(resp.data.msg);
  await loadAll();
}

async function retryAllFailed() {
  const resp = await api.post('/api/setl-upload/service/retry-failed', { autoFixBeforeRetry: true });
  ElMessage.success(resp.data.msg);
  await loadAll();
}

async function submitRegen() {
  const resp = await api.post('/api/setl-upload/service/regenerate', regenForm);
  ElMessage.success(resp.data.msg);
  regenDialog.value = false;
  await loadAll();
}

onMounted(loadAll);
</script>
