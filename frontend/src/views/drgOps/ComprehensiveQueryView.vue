<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>综合查询与下载（病例明细 &amp; 标准指标集模板）</h2>
        <p>支持全院病例多维度多条件筛选与导出，提供 DRG 标准指标集自定义勾选导出与模板持久化保存</p>
      </div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="tab">
        <!-- Tab 1: 病例数据综合查询与下载 -->
        <el-tab-pane label="病例数据综合查询与下载" name="cases">
          <div class="filter-bar">
            <el-select v-model="q.deptCode" clearable placeholder="科室" style="width: 150px" @change="loadCases">
              <el-option v-for="d in depts" :key="d.code" :label="d.name" :value="d.code" />
            </el-select>
            <el-select v-model="q.caseType" clearable placeholder="病例类型" style="width: 130px" @change="loadCases">
              <el-option label="正常倍率" value="normal" />
              <el-option label="费用极高" value="high_outlier" />
              <el-option label="费用极低" value="low_outlier" />
              <el-option label="未入组" value="ungrouped" />
            </el-select>
            <el-select v-model="q.insutype" clearable placeholder="险种" style="width: 120px" @change="loadCases">
              <el-option label="职工医保" value="310" />
              <el-option label="居民医保" value="390" />
              <el-option label="公务员补助" value="320" />
            </el-select>
            <el-input v-model="q.drgCode" placeholder="DRG编码(如HB19)" style="width: 145px" clearable @keyup.enter="loadCases" />
            <el-date-picker v-model="q.startDate" type="date" value-format="YYYY-MM-DD" placeholder="入院起期" style="width: 135px" clearable @change="loadCases" />
            <el-date-picker v-model="q.endDate" type="date" value-format="YYYY-MM-DD" placeholder="入院止期" style="width: 135px" clearable @change="loadCases" />
            <el-input v-model="q.keyword" placeholder="患者姓名/病案号/主诊断" style="width: 190px" clearable @keyup.enter="loadCases" />
            <el-button type="primary" @click="loadCases">查询</el-button>
            <el-button type="warning" plain @click="exportFilteredCases">按筛选条件导出 Excel</el-button>
          </div>
          <el-table :data="cases" border size="small">
            <el-table-column prop="medcasno" label="病案号" width="120" />
            <el-table-column prop="psn_name" label="患者姓名" width="90" />
            <el-table-column prop="dscg_dept_name" label="出院科室" width="125" />
            <el-table-column prop="doctor_name" label="主诊医生" width="85" />
            <el-table-column prop="main_diag_name" label="主要诊断" min-width="150" show-overflow-tooltip />
            <el-table-column prop="drg_code" label="DRG编码" width="85" />
            <el-table-column prop="rw" label="RW" width="70" />
            <el-table-column prop="total_fee" label="总费用(元)" width="100" />
            <el-table-column prop="surplus_amt" label="结余(元)" width="100">
              <template #default="{ row }">
                <span :style="{ color: Number(row.surplus_amt) >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.surplus_amt }}</span>
              </template>
            </el-table-column>
            <el-table-column prop="act_ipt_days" label="住院日" width="70" />
          </el-table>
          <div style="margin-top: 10px; display: flex; justify-content: flex-end">
            <el-pagination v-model:current-page="q.page" v-model:page-size="q.pageSize" :total="caseTotal" layout="total, prev, pager, next" @change="loadCases" />
          </div>
        </el-tab-pane>

        <!-- Tab 2: 指标综合查询与模板保存 -->
        <el-tab-pane label="DRG 标准指标集查询与模板导出" name="indicators">
          <div class="filter-bar">
            <span>已存模板：</span>
            <el-tag
              v-for="tpl in templates"
              :key="tpl.id"
              closable
              effect="plain"
              style="cursor: pointer"
              @click="applyTemplate(tpl)"
              @close="deleteTemplate(tpl.id)"
            >
              {{ tpl.name }}
            </el-tag>
            <el-button size="small" type="primary" plain @click="tplDialog = true">+ 保存当前指标为模板</el-button>
            <el-button size="small" type="warning" @click="exportIndicators">按勾选指标导出 Excel</el-button>
          </div>
          <div style="margin-bottom: 12px; padding: 10px; background: #f8fafc; border-radius: 4px">
            <el-checkbox-group v-model="selectedInds">
              <el-checkbox v-for="col in allIndCols" :key="col.key" :value="col.key">{{ col.label }}</el-checkbox>
            </el-checkbox-group>
          </div>
          <el-table :data="indicatorRows" border size="small">
            <el-table-column prop="dept_name" label="科室名称" width="150" fixed />
            <el-table-column v-for="col in activeIndCols" :key="col.key" :prop="col.key" :label="col.label" min-width="105" />
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>

    <el-dialog v-model="tplDialog" title="保存自定义指标导出模板" width="420px">
      <el-form label-width="80px">
        <el-form-item label="模板名称"><el-input v-model="tplName" placeholder="如：手术科室重点成本监控模板" /></el-form-item>
        <el-form-item label="备注说明"><el-input v-model="tplDesc" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="tplDialog = false">取消</el-button>
        <el-button type="primary" @click="saveTemplate">保存模板</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api, downloadFile } from '../../api/client';
