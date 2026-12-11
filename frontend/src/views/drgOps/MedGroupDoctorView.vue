<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>医疗组综合分析 &amp; 医生综合对比分析</h2>
        <p>掌握院内各医疗组与临床医生 DRG 超支结余排行、费用构成对比，支持下钻医疗组主页与病组明细</p>
      </div>
      <div class="page-header-actions">
        <el-button type="warning" plain size="small" @click="downloadFile('/api/drg/analytics/cases/export', '医疗组与医生病例数据.xlsx')">导出明细数据</el-button>
      </div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="activeTab">
        <el-tab-pane label="医疗组综合对比分析" name="medgroup">
          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">诊疗组总数</div><div class="kpi-value blue">{{ mgSummary.totalGroups ?? 0 }}</div></div>
            <div class="kpi-card"><div class="kpi-label">盈利诊疗组</div><div class="kpi-value green">{{ mgSummary.profitableGroups ?? 0 }}</div></div>
            <div class="kpi-card"><div class="kpi-label">亏损诊疗组</div><div class="kpi-value red">{{ mgSummary.lossGroups ?? 0 }}</div></div>
          </div>
          <EChartBox title="各医疗组 DRG 超支结余排行" :option="mgChartOpt" height="240px" style="margin-bottom: 12px" />
          <el-table :data="medGroups" border size="small">
            <el-table-column prop="medGroupName" label="医疗组名称" width="170" />
            <el-table-column prop="deptName" label="所属科室" width="130" />
            <el-table-column prop="caseCount" label="病例数" width="80" sortable />
            <el-table-column prop="drgCount" label="DRG组数" width="85" />
            <el-table-column prop="cmi" label="CMI" width="75" sortable />
            <el-table-column prop="totalFee" label="总费用(元)" width="110" />
            <el-table-column prop="totalDrgPay" label="DRG支付额" width="110" />
            <el-table-column prop="payRate" label="支付率%" width="85" />
            <el-table-column prop="drugRatio" label="药占比%" width="80" />
            <el-table-column prop="consumableRatio" label="耗占比%" width="80" />
            <el-table-column prop="totalSurplus" label="总结余(元)" width="110" sortable>
              <template #default="{ row }">
                <span :style="{ color: row.totalSurplus >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.totalSurplus }}</span>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="110" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" size="small" @click="openMgHome(row)">医疗组主页</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane label="医生综合对比分析" name="doctor">
          <div class="filter-bar">
            <el-select v-model="doctorDeptFilter" clearable size="small" placeholder="按所属科室筛选医生" style="width: 180px" @change="loadDoctors">
              <el-option v-for="d in depts" :key="d.code" :label="d.name" :value="d.code" />
            </el-select>
            <el-button type="primary" size="small" @click="loadDoctors">筛选对比</el-button>
            <el-button type="warning" plain size="small" @click="downloadFile(`/api/drg/analytics/cases/export${doctorDeptFilter ? '?deptCode=' + encodeURIComponent(doctorDeptFilter) : ''}`, '医生DRG对比病例明细.xlsx')">导出当前范围病例</el-button>
          </div>
          <EChartBox title="TOP 15 临床医生 DRG 盈亏排行" :option="docChartOpt" height="240px" style="margin-bottom: 12px" />
          <el-table :data="doctors" border size="small">
            <el-table-column prop="doctorName" label="医生姓名" width="100" />
            <el-table-column prop="deptName" label="科室" width="130" />
            <el-table-column prop="medGroupName" label="所属医疗组" width="160" />
            <el-table-column prop="caseCount" label="出院例数" width="85" sortable />
            <el-table-column prop="drgCount" label="DRG组数" width="85" />
            <el-table-column prop="cmi" label="CMI" width="75" sortable />
            <el-table-column prop="avgFee" label="例均费用" width="100" sortable />
            <el-table-column prop="avgDays" label="平均住院日" width="95" />
            <el-table-column prop="drugRatio" label="药占比%" width="80" />
            <el-table-column prop="consumableRatio" label="耗占比%" width="80" />
            <el-table-column prop="totalSurplus" label="总结余(元)" width="110" sortable>
              <template #default="{ row }">
                <span :style="{ color: row.totalSurplus >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.totalSurplus }}</span>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>

    <el-drawer v-model="homeVisible" :title="`医疗组主页 — ${mgHome?.medGroupName || ''}`" size="62%">
      <div v-if="mgHome">
        <div style="margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center">
          <span style="font-size: 13px; color: #475569">医疗组编码：<b>{{ mgHome.medGroupCode }}</b> | 收治病例：<b>{{ mgHome.cases?.length || 0 }}</b> 例</span>
          <el-button type="warning" plain size="small" @click="downloadFile(`/api/drg/analytics/cases/export?medGroupCode=${encodeURIComponent(mgHome.medGroupCode)}`, `${mgHome.medGroupName}_病例明细.xlsx`)">
            下载本医疗组病例 Excel
          </el-button>
        </div>
        <h4 style="margin-top: 0">组内医生 DRG 指标对比</h4>
        <el-table :data="mgHome.doctors" border size="small" style="margin-bottom: 14px">
          <el-table-column prop="name" label="医生" />
          <el-table-column prop="count" label="病例数" width="80" />
          <el-table-column prop="cmi" label="CMI" width="80" />
          <el-table-column prop="totalFee" label="总费用" width="110" />
          <el-table-column prop="surplus" label="结余" width="105" />
        </el-table>
        <h4>组内病组收治分布</h4>
        <el-table :data="mgHome.drgGroups" border size="small" style="margin-bottom: 14px">
          <el-table-column prop="code" label="DRG" width="95" />
          <el-table-column prop="name" label="病组名称" />
          <el-table-column prop="count" label="例数" width="75" />
          <el-table-column prop="surplus" label="结余" width="105" />
        </el-table>
        <h4>医疗组收治病例明细</h4>
        <el-table :data="mgHome.cases || []" border size="small" max-height="260">
          <el-table-column prop="medcasno" label="病案号" width="120" />
          <el-table-column prop="psn_name" label="患者姓名" width="85" />
          <el-table-column prop="doctor_name" label="主诊医生" width="85" />
          <el-table-column prop="drg_code" label="DRG" width="85" />
          <el-table-column prop="total_fee" label="总费用" width="95" />
          <el-table-column prop="surplus_amt" label="结余(元)" width="95" />
        </el-table>
      </div>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { api, downloadFile } from '../../api/client';
