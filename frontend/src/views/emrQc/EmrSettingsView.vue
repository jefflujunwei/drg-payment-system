<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>病案首页质控系统设置</h2>
        <p>完整配置病案质控规则（在院/出院/病案首页及批量启停）、预置批注类型、质检结果排序、问题病案分级及实时嵌入个性化展示</p>
      </div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="tab">
        <!-- Item 27: 病案质控规则 -->
        <el-tab-pane label="病案质控规则" name="rules">
          <div class="filter-bar">
            <el-radio-group v-model="sceneFilter" size="small" @change="loadRules">
              <el-radio-button value="">全部首页形态</el-radio-button>
              <el-radio-button value="in_emr">在院电子病历首页</el-radio-button>
              <el-radio-button value="out_emr">出院电子病历首页</el-radio-button>
              <el-radio-button value="emr_homepage">病案首页</el-radio-button>
            </el-radio-group>
            <el-button type="success" size="small" :disabled="selectedRuleIds.length === 0" @click="batchToggle(1)">批量启用 ({{ selectedRuleIds.length }})</el-button>
            <el-button type="danger" plain size="small" :disabled="selectedRuleIds.length === 0" @click="batchToggle(0)">批量停用</el-button>
          </div>
          <el-table :data="rules" border size="small" @selection-change="(rows: any[]) => (selectedRuleIds = rows.map((r) => r.id))">
            <el-table-column type="selection" width="45" />
            <el-table-column prop="rule_code" label="规则编码" width="110" />
            <el-table-column prop="rule_name" label="规则名称" min-width="240" />
            <el-table-column prop="scene" label="适用首页阶段" width="140">
              <template #default="{ row }">
                <el-tag size="small">{{ row.scene === 'in_emr' ? '在院电子病历首页' : row.scene === 'out_emr' ? '出院电子病历首页' : '病案首页' }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="severity" label="默认分级" width="100" />
            <el-table-column label="启停开关" width="95" align="center">
              <template #default="{ row }">
                <el-switch :model-value="Number(row.enabled) === 1" @change="(v: any) => toggleSingle(row, Boolean(v))" />
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- Item 28: 批注设置 -->
        <el-tab-pane label="批注设置" name="presets">
          <div class="filter-bar">
            <el-input v-model="presetForm.category" size="small" placeholder="批注分类" style="width: 140px" />
            <el-input v-model="presetForm.title" size="small" placeholder="常见批注标题" style="width: 180px" />
            <el-input v-model="presetForm.template_text" size="small" placeholder="快捷批注模板内容" style="width: 280px" />
            <el-button type="primary" size="small" @click="addPreset">+ 新增预置批注</el-button>
          </div>
          <el-table :data="presets" border size="small">
            <el-table-column prop="category" label="分类" width="140" />
            <el-table-column prop="title" label="快捷标题" width="180" />
            <el-table-column prop="template_text" label="模板正文" />
            <el-table-column label="操作" width="80">
              <template #default="{ row }"><el-button link type="danger" size="small" @click="delPreset(row.id)">删除</el-button></template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- Item 29: 质检结果排序设置 -->
        <el-tab-pane label="质检结果排序设置" name="sort">
          <el-table :data="ruleSort" border size="small" style="max-width: 640px">
            <el-table-column prop="label" label="规则分类名称" />
            <el-table-column prop="category" label="分类编码" width="140" />
            <el-table-column label="展示顺序号" width="160">
              <template #default="{ row }"><el-input-number v-model="row.order" :min="1" :max="10" size="small" /></template>
            </el-table-column>
          </el-table>
          <el-button type="primary" size="small" style="margin-top: 12px" @click="saveSort">保存排序设置</el-button>
        </el-tab-pane>

        <!-- Item 30: 问题病案分级设置 -->
        <el-tab-pane label="问题病案分级设置" name="grading">
          <el-form label-width="130px" size="small" style="max-width: 680px">
            <el-form-item label="分级策略模式">
              <el-radio-group v-model="grading.mode">
                <el-radio value="by_grouping_impact">默认按对 DRG 入组影响分级</el-radio>
                <el-radio value="custom">按自定义问题类型映射分级</el-radio>
              </el-radio-group>
            </el-form-item>
            <el-form-item v-for="lv in grading.levels || []" :key="lv.code" :label="lv.name">
              <el-checkbox-group v-model="lv.ruleCategories">
                <el-checkbox value="grouping">分组影响类</el-checkbox>
                <el-checkbox value="coding">编码准确类</el-checkbox>
                <el-checkbox value="logic">逻辑校验类</el-checkbox>
                <el-checkbox value="completeness">完整性类</el-checkbox>
                <el-checkbox value="normative">规范性类</el-checkbox>
                <el-checkbox value="fee">费用结构类</el-checkbox>
              </el-checkbox-group>
            </el-form-item>
            <el-button type="primary" size="small" @click="saveGrading">保存分级设置</el-button>
          </el-form>
        </el-tab-pane>

        <!-- Item 31: 个性化设置 -->
        <el-tab-pane label="嵌入页个性化设置" name="pers">
          <el-form label-width="190px" size="small" style="max-width: 520px">
            <el-form-item label="实时质控页展示预计结余"><el-switch v-model="pers.showSurplus" /></el-form-item>
            <el-form-item label="实时质控页展示权重 RW"><el-switch v-model="pers.showRw" /></el-form-item>
            <el-form-item label="展示费用结构标杆雷达图"><el-switch v-model="pers.showBenchmarkChart" /></el-form-item>
            <el-form-item label="展示国家版 CC/MCC 标识"><el-switch v-model="pers.showCcMccBadge" /></el-form-item>
            <el-form-item label="展示临床诊断差异对比"><el-switch v-model="pers.showClinicalDiff" /></el-form-item>
            <el-form-item label="病历保存时自动弹出提醒"><el-switch v-model="pers.autoPopupOnSave" /></el-form-item>
            <el-button type="primary" size="small" @click="savePers">保存个性化配置</el-button>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';

const tab = ref('rules');
const sceneFilter = ref('');
const rules = ref<any[]>([]);
const selectedRuleIds = ref<string[]>([]);
const presets = ref<any[]>([]);
const presetForm = reactive({ category: '编码规范', title: '', template_text: '' });
const ruleSort = ref<any[]>([]);
const grading = ref<any>({ mode: 'by_grouping_impact', levels: [] });
const pers = ref<any>({});

async function loadRules() {
  const resp = await api.get('/api/emr-qc/settings/rules', { params: sceneFilter.value ? { scene: sceneFilter.value } : {} });
  rules.value = resp.data.data;
}

async function toggleSingle(row: any, enabled: boolean) {
  await api.put(`/api/emr-qc/settings/rules/${row.id}`, { enabled: enabled ? 1 : 0 });
  row.enabled = enabled ? 1 : 0;
  ElMessage.success('规则状态已更新');
}

async function batchToggle(enabled: number) {
  const resp = await api.post('/api/emr-qc/settings/rules/batch-toggle', { ids: selectedRuleIds.value, enabled });
  ElMessage.success(resp.data.msg);
  await loadRules();
}

async function addPreset() {
  if (!presetForm.title) return;
  await api.post('/api/emr-qc/settings/annotation-presets', presetForm);
  presetForm.title = '';
  presetForm.template_text = '';
  ElMessage.success('预置批注已新增');
  presets.value = (await api.get('/api/emr-qc/settings/annotation-presets')).data.data;
}

async function delPreset(id: string) {
  await api.delete(`/api/emr-qc/settings/annotation-presets/${id}`);
  presets.value = (await api.get('/api/emr-qc/settings/annotation-presets')).data.data;
}

async function saveSort() {
  await api.put('/api/emr-qc/settings/rule-sort', { value: ruleSort.value });
  ElMessage.success('质检结果排序设置已保存');
}

async function saveGrading() {
  await api.put('/api/emr-qc/settings/issue-grading', { value: grading.value });
  ElMessage.success('问题病案分级设置已保存');
}

async function savePers() {
  await api.put('/api/emr-qc/settings/personalization', { value: pers.value });
  ElMessage.success('个性化展示配置已保存');
}

onMounted(async () => {
  await loadRules();
  const [p, s, g, ps] = await Promise.all([
    api.get('/api/emr-qc/settings/annotation-presets'),
    api.get('/api/emr-qc/settings/rule-sort'),
    api.get('/api/emr-qc/settings/issue-grading'),
    api.get('/api/emr-qc/settings/personalization'),
  ]);
  presets.value = p.data.data;
  ruleSort.value = s.data.data;
  grading.value = g.data.data;
  pers.value = ps.data.data;
});
</script>
