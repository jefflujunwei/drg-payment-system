<template>
  <div class="bi-cockpit">
    <!-- Top Glowing Tech Banner (Matches image6 aesthetic) -->
    <div class="bi-banner">
      <div class="bi-controls">
        <el-select v-model="year" size="small" style="width: 110px" @change="loadData">
          <el-option label="2026年度" value="2026" />
          <el-option label="2025年度" value="2025" />
        </el-select>
        <el-select v-model="caseType" size="small" style="width: 135px" @change="loadData">
          <el-option label="全部病例类型" value="all" />
          <el-option label="正常倍率病例" value="normal" />
          <el-option label="费用极高病例" value="high_outlier" />
          <el-option label="费用极低病例" value="low_outlier" />
        </el-select>
      </div>
      <div class="bi-main-title">DRG 智能运营驾驶舱</div>
      <div class="bi-controls">
        <el-input v-model="rwBins" size="small" style="width: 175px" placeholder="自定义RW区间如 0,1,2,3,5">
          <template #prepend>RW区间</template>
        </el-input>
        <el-button size="small" type="primary" @click="loadData">刷新</el-button>
      </div>
    </div>

    <!-- 6 LED KPI Pedestals -->
    <div class="bi-kpi-row">
      <div class="bi-kpi-pedestal">
        <div class="bi-kpi-label">全院病例数</div>
        <div class="bi-kpi-num">{{ ov.totalCases ?? 0 }}</div>
        <div class="bi-kpi-sub">入组率 {{ ov.groupRate ?? 0 }}%</div>
      </div>
      <div class="bi-kpi-pedestal">
        <div class="bi-kpi-label">全院总结余 (元)</div>
        <div class="bi-kpi-num" :class="(ov.totalSurplus || 0) >= 0 ? 'green' : 'amber'">¥{{ Number(ov.totalSurplus || 0).toLocaleString() }}</div>
        <div class="bi-kpi-sub">费用消耗指数 {{ ov.costIndex ?? 1 }}</div>
      </div>
      <div class="bi-kpi-pedestal">
        <div class="bi-kpi-label">全院 CMI (救治难度)</div>
        <div class="bi-kpi-num">{{ ov.cmi ?? 0 }}</div>
        <div class="bi-kpi-sub">总权重 {{ ov.totalRw ?? 0 }}</div>
      </div>
      <div class="bi-kpi-pedestal">
        <div class="bi-kpi-label">DRG 病组数</div>
        <div class="bi-kpi-num">{{ ov.distinctDrgs ?? 0 }}</div>
        <div class="bi-kpi-sub">覆盖学科广度</div>
      </div>
      <div class="bi-kpi-pedestal">
        <div class="bi-kpi-label">次均住院费用</div>
        <div class="bi-kpi-num amber">¥{{ Number(ov.avgFee || 0).toLocaleString() }}</div>
        <div class="bi-kpi-sub">平均住院日 {{ ov.avgDays ?? 0 }} 天</div>
      </div>
      <div class="bi-kpi-pedestal">
        <div class="bi-kpi-label">时间消耗 / 中低风险死亡率</div>
        <div class="bi-kpi-num green">{{ ov.timeIndex ?? 1 }} / {{ ov.lowRiskDeathRate ?? 0 }}%</div>
        <div class="bi-kpi-sub">质量效率核心指标</div>
      </div>
    </div>

    <!-- Main BI Grid (All charts wrapped in EChartBox for Zoom + PNG Download) -->
    <div class="bi-grid-2">
      <div class="bi-card">
        <EChartBox title="全院超支结余与高低倍率趋势（点击可下钻）" :option="surplusTrendOpt" height="270px" @chart-click="drillToCases" />
      </div>
      <div class="bi-card">
        <EChartBox title="全院科室超支结余分布（点击科室下钻）" :option="deptSurplusOpt" height="270px" @chart-click="drillDept" />
      </div>
      <div class="bi-card">
        <EChartBox title="全院费用构成分析（药/耗/检/医服金额占比）" :option="expenseOpt" height="260px" />
      </div>
      <div class="bi-card">
        <EChartBox title="病例类型分布（正常/高倍率/低倍率/未入组·点击下钻）" :option="caseTypeDistOpt" height="260px" @chart-click="drillCaseType" />
      </div>
      <div class="bi-card">
        <EChartBox title="药占比 / 耗占比 / 检查检验 / 医疗服务占比月度趋势" :option="feeRatioTrendOpt" height="260px" />
      </div>
      <div class="bi-card">
        <EChartBox title="全院资源使用效率分析（次均费用/住院日·与去年同期对比）" :option="efficiencyYoYOpt" height="260px" />
      </div>
      <div class="bi-card">
        <EChartBox title="全院 CMI 救治难度趋势（同比）" :option="cmiTrendOpt" height="255px" />
      </div>
      <div class="bi-card">
        <EChartBox title="自定义 RW 区间病组分布（点击区间下钻对应病组）" :option="rwDistOpt" height="255px" @chart-click="drillRw" />
      </div>
    </div>

    <!-- Drilldown Drawer -->
    <el-drawer v-model="drillVisible" :title="drillTitle" size="58%">
      <el-table :data="drillRows" border size="small">
        <el-table-column prop="medcasno" label="病案号" width="125" />
        <el-table-column prop="psn_name" label="姓名" width="90" />
        <el-table-column prop="dscg_dept_name" label="出院科室" width="130" />
        <el-table-column prop="drg_code" label="DRG组" width="85" />
        <el-table-column prop="rw" label="RW" width="70" />
        <el-table-column prop="total_fee" label="总费用(元)" width="105" />
        <el-table-column prop="surplus_amt" label="结余(元)" width="105">
          <template #default="{ row }">
            <span :style="{ color: Number(row.surplus_amt) >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.surplus_amt }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="main_diag_name" label="主要诊断" show-overflow-tooltip />
      </el-table>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { api } from '../../api/client';
