<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>医保结算清单电子化归档</h2>
        <p>支持结算清单独立电子化归档固化保存，并提供单份及批量一键 PDF 归档文件下载</p>
      </div>
      <div class="page-header-actions">
        <el-radio-group v-model="status" size="small" @change="loadData">
          <el-radio-button value="all">全部清单</el-radio-button>
          <el-radio-button value="archived">已电子归档</el-radio-button>
          <el-radio-button value="unarchived">待归档</el-radio-button>
        </el-radio-group>
        <el-button type="primary" size="small" :disabled="selectedIds.length === 0" @click="batchArchive">批量电子归档 ({{ selectedIds.length }})</el-button>
      </div>
    </div>

    <div class="panel-card">
      <el-table :data="list" border size="small" @selection-change="(rows: any[]) => (selectedIds = rows.map((r) => r.id))">
        <el-table-column type="selection" width="44" />
        <el-table-column prop="setl_id" label="结算ID" width="135" />
        <el-table-column prop="medcasno" label="病案号" width="120" />
        <el-table-column prop="psn_name" label="患者姓名" width="90" />
        <el-table-column prop="dept_name" label="科室" width="125" />
        <el-table-column prop="drg_code" label="DRG编码" width="85" />
        <el-table-column prop="total_fee" label="总费用(元)" width="100" />
        <el-table-column label="归档状态" width="105">
          <template #default="{ row }">
            <el-tag size="small" :type="row.archive_status === 'archived' ? 'success' : 'info'">
              {{ row.archive_status === 'archived' ? '已电子归档' : '未归档' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="archived_at" label="归档时间" width="160" />
        <el-table-column label="操作" width="130" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="downloadFile(`/api/setl-qc/archives/${row.id}/download`, `归档清单-${row.setl_id}.pdf`)">
              一键下载 PDF
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api, downloadFile } from '../../api/client';

const status = ref('all');
const list = ref<any[]>([]);
const selectedIds = ref<string[]>([]);

async function loadData() {
  const resp = await api.get('/api/setl-qc/archives', { params: { status: status.value } });
  list.value = resp.data.data;
}

async function batchArchive() {
  const resp = await api.post('/api/setl-qc/archives/batch', { ids: selectedIds.value });
  ElMessage.success(resp.data.msg);
  await loadData();
}

onMounted(loadData);
</script>