import { useAuthStore } from '../../stores/auth';

const auth = useAuthStore();
const depts = computed(() => auth.orgData?.depts || []);
const tab = ref('cases');
const q = reactive({ deptCode: '', drgCode: '', caseType: '', insutype: '', startDate: '', endDate: '', keyword: '', page: 1, pageSize: 15 });
const cases = ref<any[]>([]);
const caseTotal = ref(0);

const indicatorRows = ref<any[]>([]);
const templates = ref<any[]>([]);
const tplDialog = ref(false);
const tplName = ref('');
const tplDesc = ref('');

const allIndCols = [
  { key: 'case_count', label: '病例数' },
  { key: 'drg_groups', label: 'DRG组数' },
  { key: 'total_rw', label: '总权重' },
  { key: 'cmi', label: 'CMI' },
  { key: 'total_fee', label: '总费用' },
  { key: 'avg_fee', label: '次均费用' },
  { key: 'avg_days', label: '均住院日' },
  { key: 'total_surplus', label: '总结余' },
  { key: 'time_index', label: '时间消耗指数' },
  { key: 'cost_index', label: '费用消耗指数' },
  { key: 'drug_ratio', label: '药占比%' },
  { key: 'consumable_ratio', label: '耗占比%' },
  { key: 'exam_ratio', label: '检查检验占比%' },
  { key: 'high_outlier_ratio', label: '高倍率%' },
  { key: 'low_risk_death_rate', label: '中低风险死亡%' },
];
const selectedInds = ref<string[]>(['case_count', 'drg_groups', 'cmi', 'total_rw', 'total_surplus', 'avg_fee', 'time_index', 'cost_index']);
const activeIndCols = computed(() => allIndCols.filter((c) => selectedInds.value.includes(c.key)));

async function loadCases() {
  const resp = await api.get('/api/drg/analytics/cases', { params: q });
  cases.value = resp.data.data.list;
  caseTotal.value = resp.data.data.total;
}

function exportFilteredCases() {
  const qs = new URLSearchParams();
  if (q.deptCode) qs.set('deptCode', q.deptCode);
  if (q.drgCode) qs.set('drgCode', q.drgCode);
  if (q.caseType) qs.set('caseType', q.caseType);
  if (q.insutype) qs.set('insutype', q.insutype);
  if (q.startDate) qs.set('startDate', q.startDate);
  if (q.endDate) qs.set('endDate', q.endDate);
  if (q.keyword) qs.set('keyword', q.keyword);
  const queryStr = qs.toString();
  downloadFile(`/api/drg/analytics/cases/export${queryStr ? `?${queryStr}` : ''}`, '全院DRG病例综合查询.xlsx');
}

async function loadTemplates() {
  const resp = await api.get('/api/drg/analytics/indicator-templates');
  templates.value = resp.data.data;
}

function applyTemplate(tpl: any) {
  selectedInds.value = tpl.indicators || [];
  ElMessage.info(`已应用模板「${tpl.name}」`);
}

async function saveTemplate() {
  if (!tplName.value.trim()) {
    ElMessage.warning('请输入模板名称');
    return;
  }
  await api.post('/api/drg/analytics/indicator-templates', { name: tplName.value, description: tplDesc.value, indicators: selectedInds.value });
  ElMessage.success('指标模板已保存');
  tplDialog.value = false;
  tplName.value = '';
  tplDesc.value = '';
  await loadTemplates();
}

async function deleteTemplate(id: string) {
  await api.delete(`/api/drg/analytics/indicator-templates/${id}`);
  await loadTemplates();
}

function exportIndicators() {
  downloadFile('/api/drg/analytics/indicators/export', 'DRG标准指标导出.xlsx', 'post', {
    indicators: selectedInds.value,
    rows: indicatorRows.value,
  });
}

onMounted(async () => {
  if (!auth.orgData) await auth.loadOrgData();
  await Promise.all([loadCases(), loadTemplates(), api.get('/api/drg/analytics/indicators').then((r) => (indicatorRows.value = r.data.data))]);
});
</script>