import EChartBox from '../../components/EChartBox.vue';

const year = ref('2026');
const caseType = ref('all');
const rwBins = ref('0,1,2,3,5');
const data = ref<any>({ overview: {}, monthlyTrend: [], deptSurplusDist: [], caseTypeDist: [], expenseComposition: [], rwDistribution: [] });

const drillVisible = ref(false);
const drillTitle = ref('');
const drillRows = ref<any[]>([]);

const ov = computed(() => data.value.overview || {});

async function loadData() {
  const resp = await api.get('/api/drg/analytics/cockpit', {
    params: { year: year.value, caseType: caseType.value, rwBins: rwBins.value },
  });
  data.value = resp.data.data;
}

async function drillToCases() {
  const resp = await api.get('/api/drg/analytics/cases', { params: { pageSize: 40 } });
  drillTitle.value = '全院病例明细下钻';
  drillRows.value = resp.data.data.list || [];
  drillVisible.value = true;
}

async function drillDept(params: any) {
  const dept = (data.value.deptSurplusDist || []).find((d: any) => d.deptName === params.name);
  if (!dept) return;
  const resp = await api.get('/api/drg/analytics/cases', { params: { deptCode: dept.deptCode, pageSize: 50 } });
  drillTitle.value = `科室下钻：${dept.deptName}（结余 ¥${dept.surplus}）`;
  drillRows.value = resp.data.data.list || [];
  drillVisible.value = true;
}

async function drillRw(params: any) {
  const bin = (data.value.rwDistribution || [])[params.dataIndex];
  if (!bin) return;
  const resp = await api.get('/api/drg/analytics/cases', { params: { pageSize: 180 } });
  const all = resp.data.data.list || [];
  drillRows.value = all.filter((c: any) => Number(c.rw) >= bin.min && (bin.max === null || Number(c.rw) < bin.max));
  drillTitle.value = `RW 区间 ${bin.range} 病例下钻（覆盖病组：${bin.drgCodes.join(', ') || '无'}）`;
  drillVisible.value = true;
}

async function drillCaseType(params: any) {
  const item = (data.value.caseTypeDist || [])[params.dataIndex];
  if (!item) return;
  const resp = await api.get('/api/drg/analytics/cases', { params: { caseType: item.type, pageSize: 60 } });
  drillTitle.value = `病例类型下钻：${item.label}（共 ${item.count} 例）`;
  drillRows.value = resp.data.data.list || [];
  drillVisible.value = true;
}

