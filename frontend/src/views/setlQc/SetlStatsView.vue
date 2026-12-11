<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>医保结算清单统计分析</h2>
        <p>全面监管清单任务总览（生成/审核/上报全流程与月度/日目标）、清单质量问题分布下钻，以及清单成就分析（调整前后数据变化）</p>
      </div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="tab">
        <!-- Item 44: 清单任务总览 -->
        <el-tab-pane label="清单任务总览" name="overview">
          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">已生成清单总数</div><div class="kpi-value blue">{{ ov.totalGenerated ?? 0 }}</div></div>
            <div class="kpi-card"><div class="kpi-label">审核通过固化</div><div class="kpi-value green">{{ ov.approved ?? 0 }}</div><div class="kpi-sub">月度完成率 {{ ov.monthlyCompletionRate ?? 0 }}%</div></div>
            <div class="kpi-card"><div class="kpi-label">待审核 / 超时未审</div><div class="kpi-value amber">{{ ov.pendingAudit ?? 0 }} / {{ ov.overdue ?? 0 }}</div></div>
            <div class="kpi-card"><div class="kpi-label">已上报 / 上报失败</div><div class="kpi-value blue">{{ ov.uploaded ?? 0 }} / <span style="color:#f5222d">{{ ov.uploadFailed ?? 0 }}</span></div></div>
          </div>
          <EChartBox title="全流程清单任务进展监管（生成 → 审核 → 归档 → 上报）" :option="pipeOpt" height="270px" />
        </el-tab-pane>

        <!-- Item 45: 清单质量分析 -->
        <el-tab-pane label="清单质量分析" name="quality">
          <div style="margin-bottom: 10px; display: flex; justify-content: flex-end">
            <el-button type="warning" plain size="small" @click="downloadFile('/api/setl-qc/stats/quality/export', '清单质量问题分析.xlsx')">导出质量问题数据</el-button>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px">
            <EChartBox title="质控问题分类分布" :option="catOpt" height="250px" />
            <EChartBox title="问题清单变化趋势" :option="qTrendOpt" height="250px" />
          </div>
          <el-table :data="quality.drillCases" border size="small" max-height="300">
            <el-table-column prop="medcasno" label="病案号" width="120" />
            <el-table-column prop="psn_name" label="患者姓名" width="90" />
            <el-table-column prop="dscg_dept_name" label="科室" width="120" />
            <el-table-column prop="rule_code" label="规则编码" width="100" />
            <el-table-column prop="rule_name" label="质控规则" min-width="180" />
            <el-table-column prop="message" label="具体问题" min-width="220" />
          </el-table>
        </el-tab-pane>

        <!-- Item 46: 清单成就分析 -->
        <el-tab-pane label="清单成就分析（调整前后对比）" name="achievement">
          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">质控调整清单数</div><div class="kpi-value blue">{{ ach.summary?.adjustedCount ?? 0 }} 份</div></div>
            <div class="kpi-card"><div class="kpi-label">调整前总权重 RW</div><div class="kpi-value">{{ ach.summary?.beforeRw ?? 0 }}</div></div>
            <div class="kpi-card"><div class="kpi-label">调整后总权重 RW</div><div class="kpi-value green">{{ ach.summary?.afterRw ?? 0 }}</div><div class="kpi-sub">净增长 +{{ ach.summary?.rwGain ?? 0 }}</div></div>
            <div class="kpi-card"><div class="kpi-label">调整后预计结余变化</div><div class="kpi-value green">¥{{ ach.summary?.surplusGain ?? 0 }}</div></div>
          </div>
          <EChartBox title="清单调整类型分布统计" :option="achOpt" height="240px" style="margin-bottom: 12px" />
          <el-table :data="ach.details" border size="small" max-height="280">
            <el-table-column prop="medcasno" label="病案号" width="120" />
            <el-table-column prop="psn_name" label="姓名" width="85" />
            <el-table-column prop="adjust_type" label="调整类型" width="140" />
            <el-table-column prop="before_drg_code" label="调整前DRG" width="95" />
            <el-table-column prop="drg_code" label="调整后DRG" width="95" />
            <el-table-column prop="adjust_summary" label="具体调整内容与收益变化" />
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { api, downloadFile } from '../../api/client';
import EChartBox from '../../components/EChartBox.vue';

const tab = ref('overview');
const ov = ref<any>({ pipelineStages: [] });
const quality = ref<any>({ byCategory: [], trend: [], drillCases: [] });
const ach = ref<any>({ summary: {}, byAdjustType: [], details: [] });

const pipeOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  xAxis: { type: 'category', data: (ov.value.pipelineStages || []).map((s: any) => s.stage) },
  yAxis: { type: 'value', name: '份数' },
  series: [{ type: 'bar', barWidth: 42, data: (ov.value.pipelineStages || []).map((s: any) => s.count), itemStyle: { color: '#2684ff' }, label: { show: true, position: 'top' } }],
}));

const catOpt = computed(() => ({
  tooltip: { trigger: 'item' },
  series: [{ type: 'pie', radius: ['40%', '68%'], data: (quality.value.byCategory || []).map((c: any) => ({ name: c.category, value: c.count })) }],
}));

const qTrendOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  xAxis: { type: 'category', data: (quality.value.trend || []).map((t: any) => t.month) },
  yAxis: { type: 'value', name: '问题数' },
  series: [{ type: 'line', smooth: true, data: (quality.value.trend || []).map((t: any) => t.issueCount), itemStyle: { color: '#f59e0b' } }],
}));

const achOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  xAxis: { type: 'category', data: (ach.value.byAdjustType || []).map((x: any) => x.adjustType) },
  yAxis: { type: 'value', name: '份数' },
  series: [{ type: 'bar', barWidth: 46, data: (ach.value.byAdjustType || []).map((x: any) => x.count), itemStyle: { color: '#16a34a' } }],
}));

onMounted(async () => {
  const [o, q, a] = await Promise.all([
    api.get('/api/setl-qc/stats/overview'),
    api.get('/api/setl-qc/stats/quality'),
    api.get('/api/setl-qc/stats/achievement'),
  ]);
  ov.value = o.data.data;
  quality.value = q.data.data;
  ach.value = a.data.data;
});
</script>
