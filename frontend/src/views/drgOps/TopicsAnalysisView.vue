<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>DRG 专题分析</h2>
        <p>涵盖费用分摊分析（出院科室 vs 费用产生科室）、病例性质分析（统筹区/医保类型）、学科覆盖度（MDC 矩阵）及学科能力（优劣势象限）</p>
      </div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="tab">
        <!-- 1. 费用分摊分析 -->
        <el-tab-pane label="费用分摊分析" name="alloc">
          <EChartBox title="出院科室直接结余 vs 费用产生科室分摊结余对比" :option="allocChartOpt" height="270px" style="margin-bottom: 12px" />
          <el-table :data="costAlloc" border size="small">
            <el-table-column prop="deptName" label="科室名称" width="160" />
            <el-table-column prop="dischargeSurplus" label="出院科室DRG结余(元)" />
            <el-table-column prop="generatedFee" label="实际产生医疗费用(元)" />
            <el-table-column prop="crossDeptFee" label="跨科室协诊产生费用(元)" />
            <el-table-column prop="allocatedSurplus" label="按费用比例分摊结余(元)" />
            <el-table-column prop="surplusDiff" label="分摊前后结余差异(元)">
              <template #default="{ row }">
                <span :style="{ color: row.surplusDiff >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.surplusDiff }}</span>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- 2. 病例性质分析 -->
        <el-tab-pane label="病例性质分析（统筹区/医保类型）" name="nature">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px">
            <EChartBox title="按统筹区病例分布（含异地就医分析）" :option="poolChartOpt" height="250px" />
            <EChartBox title="按医保类型病例分布" :option="insuChartOpt" height="250px" />
          </div>
          <h4 style="margin: 8px 0">按统筹区（本地/异地就医）指标汇总</h4>
          <el-table :data="caseNature.byPoolArea" border size="small" style="margin-bottom: 14px">
            <el-table-column prop="poolarea_no" label="统筹区编码" width="120" />
            <el-table-column prop="poolarea_name" label="统筹区名称" />
            <el-table-column prop="case_count" label="病例数" width="100" />
            <el-table-column prop="avg_rw" label="平均RW" width="100" />
            <el-table-column prop="total_fee" label="总费用(元)" width="130" />
            <el-table-column prop="total_surplus" label="DRG总结余(元)" width="130" />
          </el-table>
          <h4 style="margin: 8px 0">按医保类型（险种）指标汇总</h4>
          <el-table :data="caseNature.byInsuType" border size="small">
            <el-table-column prop="insutype" label="险种编码" width="110" />
            <el-table-column prop="insutypeName" label="医保类型名称" />
            <el-table-column prop="case_count" label="病例数" width="100" />
            <el-table-column prop="avg_days" label="平均住院日" width="110" />
            <el-table-column prop="total_fee" label="总费用(元)" width="130" />
            <el-table-column prop="total_surplus" label="DRG总结余(元)" width="130" />
          </el-table>
        </el-tab-pane>

        <!-- 3. 学科覆盖度分析 -->
        <el-tab-pane label="学科覆盖度分析（MDC矩阵）" name="mdc">
          <EChartBox title="院内各 MDC 学科覆盖率与病例占比矩阵图" :option="mdcChartOpt" height="270px" style="margin-bottom: 12px" />
          <el-table :data="mdcCoverage" border size="small">
            <el-table-column prop="mdcCode" label="MDC编码" width="100" />
            <el-table-column prop="mdcName" label="学科领域名称" min-width="200" />
            <el-table-column prop="catalogDrgs" label="标准目录组数" width="110" />
            <el-table-column prop="coveredDrgs" label="本院开展组数" width="110" />
            <el-table-column prop="coverageRate" label="学科覆盖度(%)" width="120" />
            <el-table-column prop="caseCount" label="收治病例数" width="100" />
            <el-table-column prop="caseShare" label="全院占比(%)" width="105" />
            <el-table-column prop="cmi" label="学科CMI" width="90" />
          </el-table>
        </el-tab-pane>

        <!-- 4. 学科能力分析 -->
        <el-tab-pane label="学科能力分析（优劣势象限）" name="cap">
          <div class="filter-bar">
            <el-radio-group v-model="capDimension" size="small">
              <el-radio-button value="dept">科室能力矩阵</el-radio-button>
              <el-radio-button value="drg">病组能力矩阵</el-radio-button>
            </el-radio-group>
            <span style="font-size: 12px; color: #64748b">全院平均 CMI 基准线：<b>{{ capData.avgCmi }}</b></span>
          </div>
          <EChartBox :title="capDimension === 'dept' ? '科室学科能力四象限矩阵（X轴: 结余盈亏, Y轴: CMI救治难度）' : 'DRG病组学科能力四象限矩阵（X轴: 结余盈亏, Y轴: RW难度）'" :option="capChartOpt" height="310px" style="margin-bottom: 12px" />
          <el-table :data="activeCapRows" border size="small">
            <el-table-column prop="code" :label="capDimension === 'dept' ? '科室编码' : 'DRG编码'" width="105" />
            <el-table-column prop="name" :label="capDimension === 'dept' ? '科室名称' : 'DRG病组名称'" min-width="180" show-overflow-tooltip />
            <el-table-column prop="case_count" label="病例数" width="85" />
            <el-table-column prop="cmi" :label="capDimension === 'dept' ? 'CMI' : '平均RW'" width="85" />
            <el-table-column prop="surplus" label="DRG结余(元)" width="120" />
            <el-table-column v-if="capDimension === 'dept'" prop="cost_index" label="费用消耗指数" width="110" />
            <el-table-column label="学科能力象限定位" min-width="190">
              <template #default="{ row }">
                <el-tag :type="row.quadrant.includes('优势') ? 'success' : row.quadrant.includes('待优化') ? 'danger' : 'warning'">{{ row.quadrant }}</el-tag>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { api } from '../../api/client';
