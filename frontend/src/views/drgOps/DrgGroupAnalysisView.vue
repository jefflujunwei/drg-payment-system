<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>病组综合分析（病组对比 &amp; 病组主页）</h2>
        <p>按外科组、操作组、内科组分类分析 DRG 病组超支结余、目标标杆对比，支持下钻同病组跨科室/医疗组/医生指标与病例下载</p>
      </div>
      <div class="page-header-actions">
        <el-radio-group v-model="groupType" size="small" @change="loadData">
          <el-radio-button value="all">全部病组</el-radio-button>
          <el-radio-button value="surgical">外科手术组</el-radio-button>
          <el-radio-button value="procedure">非手术操作组</el-radio-button>
          <el-radio-button value="medical">内科诊断组</el-radio-button>
        </el-radio-group>
        <el-popover placement="bottom-end" width="230" trigger="click">
          <template #reference>
            <el-button size="small">列字段快捷筛选</el-button>
          </template>
          <el-checkbox-group v-model="visibleCols" style="display: flex; flex-direction: column; gap: 4px">
            <el-checkbox value="groupType">病组类型</el-checkbox>
            <el-checkbox value="rw">RW权重</el-checkbox>
            <el-checkbox value="benchmarkAvgFee">标杆费用</el-checkbox>
            <el-checkbox value="avgDays">均住院日</el-checkbox>
            <el-checkbox value="drugRatio">药占比%</el-checkbox>
            <el-checkbox value="consumableRatio">耗占比%</el-checkbox>
          </el-checkbox-group>
        </el-popover>
        <el-button type="warning" plain size="small" @click="downloadFile('/api/drg/analytics/cases/export', 'DRG病组病例明细.xlsx')">下载病例数据</el-button>
      </div>
    </div>

    <div style="margin-bottom: 12px">
      <EChartBox title="TOP 病组实际次均费用 vs 标杆费用对比" :option="chartOpt" height="250px" />
    </div>

    <div class="panel-card">
      <el-table :data="list" border size="small">
        <el-table-column prop="drgCode" label="DRG编码" width="95" />
        <el-table-column prop="drgName" label="DRG病组名称" min-width="220" show-overflow-tooltip />
        <el-table-column v-if="visibleCols.includes('groupType')" prop="groupType" label="类型" width="85">
          <template #default="{ row }">
            <el-tag size="small">{{ row.groupType === 'surgical' ? '外科组' : row.groupType === 'procedure' ? '操作组' : '内科组' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="visibleCols.includes('rw')" prop="rw" label="RW权重" width="80" sortable />
        <el-table-column prop="caseCount" label="病例数" width="80" sortable />
        <el-table-column prop="avgFee" label="次均费用" width="95" sortable />
        <el-table-column v-if="visibleCols.includes('benchmarkAvgFee')" prop="benchmarkAvgFee" label="标杆费用" width="95" />
        <el-table-column v-if="visibleCols.includes('avgDays')" prop="avgDays" label="均住院日" width="85" />
        <el-table-column v-if="visibleCols.includes('drugRatio')" prop="drugRatio" label="药占比%" width="80" />
        <el-table-column v-if="visibleCols.includes('consumableRatio')" prop="consumableRatio" label="耗占比%" width="80" />
        <el-table-column prop="totalSurplus" label="总结余(元)" width="105" sortable>
          <template #default="{ row }">
            <span :style="{ color: row.totalSurplus >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.totalSurplus }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="110" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openHome(row)">进入病组主页</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-drawer v-model="homeVisible" :title="`病组主页 — ${drgHome?.drgCode || ''} ${drgHome?.drgName || ''}`" size="68%">
      <div v-if="drgHome" style="margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center">
        <span style="font-size: 13px; color: #475569">
          标准权重 RW：<b>{{ drgHome.rw }}</b> | 标准费用：<b>¥{{ drgHome.stdFee }}</b> | 同病组病例数：<b>{{ drgHome.cases?.length || 0 }}</b> 例
        </span>
        <el-button type="warning" plain size="small" @click="downloadFile(`/api/drg/analytics/cases/export?drgCode=${encodeURIComponent(drgHome.drgCode)}`, `${drgHome.drgCode}_病组病例明细.xlsx`)">
          下载本病组全部病例 Excel
        </el-button>
      </div>
      <el-tabs v-if="drgHome" v-model="homeTab">
        <el-tab-pane label="跨科室指标对比" name="dept">
          <el-table :data="drgHome.byDept" border size="small">
            <el-table-column prop="name" label="科室名称" />
            <el-table-column prop="count" label="病例数" width="85" />
            <el-table-column prop="avgFee" label="次均费用" width="105" />
            <el-table-column prop="avgDays" label="平均住院日" width="100" />
            <el-table-column prop="surplus" label="总盈亏(元)" width="110" />
          </el-table>
        </el-tab-pane>
        <el-tab-pane label="跨医疗组指标对比" name="mg">
          <el-table :data="drgHome.byMedGroup" border size="small">
            <el-table-column prop="name" label="医疗组" />
            <el-table-column prop="count" label="病例数" width="85" />
            <el-table-column prop="avgFee" label="次均费用" width="105" />
            <el-table-column prop="surplus" label="总盈亏(元)" width="110" />
          </el-table>
        </el-tab-pane>
        <el-tab-pane label="跨医生指标对比" name="doc">
          <el-table :data="drgHome.byDoctor" border size="small">
            <el-table-column prop="name" label="医生姓名" />
            <el-table-column prop="count" label="病例数" width="85" />
            <el-table-column prop="avgFee" label="次均费用" width="105" />
            <el-table-column prop="surplus" label="总盈亏(元)" width="110" />
          </el-table>
        </el-tab-pane>
        <el-tab-pane label="同病组全部病例" name="cases">
          <el-table :data="drgHome.cases" border size="small" max-height="420">
            <el-table-column prop="medcasno" label="病案号" width="120" />
            <el-table-column prop="psn_name" label="姓名" width="85" />
            <el-table-column prop="dscg_dept_name" label="科室" width="120" />
            <el-table-column prop="doctor_name" label="医生" width="85" />
            <el-table-column prop="total_fee" label="总费用" width="95" />
            <el-table-column prop="surplus_amt" label="结余" width="95" />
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

const groupType = ref('all');
const visibleCols = ref<string[]>(['groupType', 'rw', 'benchmarkAvgFee', 'avgDays', 'drugRatio', 'consumableRatio']);
const list = ref<any[]>([]);
const homeVisible = ref(false);
const homeTab = ref('dept');
const drgHome = ref<any>(null);

async function loadData() {
  const resp = await api.get('/api/drg/analytics/drg-groups', { params: { groupType: groupType.value } });
  list.value = resp.data.data;
}

async function openHome(row: any) {
  const resp = await api.get(`/api/drg/analytics/drg-groups/${row.drgCode}`);
  drgHome.value = resp.data.data;
  homeTab.value = 'dept';
  homeVisible.value = true;
}

const chartOpt = computed(() => {
  const top = list.value.slice(0, 12);
  return {
    tooltip: { trigger: 'axis' },
    legend: { data: ['实际次均费用', '标杆费用'], top: 0 },
    grid: { left: 55, right: 20, top: 32, bottom: 32 },
    xAxis: { type: 'category', data: top.map((x) => x.drgCode) },
    yAxis: { type: 'value', name: '元' },
    series: [
      { name: '实际次均费用', type: 'bar', data: top.map((x) => x.avgFee), itemStyle: { color: '#2684ff' } },
      { name: '标杆费用', type: 'line', data: top.map((x) => x.benchmarkAvgFee), itemStyle: { color: '#f59e0b' } },
    ],
  };
});

onMounted(loadData);
</script>
