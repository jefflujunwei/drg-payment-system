<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>病案首页质控统计分析</h2>
        <p>涵盖病案首页质量分析、医生首页质量分析、病案工作量分析（含人工录入）及编码前后分组数据变化分析</p>
      </div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="tab">
        <!-- Item 23 -->
        <el-tab-pane label="病案首页质量分析" name="homepage">
          <div class="filter-bar">
            <el-date-picker v-model="hpQuery.startDate" type="date" value-format="YYYY-MM-DD" size="small" placeholder="入院起期" style="width: 135px" clearable @change="loadHomepage" />
            <el-date-picker v-model="hpQuery.endDate" type="date" value-format="YYYY-MM-DD" size="small" placeholder="入院止期" style="width: 135px" clearable @change="loadHomepage" />
            <el-select v-model="hpQuery.ruleCode" clearable size="small" placeholder="按质控规则筛选" style="width: 220px" @change="loadHomepage">
              <el-option v-for="r in hpData.byRule || []" :key="r.ruleCode" :label="`${r.ruleCode} ${r.ruleName} (${r.count})`" :value="r.ruleCode" />
            </el-select>
            <el-button type="primary" size="small" @click="loadHomepage">查询</el-button>
            <el-button type="warning" plain size="small" style="margin-left: auto" @click="downloadFile('/api/emr-qc/stats/homepage-quality/export', '病案首页质量分析.xlsx')">导出分析数据</el-button>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px">
            <EChartBox title="全院各科室首页合格率对比" :option="deptPassOpt" height="250px" />
            <EChartBox title="首页质控合格率月度趋势变化" :option="trendOpt" height="250px" />
          </div>
          <el-table :data="hpData.byDept" border size="small">
            <el-table-column prop="deptName" label="科室名称" />
            <el-table-column prop="totalCases" label="病例总数" width="100" />
            <el-table-column prop="issueCases" label="问题病例数" width="110" />
            <el-table-column prop="issueCount" label="问题总条数" width="110" />
            <el-table-column prop="passRate" label="首页合格率(%)" width="130" />
            <el-table-column label="下钻" width="120">
              <template #default="{ row }">
                <el-button link type="primary" size="small" @click="openDeptDrill(row)">查看问题病例</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- Item 24 -->
        <el-tab-pane label="医生首页质量分析" name="doctor">
          <div class="filter-bar">
            <el-select v-model="docDeptFilter" clearable size="small" placeholder="按科室筛选医生" style="width: 170px" @change="loadDoctorQuality">
              <el-option v-for="d in hpData.byDept || []" :key="d.deptCode" :label="d.deptName" :value="d.deptCode" />
            </el-select>
            <el-button type="primary" size="small" @click="loadDoctorQuality">筛选</el-button>
            <el-button type="warning" plain size="small" style="margin-left: auto" @click="downloadFile('/api/emr-qc/stats/doctor-quality/export', '医生首页质量分析.xlsx')">导出医生质量数据</el-button>
          </div>
          <EChartBox title="临床医生病案首页合格率与问题数对比（TOP 15）" :option="docPassOpt" height="230px" style="margin-bottom: 12px" />
          <el-table :data="docData" border size="small">
            <el-table-column prop="doctorName" label="医生姓名" width="120" />
            <el-table-column prop="deptName" label="所属科室" width="150" />
            <el-table-column prop="totalCases" label="书写病案数" width="110" />
            <el-table-column prop="issueCases" label="存在问题病案数" width="130" />
            <el-table-column prop="issueCount" label="问题总项次" width="110" />
            <el-table-column prop="passRate" label="医生首页合格率(%)" width="140" />
          </el-table>
        </el-tab-pane>

        <!-- Item 25: 病案工作量分析（支持人工录入） -->
        <el-tab-pane label="病案工作量分析（含人工录入）" name="workload">
          <div class="filter-bar">
            <el-input v-model="wlForm.stat_month" size="small" placeholder="统计月份如 2026-12" style="width: 140px" />
            <el-input v-model="wlForm.coder_name" size="small" placeholder="质控/编码员姓名" style="width: 140px" />
            <el-input-number v-model="wlForm.manual_cases" size="small" :min="1" />
            <el-input-number v-model="wlForm.review_hours" size="small" :min="1" />
            <el-input v-model="wlForm.remark" size="small" placeholder="人工工作量备注" style="width: 180px" />
            <el-button type="primary" size="small" @click="addWorkload">+ 人工录入工作量</el-button>
          </div>
          <el-table :data="wlData.manualRecords" border size="small">
            <el-table-column prop="stat_month" label="统计月份" width="100" />
            <el-table-column prop="coder_name" label="人员姓名" width="130" />
            <el-table-column prop="dept_name" label="所属部门" width="140" />
            <el-table-column prop="manual_cases" label="编目/质控病案数" width="135" />
            <el-table-column prop="review_hours" label="累计工时(小时)" width="125" />
            <el-table-column prop="remark" label="备注说明" />
          </el-table>
        </el-tab-pane>

        <!-- Item 26: 病案分组数据分析（编码前后总点数、结余变化） -->
        <el-tab-pane label="病案分组数据分析（编码前后对比）" name="grouping">
          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">编码前后分组不一致病例</div><div class="kpi-value blue">{{ grpData.summary?.changedCount ?? 0 }} 例</div></div>
            <div class="kpi-card"><div class="kpi-label">编码前总点数</div><div class="kpi-value">{{ grpData.summary?.beforeTotalPoints ?? 0 }}</div></div>
            <div class="kpi-card"><div class="kpi-label">编码后总点数</div><div class="kpi-value green">{{ grpData.summary?.afterTotalPoints ?? 0 }}</div><div class="kpi-sub">净增长 +{{ grpData.summary?.pointsDelta ?? 0 }}</div></div>
            <div class="kpi-card"><div class="kpi-label">编码后结余净提升</div><div class="kpi-value green">¥{{ grpData.summary?.surplusDelta ?? 0 }}</div><div class="kpi-sub">编码前 ¥{{ grpData.summary?.beforeSurplus }} → 后 ¥{{ grpData.summary?.afterSurplus }}</div></div>
          </div>
          <el-table :data="grpData.list" border size="small">
            <el-table-column prop="medcasno" label="病案号" width="120" />
            <el-table-column prop="psn_name" label="患者姓名" width="90" />
            <el-table-column prop="dscg_dept_name" label="科室" width="120" />
            <el-table-column prop="pre_code_drg_code" label="编码前DRG" width="95" />
            <el-table-column prop="drg_code" label="编码后DRG" width="95" />
            <el-table-column prop="rwDelta" label="RW变化" width="90" />
            <el-table-column prop="surplusDelta" label="结余变化(元)" width="115">
              <template #default="{ row }">
                <span :style="{ color: row.surplusDelta >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.surplusDelta >= 0 ? `+${row.surplusDelta}` : row.surplusDelta }}</span>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>

    <el-dialog v-model="drillVisible" :title="`问题病案下钻明细 — ${drillTitle}`" width="760px">
      <el-table :data="drillCases" border size="small" max-height="420">
        <el-table-column prop="medcasno" label="病案号" width="120" />
        <el-table-column prop="psn_name" label="患者姓名" width="85" />
        <el-table-column prop="dscg_dept_name" label="科室" width="120" />
        <el-table-column prop="doctor_name" label="医生" width="80" />
        <el-table-column prop="rule_name" label="质控规则" width="170" show-overflow-tooltip />
        <el-table-column prop="message" label="具体问题" show-overflow-tooltip />
      </el-table>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api, downloadFile } from '../../api/client';
