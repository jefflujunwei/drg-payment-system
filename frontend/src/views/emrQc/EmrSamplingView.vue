<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>病例抽样互查（抽样设置 &amp; 核查任务跟踪）</h2>
        <p>通过设置时间范围、病例问题条件随机抽取病案并分配质控人员互查，实时跟踪核查进度与互查评分</p>
      </div>
      <div class="page-header-actions">
        <el-button type="primary" size="small" @click="createDialog = true">+ 新建随机抽样互查任务</el-button>
      </div>
    </div>

    <div class="panel-card">
      <el-table :data="tasks" border size="small">
        <el-table-column prop="task_no" label="任务编号" width="130" />
        <el-table-column prop="task_name" label="抽样互查任务名称" min-width="220" />
        <el-table-column label="时间范围" width="190">
          <template #default="{ row }">{{ row.start_date }} ~ {{ row.end_date }}</template>
        </el-table-column>
        <el-table-column prop="issue_filter" label="抽样条件" width="110" />
        <el-table-column label="核查进度" width="190">
          <template #default="{ row }">
            <el-progress :percentage="row.progressPct" :stroke-width="10" />
          </template>
        </el-table-column>
        <el-table-column label="状态" width="95">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'completed' ? 'success' : 'primary'">{{ row.status === 'completed' ? '已完成' : '核查中' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="120" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openTask(row.id)">查看任务明细</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="createDialog" title="新建病例抽样互查设置" width="520px">
      <el-form label-width="95px" size="small">
        <el-form-item label="任务名称"><el-input v-model="form.taskName" placeholder="如：2026年12月重点病例随机互查" /></el-form-item>
        <el-form-item label="病例时间范围">
          <div style="display: flex; gap: 8px; width: 100%">
            <el-date-picker v-model="form.startDate" type="date" value-format="YYYY-MM-DD" placeholder="开始日期" style="flex: 1" />
            <el-date-picker v-model="form.endDate" type="date" value-format="YYYY-MM-DD" placeholder="结束日期" style="flex: 1" />
          </div>
        </el-form-item>
        <el-form-item label="病例条件">
          <el-select v-model="form.issueFilter" style="width: 100%">
            <el-option label="全部病例随机抽取" value="all" />
            <el-option label="仅抽重点质控问题病例" value="major" />
            <el-option label="仅抽异常倍率病例" value="abnormal" />
          </el-select>
        </el-form-item>
        <el-form-item label="抽样数量"><el-input-number v-model="form.sampleCount" :min="2" :max="20" /></el-form-item>
        <el-form-item label="互查质控人员">
          <el-checkbox-group v-model="form.reviewerCodes">
            <el-checkbox v-for="r in reviewerPool" :key="r.code" :value="r.code">{{ r.name }}</el-checkbox>
          </el-checkbox-group>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createDialog = false">取消</el-button>
        <el-button type="primary" @click="createTask">随机抽样并分配</el-button>
      </template>
    </el-dialog>

    <el-drawer v-model="drawerVisible" :title="`核查任务跟踪 — ${activeTask?.task_name || ''}`" size="62%">
      <el-table v-if="activeTask" :data="activeTask.items" border size="small">
        <el-table-column prop="medcasno" label="病案号" width="120" />
        <el-table-column prop="psn_name" label="姓名" width="85" />
        <el-table-column prop="dept_name" label="科室" width="120" />
        <el-table-column prop="reviewer_name" label="分配质控员" width="120" />
        <el-table-column label="状态" width="95">
          <template #default="{ row }">
            <el-tag size="small" :type="row.check_status === 'passed' ? 'success' : row.check_status === 'issue_found' ? 'danger' : 'info'">
              {{ row.check_status === 'passed' ? '核查通过' : row.check_status === 'issue_found' ? '发现问题' : '待核查' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="score" label="质控评分" width="85" />
        <el-table-column prop="comment" label="核查意见" show-overflow-tooltip />
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <el-button link type="success" size="small" @click="submitCheck(row, 'passed', 98)">通过</el-button>
            <el-button link type="danger" size="small" @click="submitCheck(row, 'issue_found', 82)">标记问题</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';

const tasks = ref<any[]>([]);
const createDialog = ref(false);
const reviewerPool = [
  { code: 'coder_zhang', name: '病案室张编码员' },
  { code: 'drg_test', name: '软测业务测试员' },
  { code: 'ybb_auditor', name: '医保办审核员' },
  { code: 'doctor_li', name: '临床质控李医师' },
];
const form = reactive({
  taskName: '',
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  issueFilter: 'major',
  sampleCount: 6,
  reviewerCodes: ['coder_zhang', 'drg_test'] as string[],
});
const drawerVisible = ref(false);
const activeTask = ref<any>(null);

async function loadTasks() {
  const resp = await api.get('/api/emr-qc/sampling/tasks');
  tasks.value = resp.data.data;
}

async function createTask() {
  const chosenReviewers = reviewerPool.filter((r) => form.reviewerCodes.includes(r.code));
  const resp = await api.post('/api/emr-qc/sampling/tasks', {
    taskName: form.taskName,
    startDate: form.startDate || '2026-01-01',
    endDate: form.endDate || '2026-12-31',
    issueFilter: form.issueFilter,
    sampleCount: form.sampleCount,
    reviewers: chosenReviewers.length ? chosenReviewers : reviewerPool.slice(0, 2),
  });
  ElMessage.success(resp.data.msg);
  createDialog.value = false;
  await loadTasks();
}

async function openTask(id: string) {
  const resp = await api.get(`/api/emr-qc/sampling/tasks/${id}`);
  activeTask.value = resp.data.data;
  drawerVisible.value = true;
}

async function submitCheck(item: any, status: string, score: number) {
  await api.put(`/api/emr-qc/sampling/items/${item.id}`, {
    checkStatus: status,
    score,
    comment: status === 'passed' ? '互查核对病案首页编码规范完整' : '互查发现次诊断漏填，已反馈修改',
  });
  ElMessage.success('核查记录已提交');
  await Promise.all([openTask(activeTask.value.id), loadTasks()]);
}

onMounted(loadTasks);
</script>