const caseTypeDistOpt = computed(() => {
  const list = data.value.caseTypeDist || [];
  return {
    tooltip: { trigger: 'item', formatter: '{b}: {c}例 ({d}%)' },
    legend: { orient: 'vertical', right: 12, top: 'center', itemGap: 10, textStyle: { fontSize: 12 } },
    series: [
      {
        type: 'pie',
        radius: ['42%', '68%'],
        center: ['33%', '50%'],
        avoidLabelOverlap: true,
        label: { show: true, position: 'inside', formatter: '{d}%', fontSize: 11, color: '#fff' },
        labelLine: { show: false },
        data: list.map((x: any) => ({ name: x.label, value: x.count })),
      },
    ],
  };
});

const feeRatioTrendOpt = computed(() => {
  const t = data.value.monthlyTrend || [];
  return {
    tooltip: { trigger: 'axis' },
    legend: { data: ['药占比%', '耗占比%', '检查检验占比%', '医疗服务占比%'], top: 0 },
    grid: { left: 45, right: 20, top: 32, bottom: 26 },
    xAxis: { type: 'category', data: t.map((x: any) => x.month.slice(5) + '月') },
    yAxis: { type: 'value', name: '%' },
    series: [
      { name: '药占比%', type: 'line', smooth: true, data: t.map((x: any) => x.drugRatio) },
      { name: '耗占比%', type: 'line', smooth: true, data: t.map((x: any) => x.consumableRatio) },
      { name: '检查检验占比%', type: 'line', smooth: true, data: t.map((x: any) => x.examRatio) },
      { name: '医疗服务占比%', type: 'line', smooth: true, data: t.map((x: any) => x.medicalRatio) },
    ],
  };
});

const surplusTrendOpt = computed(() => {
  const t = data.value.monthlyTrend || [];
  return {
    tooltip: { trigger: 'axis' },
    legend: { data: ['月度结余(元)', '高倍率占比(%)', '低倍率占比(%)'], top: 0 },
    grid: { left: 55, right: 48, top: 32, bottom: 26 },
    xAxis: { type: 'category', data: t.map((x: any) => x.month.slice(5) + '月') },
    yAxis: [{ type: 'value', name: '元' }, { type: 'value', name: '%' }],
    series: [
      { name: '月度结余(元)', type: 'bar', data: t.map((x: any) => x.surplus), itemStyle: { color: (p: any) => (p.value >= 0 ? '#2684ff' : '#ff4d4f') } },
      { name: '高倍率占比(%)', type: 'line', yAxisIndex: 1, smooth: true, data: t.map((x: any) => x.highOutlierRate), itemStyle: { color: '#f59e0b' } },
      { name: '低倍率占比(%)', type: 'line', yAxisIndex: 1, smooth: true, data: t.map((x: any) => x.lowOutlierRate), itemStyle: { color: '#10b981' } },
    ],
  };
});

const deptSurplusOpt = computed(() => {
  const list = data.value.deptSurplusDist || [];
  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 55, right: 20, top: 18, bottom: 48 },
    xAxis: { type: 'category', data: list.map((d: any) => d.deptName), axisLabel: { rotate: 22, fontSize: 11 } },
    yAxis: { type: 'value', name: '结余(元)' },
    series: [
      {
        name: '科室结余',
        type: 'bar',
        data: list.map((d: any) => d.surplus),
        itemStyle: { color: (p: any) => (p.value >= 0 ? '#16a34a' : '#ef4444') },
      },
    ],
  };
});

const expenseOpt = computed(() => {
  const list = data.value.expenseComposition || [];
  return {
    tooltip: { trigger: 'item', formatter: '{b}: ¥{c} ({d}%)' },
    legend: { orient: 'vertical', right: 12, top: 'center', itemGap: 10, textStyle: { fontSize: 12 } },
    series: [
      {
        type: 'pie',
        radius: ['42%', '68%'],
        center: ['33%', '50%'],
        avoidLabelOverlap: true,
        label: { show: true, position: 'inside', formatter: '{d}%', fontSize: 11, color: '#fff' },
        labelLine: { show: false },
        data: list.map((e: any) => ({ name: e.name, value: e.amount })),
      },
    ],
  };
});

