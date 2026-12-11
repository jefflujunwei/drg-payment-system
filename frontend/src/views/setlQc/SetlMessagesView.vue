<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>消息中心（整改批注提醒）</h2>
        <p>主动提醒整改批注消息，支持选择接受或拒绝并填写理由，可直接下钻至对应患者医保结算清单详情</p>
      </div>
      <div class="page-header-actions">
        <el-radio-group v-model="status" size="small" @change="loadData">
          <el-radio-button value="all">全部消息</el-radio-button>
          <el-radio-button value="pending">待处理</el-radio-button>
          <el-radio-button value="accepted">已接受</el-radio-button>
          <el-radio-button value="rejected">已拒绝</el-radio-button>
        </el-radio-group>
      </div>
    </div>

    <div class="panel-card">
      <el-table :data="list" border size="small">
        <el-table-column prop="medcasno" label="病案号" width="120" />
        <el-table-column prop="psn_name" label="患者姓名" width="90" />
        <el-table-column prop="dscg_dept_name" label="科室" width="120" />
        <el-table-column prop="preset_type" label="批注分类" width="140" />
        <el-table-column prop="content" label="整改批注内容" min-width="240" />
        <el-table-column prop="author_name" label="发起人" width="110" />
        <el-table-column label="处理状态" width="95">
          <template #default="{ row }">
            <el-tag size="small" :type="row.accept_status === 'accepted' ? 'success' : row.accept_status === 'rejected' ? 'danger' : 'warning'">
              {{ row.accept_status === 'accepted' ? '已接受' : row.accept_status === 'rejected' ? '已拒绝' : '待处理' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="accept_reason" label="处理理由" min-width="150" />
        <el-table-column label="操作" width="210" fixed="right">
          <template #default="{ row }">
            <el-button v-if="row.accept_status === 'pending'" link type="success" size="small" @click="respond(row, true)">接受整改</el-button>
            <el-button v-if="row.accept_status === 'pending'" link type="danger" size="small" @click="respond(row, false)">拒绝并说明</el-button>
            <el-button link type="primary" size="small" @click="router.push('/setl-qc/audit')">下钻清单详情</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../../api/client';

const router = useRouter();
const status = ref('all');
const list = ref<any[]>([]);

async function loadData() {
  const resp = await api.get('/api/setl-qc/messages', { params: { status: status.value } });
  list.value = resp.data.data;
}

async function respond(row: any, accept: boolean) {
  const { value } = await ElMessageBox.prompt(
    accept ? '请填写接受批注后的整改说明：' : '请填写拒绝接受该批注的临床理由：',
    accept ? '接受整改批注' : '拒绝批注',
    { inputValue: accept ? '已核对病程并调整结算清单编码' : '经临床复核原编码符合主诊选择原则' }
  );
  await api.post(`/api/setl-qc/messages/${row.id}/respond`, { accept, reason: value });
  ElMessage.success(accept ? '已接受批注并记录理由' : '已拒绝批注并记录说明');
  await loadData();
}

onMounted(loadData);
</script>