import EChartBox from '../../components/EChartBox.vue';

const tab = ref('alloc');
const capDimension = ref<'dept' | 'drg'>('dept');
const costAlloc = ref<any[]>([]);
const caseNature = ref<any>({ byPoolArea: [], byInsuType: [] });
const mdcCoverage = ref<any[]>([]);
const capData = ref<any>({ avgCmi: 1.5, deptQuadrant: [], drgQuadrant: [] });

const activeCapRows = computed(() => {
  if (capDimension.value === 'dept') return capData.value.deptQuadrant || [];
  const avgCmi = Number(capData.value.avgCmi || 1.5);
  return (capData.value.drgQuadrant || []).map((d: any) => ({
    ...d,
    quadrant:
      Number(d.cmi) >= avgCmi && Number(d.surplus) >= 0
        ? '优势病组（高难度高结余）'
        : Number(d.cmi) >= avgCmi && Number(d.surplus) < 0
          ? '技术攻坚病组（高难度超支）'
          : Number(d.cmi) < avgCmi && Number(d.surplus) >= 0
            ? '稳健基础病组（中低难度结余）'
            : '待优化病组（低难度超支）',
  }));
});

const allocChartOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  legend: { data: ['出院科室结余', '分摊后结余'], top: 0 },
  grid: { left: 55, right: 20, top: 32, bottom: 48 },
  xAxis: { type: 'category', data: costAlloc.value.map((x) => x.deptName), axisLabel: { rotate: 20, fontSize: 11 } },
  yAxis: { type: 'value', name: '元' },
  series: [
    { name: '出院科室结余', type: 'bar', data: costAlloc.value.map((x) => x.dischargeSurplus), itemStyle: { color: '#2684ff' } },
    { name: '分摊后结余', type: 'bar', data: costAlloc.value.map((x) => x.allocatedSurplus), itemStyle: { color: '#16a34a' } },
  ],
}));

const poolChartOpt = computed(() => ({
  tooltip: { trigger: 'item' },
  series: [{ type: 'pie', radius: ['40%', '68%'], data: (caseNature.value.byPoolArea || []).map((x: any) => ({ name: x.poolarea_name, value: x.case_count })) }],
}));

const insuChartOpt = computed(() => ({
  tooltip: { trigger: 'item' },
  series: [{ type: 'pie', radius: ['40%', '68%'], data: (caseNature.value.byInsuType || []).map((x: any) => ({ name: x.insutypeName, value: x.case_count })) }],
}));

const mdcChartOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  legend: { data: ['学科覆盖度(%)', '全院病例占比(%)'], top: 0 },
  xAxis: { type: 'category', data: mdcCoverage.value.map((x) => `${x.mdcCode}`) },
  yAxis: { type: 'value', name: '%' },
  series: [
    { name: '学科覆盖度(%)', type: 'bar', data: mdcCoverage.value.map((x) => x.coverageRate), itemStyle: { color: '#2684ff' } },
    { name: '全院病例占比(%)', type: 'line', data: mdcCoverage.value.map((x) => x.caseShare), itemStyle: { color: '#f59e0b' } },
  ],
}));

const capChartOpt = computed(() => ({
  tooltip: { formatter: (p: any) => `${p.data[3]}<br/>结余: ¥${p.data[0]}<br/>CMI/RW: ${p.data[1]}<br/>病例数: ${p.data[2]}` },
  xAxis: { type: 'value', name: 'DRG总结余(元)' },
  yAxis: { type: 'value', name: capDimension.value === 'dept' ? 'CMI (救治难度)' : '平均RW (病组难度)' },
  series: [
    {
      type: 'scatter',
      symbolSize: (d: any) => Math.max(16, Math.min(46, d[2] * 1.4)),
      label: { show: true, formatter: (p: any) => p.data[3], position: 'top', fontSize: 10 },
      data: activeCapRows.value.map((d: any) => [Number(d.surplus), Number(d.cmi), Number(d.case_count), capDimension.value === 'dept' ? d.name : d.code]),
      itemStyle: { color: (p: any) => (p.data[0] >= 0 ? '#16a34a' : '#ef4444') },
      markLine: { silent: true, data: [{ xAxis: 0 }, { yAxis: capData.value.avgCmi || 1.5 }] },
    },
  ],
}));

onMounted(async () => {
  const [a, b, c, d] = await Promise.all([
    api.get('/api/drg/analytics/topics/cost-allocation'),
    api.get('/api/drg/analytics/topics/case-nature'),
    api.get('/api/drg/analytics/topics/mdc-coverage'),
    api.get('/api/drg/analytics/topics/discipline-capability'),
  ]);
  costAlloc.value = a.data.data;
  caseNature.value = b.data.data;
  mdcCoverage.value = c.data.data;
  capData.value = d.data.data;
});
</script>
