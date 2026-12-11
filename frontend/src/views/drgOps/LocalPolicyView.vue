<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>本地医保政策适配规则配置</h2>
        <p>支持上海市地区医保结算规则适配：新技术除外支付、特殊药品/耗材单独追加、基础病组同病同价目录配置，并实时作用于分组测算引擎</p>
      </div>
      <div class="page-header-actions">
        <el-button type="primary" size="small" @click="openCreate">+ 新增本地政策规则</el-button>
      </div>
    </div>

    <div class="panel-card">
      <el-table :data="policies" border size="small">
        <el-table-column prop="code" label="政策编码" width="140" />
        <el-table-column prop="policy_type" label="政策类型" width="150">
          <template #default="{ row }">
            <el-tag size="small" :type="row.policy_type === 'new_tech' ? 'primary' : row.policy_type === 'special_drug_consumable' ? 'warning' : 'success'">
              {{ row.policy_type === 'new_tech' ? '新技术除外支付' : row.policy_type === 'special_drug_consumable' ? '特殊药耗追加' : '基础病组同病同价' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="name" label="政策规则名称" min-width="240" />
        <el-table-column label="匹配编码" width="180">
          <template #default="{ row }">
            <el-tag v-for="c in row.matchCodes" :key="c" size="small" effect="plain" style="margin: 2px">{{ c }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="extra_amount" label="追加额度(元)" width="110" />
        <el-table-column prop="reimburse_ratio" label="补偿比例" width="90" />
        <el-table-column prop="fixed_price" label="同病同价标准" width="115" />
        <el-table-column label="启用状态" width="90" align="center">
          <template #default="{ row }">
            <el-switch :model-value="Number(row.enabled) === 1" @change="(v: any) => togglePolicy(row, Boolean(v))" />
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="dialogVisible" title="新增本地医保政策适配规则" width="520px">
      <el-form label-width="110px" size="small">
        <el-form-item label="政策类型">
          <el-select v-model="form.policy_type" style="width: 100%">
            <el-option label="新技术除外支付" value="new_tech" />
            <el-option label="特殊药品耗材追加" value="special_drug_consumable" />
            <el-option label="基础病组同病同价" value="base_group_same_price" />
          </el-select>
        </el-form-item>
        <el-form-item label="政策编码"><el-input v-model="form.code" placeholder="SH-POL-2026-04" /></el-form-item>
        <el-form-item label="政策名称"><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="匹配编码(逗号分)"><el-input v-model="form.codesStr" placeholder="如 50.2200,HC29" /></el-form-item>
        <el-form-item label="追加金额(元)"><el-input-number v-model="form.extra_amount" :min="0" /></el-form-item>
        <el-form-item label="补偿比例"><el-input-number v-model="form.reimburse_ratio" :min="0.1" :max="1" :step="0.05" /></el-form-item>
        <el-form-item label="规则说明"><el-input v-model="form.description" type="textarea" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="savePolicy">保存规则</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';

const policies = ref<any[]>([]);
const dialogVisible = ref(false);
const form = reactive({ policy_type: 'new_tech', code: '', name: '', codesStr: '', extra_amount: 5000, reimburse_ratio: 0.85, description: '' });

async function loadData() {
  const resp = await api.get('/api/drg/inpatient/policies');
  policies.value = resp.data.data;
}

function openCreate() {
  Object.assign(form, { policy_type: 'new_tech', code: `SH-NT-${Date.now().toString().slice(-4)}`, name: '', codesStr: '00.3901', extra_amount: 8000, reimburse_ratio: 0.85, description: '' });
  dialogVisible.value = true;
}

async function savePolicy() {
  await api.post('/api/drg/inpatient/policies', {
    ...form,
    matchCodes: form.codesStr.split(',').map((s) => s.trim()).filter(Boolean),
  });
  ElMessage.success('本地政策规则已新增并生效');
  dialogVisible.value = false;
  await loadData();
}

async function togglePolicy(row: any, enabled: boolean) {
  await api.put(`/api/drg/inpatient/policies/${row.id}`, { enabled: enabled ? 1 : 0 });
  row.enabled = enabled ? 1 : 0;
  ElMessage.success(`规则已${enabled ? '启用' : '停用'}`);
}

onMounted(loadData);
</script>
