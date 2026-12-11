<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>科室综合分析（对比分析 &amp; 科室主页）</h2>
        <p>支持按出院科室/管理科室维度切换、六大场景主题对比、科室目标与标杆对比及下钻医疗组/医生/病组明细</p>
      </div>
      <div class="page-header-actions">
        <el-radio-group v-model="dimension" size="small" @change="loadData">
          <el-radio-button value="discharge">出院科室维度</el-radio-button>
          <el-radio-button value="mgmt">管理科室维度</el-radio-button>
        </el-radio-group>
        <el-select v-model="theme" size="small" style="width: 150px" @change="loadData">
          <el-option label="综合运行指标主题" value="overview" />
          <el-option label="超支结余主题" value="surplus" />
          <el-option label="费用构成主题" value="expense" />
          <el-option label="出院带药/不合理入院" value="risk" />
          <el-option label="运行目标监控" value="target" />
        </el-select>
        <el-popover placement="bottom" width="240" trigger="click">
          <template #reference><el-button size="small" plain>列字段快捷筛选</el-button></template>
          <el-checkbox-group v-model="visibleCols" style="display: flex; flex-direction: column; gap: 6px">
            <el-checkbox value="target">运行指标与目标对标</el-checkbox>
            <el-checkbox value="surplus">超支结余分析</el-checkbox>
            <el-checkbox value="expense">费用构成与风险行为</el-checkbox>
          </el-checkbox-group>
        </el-popover>
        <el-button type="warning" plain size="small" @click="exportExcel">导出科室分析</el-button>
      </div>
    </div>

    <div class="qc-callout success" v-if="summaryText"><b>智能分析总结：</b>{{ summaryText }}</div>

    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px">
      <EChartBox title="各科室 DRG 结余与总费用对比" :option="barOption" height="260px" />
      <EChartBox title="科室实际 CMI vs 目标 CMI / 标杆 CMI 对标" :option="cmiOption" height="260px" />
    </div>

    <div class="panel-card">
      <el-table :data="list" border size="small" show-summary>
        <el-table-column prop="deptName" label="科室名称" width="150" fixed />
        <el-table-column prop="caseCount" label="病例数" width="80" sortable />
        <el-table-column prop="drgCount" label="DRG组数" width="85" sortable />
        <el-table-column v-if="visibleCols.includes('target')" label="运行指标与目标对标">
          <el-table-column prop="cmi" label="实际CMI" width="85" sortable />
          <el-table-column prop="targetCmi" label="目标CMI" width="85" />
          <el-table-column prop="benchmarkCmi" label="标杆CMI" width="85" />
        </el-table-column>
        <el-table-column v-if="visibleCols.includes('surplus')" label="超支结余分析">
          <el-table-column prop="totalFee" label="总费用(元)" width="110" sortable />
          <el-table-column prop="avgFee" label="次均费用" width="95" sortable />
          <el-table-column prop="totalSurplus" label="总结余(元)" width="110" sortable>
            <template #default="{ row }">
              <span :style="{ color: row.totalSurplus >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.totalSurplus }}</span>
            </template>
          </el-table-column>
        </el-table-column>
        <el-table-column v-if="visibleCols.includes('expense')" label="费用构成与风险行为">
          <el-table-column prop="drugRatio" label="药占比%" width="82" />
          <el-table-column prop="consumableRatio" label="耗占比%" width="82" />
          <el-table-column prop="takeHomeDrugCount" label="出院带药" width="82" />
          <el-table-column prop="unreasonableAdmCount" label="疑似不合理入院" width="115" />
        </el-table-column>
        <el-table-column label="操作" width="110" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openDeptHome(row)">进入科室主页</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- Dept Homepage Drawer -->
    <el-drawer v-model="homeVisible" :title="`科室主页 — ${deptHome?.deptName || ''}`" size="68%">
      <el-tabs v-if="deptHome" v-model="homeTab">
        <el-tab-pane label="医疗组指标对比" name="medGroups">
          <el-table :data="deptHome.medGroups" border size="small">
            <el-table-column prop="name" label="医疗组" />
            <el-table-column prop="count" label="病例数" width="85" />
            <el-table-column prop="cmi" label="CMI" width="80" />
            <el-table-column prop="avgFee" label="次均费用" width="105" />
            <el-table-column prop="avgDays" label="平均住院日" width="100" />
            <el-table-column prop="surplus" label="结余(元)" width="110" />
          </el-table>
        </el-tab-pane>
        <el-tab-pane label="医生指标对比" name="doctors">
          <el-table :data="deptHome.doctors" border size="small">
            <el-table-column prop="name" label="主诊医生" />
            <el-table-column prop="count" label="病例数" width="85" />
            <el-table-column prop="cmi" label="CMI" width="80" />
            <el-table-column prop="avgFee" label="次均费用" width="105" />
            <el-table-column prop="surplus" label="结余(元)" width="110" />
          </el-table>
        </el-tab-pane>
        <el-tab-pane label="科室病组分布" name="drgGroups">
          <el-table :data="deptHome.drgGroups" border size="small">
            <el-table-column prop="code" label="DRG编码" width="100" />
            <el-table-column prop="name" label="DRG名称" />
            <el-table-column prop="count" label="例数" width="75" />
            <el-table-column prop="avgFee" label="次均费用" width="100" />
            <el-table-column prop="surplus" label="结余(元)" width="105" />
          </el-table>
        </el-tab-pane>
        <el-tab-pane label="科室全部病例" name="cases">
          <div style="margin-bottom: 8px; display: flex; justify-content: flex-end">
            <el-button size="small" type="warning" plain @click="downloadFile(`/api/drg/analytics/cases/export?deptCode=${deptHome.deptCode}`, `${deptHome.deptName}-病例明细.xlsx`)">下载本科室全部病例 Excel</el-button>
          </div>
          <el-table :data="deptHome.cases" border size="small" max-height="420">
            <el-table-column prop="medcasno" label="病案号" width="120" />
            <el-table-column prop="psn_name" label="姓名" width="85" />
            <el-table-column prop="doctor_name" label="医生" width="85" />
            <el-table-column prop="drg_code" label="DRG" width="80" />
            <el-table-column prop="total_fee" label="总费用" width="95" />
            <el-table-column prop="surplus_amt" label="结余" width="95" />
            <el-table-column prop="main_diag_name" label="主诊断" show-overflow-tooltip />
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { api, downloadFile } from '../../api/client';
import EChartBox from '../../components/EChartBox.vue';