import EChartBox from '../../components/EChartBox.vue';

const tab = ref('homepage');
const hpQuery = reactive({ startDate: '', endDate: '', ruleCode: '' });
const docDeptFilter = ref('');
const hpData = ref<any>({ byDept: [], byRule: [], trend: [], drillCases: [] });
const docData = ref<any[]>([]);
const wlData = ref<any>({ manualRecords: [] });
const grpData = ref<any>({ summary: {}, list: [] });
const wlForm = reactive({ stat_month: '2026-12', coder_name: '病案室张编码员', manual_cases: 120, review_hours: 42, remark: '12月中旬专项人工编目复核' });
const drillVisible = ref(false);
const drillTitle = ref('');
const drillCases = ref<any[]>([]);

async function loadHomepage() {
  const hp = await api.get('/api/emr-qc/stats/homepage-quality', { params: hpQuery });
  hpData.value = hp.data.data;
}

async function loadDoctorQuality() {
  const doc = await api.get('/api/emr-qc/stats/doctor-quality', { params: docDeptFilter.value ? { deptCode: docDeptFilter.value } : {} });
  docData.value = doc.data.data;
}

async function openDeptDrill(row: any) {
  const resp = await api.get('/api/emr-qc/stats/homepage-quality', {
    params: { ...hpQuery, deptCode: row.deptCode },
  });
  drillTitle.value = `${row.deptName}（共 ${resp.data.data.drillCases?.length || 0} 条质控问题）`;
  drillCases.value = resp.data.data.drillCases || [];
  drillVisible.value = true;
}

async function loadAll() {
  const [, , wl, grp] = await Promise.all([
    loadHomepage(),
    loadDoctorQuality(),
    api.get('/api/emr-qc/stats/workload'),
    api.get('/api/emr-qc/stats/grouping-change'),
  ]);
  wlData.value = wl.data.data;
  grpData.value = grp.data.data;
}

async function addWorkload() {
  await api.post('/api/emr-qc/stats/workload/manual', wlForm);
  ElMessage.success('人工工作量录入成功');
  await loadAll();
}

const deptPassOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  grid: { left: 45, right: 15, top: 20, bottom: 48 },
  xAxis: { type: 'category', data: (hpData.value.byDept || []).map((d: any) => d.deptName), axisLabel: { rotate: 20, fontSize: 11 } },
  yAxis: { type: 'value', max: 100, name: '%' },
  series: [{ type: 'bar', data: (hpData.value.byDept || []).map((d: any) => d.passRate), itemStyle: { color: '#2684ff' } }],
}));

const trendOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  xAxis: { type: 'category', data: (hpData.value.trend || []).map((t: any) => t.month) },
  yAxis: { type: 'value', max: 100, name: '%' },
  series: [{ type: 'line', smooth: true, data: (hpData.value.trend || []).map((t: any) => t.passRate), itemStyle: { color: '#16a34a' } }],
}));

const docPassOpt = computed(() => {
  const top = docData.value.slice(0, 15);
  return {
    tooltip: { trigger: 'axis' },
    legend: { data: ['合格率(%)', '问题项次'], top: 0 },
    grid: { left: 45, right: 45, top: 30, bottom: 32 },
    xAxis: { type: 'category', data: top.map((d: any) => d.doctorName) },
    yAxis: [
      { type: 'value', max: 100, name: '%' },
      { type: 'value', name: '项次' },
    ],
    series: [
      { name: '合格率(%)', type: 'bar', data: top.map((d: any) => d.passRate), itemStyle: { color: '#2684ff' } },
      { name: '问题项次', type: 'line', yAxisIndex: 1, data: top.map((d: any) => d.issueCount), itemStyle: { color: '#ef4444' } },
    ],
  };
});

onMounted(loadAll);
</script>