const efficiencyYoYOpt = computed(() => {
  const t = data.value.monthlyTrend || [];
  return {
    tooltip: { trigger: 'axis' },
    legend: { data: ['本期次均费用', '去年同期次均费用', '本期平均住院日', '去年同期住院日'], top: 0 },
    grid: { left: 55, right: 45, top: 34, bottom: 26 },
    xAxis: { type: 'category', data: t.map((x: any) => x.month.slice(5) + '月') },
    yAxis: [{ type: 'value', name: '元' }, { type: 'value', name: '天' }],
    series: [
      { name: '本期次均费用', type: 'bar', data: t.map((x: any) => x.avgFee), itemStyle: { color: '#2684ff' } },
      { name: '去年同期次均费用', type: 'bar', data: t.map((x: any) => x.prevAvgFee), itemStyle: { color: '#94a3b8' } },
      { name: '本期平均住院日', type: 'line', yAxisIndex: 1, data: t.map((x: any) => x.avgDays), itemStyle: { color: '#f59e0b' } },
      { name: '去年同期住院日', type: 'line', yAxisIndex: 1, lineStyle: { type: 'dashed' }, data: t.map((x: any) => x.prevAvgDays), itemStyle: { color: '#10b981' } },
    ],
  };
});

const cmiTrendOpt = computed(() => {
  const t = data.value.monthlyTrend || [];
  return {
    tooltip: { trigger: 'axis' },
    legend: { data: ['本期 CMI', '去年同期 CMI'], top: 0 },
    grid: { left: 45, right: 20, top: 32, bottom: 26 },
    xAxis: { type: 'category', data: t.map((x: any) => x.month.slice(5) + '月') },
    yAxis: { type: 'value', name: 'CMI' },
    series: [
      { name: '本期 CMI', type: 'line', smooth: true, areaStyle: { opacity: 0.2 }, data: t.map((x: any) => x.cmi), itemStyle: { color: '#2684ff' } },
      { name: '去年同期 CMI', type: 'line', smooth: true, lineStyle: { type: 'dashed' }, data: t.map((x: any) => x.prevCmi), itemStyle: { color: '#10b981' } },
    ],
  };
});

const rwDistOpt = computed(() => {
  const list = data.value.rwDistribution || [];
  return {
    tooltip: { trigger: 'axis' },
    legend: { data: ['病例数', 'DRG病组数'], top: 0 },
    grid: { left: 45, right: 45, top: 32, bottom: 26 },
    xAxis: { type: 'category', data: list.map((x: any) => `RW ${x.range}`) },
    yAxis: [{ type: 'value', name: '例' }, { type: 'value', name: '组' }],
    series: [
      { name: '病例数', type: 'bar', data: list.map((x: any) => x.caseCount), itemStyle: { color: '#3b82f6' } },
      { name: 'DRG病组数', type: 'line', yAxisIndex: 1, data: list.map((x: any) => x.drgCount), itemStyle: { color: '#f59e0b' } },
    ],
  };
});

onMounted(loadData);
</script>

<style scoped>
.bi-banner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 16px;
  margin-bottom: 12px;
  background: linear-gradient(90deg, rgba(14, 52, 118, 0.7), rgba(19, 82, 178, 0.85), rgba(14, 52, 118, 0.7));
  border: 1px solid #1d64c8;
  border-radius: 6px;
}
.bi-main-title {
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 3px;
  color: #ffffff;
  text-shadow: 0 0 12px rgba(0, 212, 255, 0.7);
}
.bi-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}
.bi-kpi-row {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 10px;
  margin-bottom: 12px;
}
.bi-kpi-label { font-size: 12px; color: #9fd4ff; margin-bottom: 4px; }
.bi-kpi-sub { font-size: 11px; color: #7fa7d9; margin-top: 4px; }
.bi-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
</style>