const dimension = ref('discharge');
const theme = ref('overview');
const visibleCols = ref<string[]>(['target', 'surplus', 'expense']);
const list = ref<any[]>([]);
const summaryText = ref('');
const homeVisible = ref(false);
const homeTab = ref('medGroups');
const deptHome = ref<any>(null);

async function loadData() {
  const resp = await api.get('/api/drg/analytics/departments', { params: { dimension: dimension.value, theme: theme.value } });
  list.value = resp.data.data.list;
  summaryText.value = resp.data.data.summaryText;
}

async function openDeptHome(row: any) {
  const resp = await api.get(`/api/drg/analytics/departments/${row.deptCode}`);
  deptHome.value = resp.data.data;
  homeTab.value = 'medGroups';
  homeVisible.value = true;
}

function exportExcel() {
  downloadFile('/api/drg/analytics/departments/export', '科室DRG综合分析.xlsx');
}

const barOption = computed(() => ({
  tooltip: { trigger: 'axis' },
  grid: { left: 66, right: 24, top: 32, bottom: 58 },
  xAxis: { type: 'category', data: list.value.map((d) => d.deptName), axisLabel: { rotate: 24, fontSize: 11, interval: 0 } },
  yAxis: { type: 'value', name: '结余(元)' },
  series: [{ type: 'bar', data: list.value.map((d) => ({ value: d.totalSurplus, itemStyle: { color: d.totalSurplus >= 0 ? '#16a34a' : '#ef4444' } })) }],
}));

const cmiOption = computed(() => ({
  tooltip: { trigger: 'axis' },
  legend: { data: ['实际CMI', '目标CMI', '标杆CMI'], top: 2 },
  grid: { left: 48, right: 24, top: 38, bottom: 58 },
  xAxis: { type: 'category', data: list.value.map((d) => d.deptName), axisLabel: { rotate: 24, fontSize: 11, interval: 0 } },
  yAxis: { type: 'value', name: 'CMI' },
  series: [
    { name: '实际CMI', type: 'bar', data: list.value.map((d) => d.cmi), itemStyle: { color: '#2684ff' } },
    { name: '目标CMI', type: 'line', data: list.value.map((d) => d.targetCmi), itemStyle: { color: '#f59e0b' } },
    { name: '标杆CMI', type: 'line', lineStyle: { type: 'dashed' }, data: list.value.map((d) => d.benchmarkCmi), itemStyle: { color: '#10b981' } },
  ],
}));

onMounted(loadData);
</script>