import { useAuthStore } from '../../stores/auth';
import EChartBox from '../../components/EChartBox.vue';

const auth = useAuthStore();
const depts = computed(() => auth.orgData?.depts || []);
const activeTab = ref('medgroup');
const doctorDeptFilter = ref('');
const mgSummary = ref<any>({});
const medGroups = ref<any[]>([]);
const doctors = ref<any[]>([]);
const homeVisible = ref(false);
const mgHome = ref<any>(null);

async function loadDoctors() {
  const docRes = await api.get('/api/drg/analytics/doctors', { params: doctorDeptFilter.value ? { deptCode: doctorDeptFilter.value } : {} });
  doctors.value = docRes.data.data;
}

async function openMgHome(row: any) {
  const resp = await api.get(`/api/drg/analytics/med-groups/${row.medGroupCode}`);
  mgHome.value = resp.data.data;
  homeVisible.value = true;
}

const mgChartOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  grid: { left: 55, right: 20, top: 20, bottom: 52 },
  xAxis: { type: 'category', data: medGroups.value.map((m) => m.medGroupName), axisLabel: { rotate: 24, fontSize: 11 } },
  yAxis: { type: 'value', name: '结余(元)' },
  series: [{ type: 'bar', data: medGroups.value.map((m) => ({ value: m.totalSurplus, itemStyle: { color: m.totalSurplus >= 0 ? '#2684ff' : '#ef4444' } })) }],
}));

const docChartOpt = computed(() => {
  const top = doctors.value.slice(0, 15);
  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 55, right: 20, top: 20, bottom: 32 },
    xAxis: { type: 'category', data: top.map((d) => d.doctorName) },
    yAxis: { type: 'value', name: '结余(元)' },
    series: [{ type: 'bar', data: top.map((d) => ({ value: d.totalSurplus, itemStyle: { color: d.totalSurplus >= 0 ? '#16a34a' : '#ef4444' } })) }],
  };
});

onMounted(async () => {
  if (!auth.orgData) await auth.loadOrgData();
  const [mgRes] = await Promise.all([api.get('/api/drg/analytics/med-groups'), loadDoctors()]);
  mgSummary.value = mgRes.data.data.summary;
  medGroups.value = mgRes.data.data.list;
});
</script>
