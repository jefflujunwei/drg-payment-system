<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>医保违规统计分析（五大维度联动下钻）</h2>
        <p>完整支持依从性分析、科室违规分析、项目违规分析、违规单统计分析及病组（种）违规分析，点击主维度行自动联动刷新二级维度与明细数据</p>
      </div>
      <div class="page-header-actions">
        <el-date-picker v-model="dateRange.startDate" type="date" value-format="YYYY-MM-DD" size="small" placeholder="开始日期" style="width: 130px" clearable @change="loadAll" />
        <el-date-picker v-model="dateRange.endDate" type="date" value-format="YYYY-MM-DD" size="small" placeholder="结束日期" style="width: 130px" clearable @change="loadAll" />
        <el-radio-group v-model="visitType" size="small" @change="loadAll">
          <el-radio-button value="all">门诊+住院</el-radio-button>
          <el-radio-button value="outpatient">门诊维度</el-radio-button>
          <el-radio-button value="inpatient">住院维度</el-radio-button>
        </el-radio-group>
        <el-radio-group v-model="sortBy" size="small" @change="loadAll">
          <el-radio-button value="amt">按金额排序</el-radio-button>
          <el-radio-button value="count">按次数排序</el-radio-button>
        </el-radio-group>
      </div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="tab">
        <!-- Item 84: 依从性分析 -->
        <el-tab-pane label="依从性分析" name="compliance">
          <div class="filter-bar">
            <el-radio-group v-model="compGroupBy" size="small" @change="loadCompliance">
              <el-radio-button value="dept">按科室分析</el-radio-button>
              <el-radio-button value="rule">按规则分析</el-radio-button>
              <el-radio-button value="scene">按场景分析</el-radio-button>
            </el-radio-group>
          </div>
          <EChartBox title="临床违规提醒触发次数与依从率统计" :option="compChartOpt" height="240px" style="margin-bottom: 12px" />
          <el-table :data="compData.list" border size="small" highlight-current-row @current-change="(r: any) => r && loadCompliance(r.key)">
            <el-table-column prop="name" label="分析维度" min-width="180" />
            <el-table-column prop="triggerCount" label="触发次数" width="95" />
            <el-table-column prop="modifiedCount" label="修改依从数" width="105" />
            <el-table-column prop="blockedCount" label="强制拦截数" width="105" />
            <el-table-column prop="overriddenCount" label="备案放行数" width="105" />
            <el-table-column prop="complianceRate" label="依从率(%)" width="105" />
            <el-table-column prop="violationAmt" label="涉及金额(元)" width="120" />
          </el-table>
          <div style="font-weight: 600; font-size: 13px; margin: 12px 0 6px">下钻违规明细记录（共 {{ compData.drillDetails?.length || 0 }} 条，点击上方任意维度行刷新）</div>
          <el-table :data="compData.drillDetails || []" border size="small" max-height="220">
            <el-table-column prop="medcasno" label="病案号" width="115" />
            <el-table-column prop="psn_name" label="患者" width="80" />
            <el-table-column prop="dept_name" label="科室" width="115" />
            <el-table-column prop="doctor_name" label="医生" width="80" />
            <el-table-column prop="rule_name" label="触发规则" min-width="170" show-overflow-tooltip />
            <el-table-column prop="item_name" label="涉及项目" width="130" show-overflow-tooltip />
            <el-table-column prop="compliance_action" label="临床处置" width="95" />
            <el-table-column prop="violation_amt" label="金额(元)" width="90" />
          </el-table>
        </el-tab-pane>

        <!-- Item 85: 科室违规分析（点击科室下方关联刷新二级维度） -->
        <el-tab-pane label="科室违规分析" name="dept">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px">
            <div>
              <div style="font-weight: 600; margin-bottom: 8px">主维度：临床科室（点击行关联刷新右侧）</div>
              <el-table :data="deptData.primary" border size="small" highlight-current-row @current-change="(r: any) => r && loadDept(r.deptCode)">
                <el-table-column prop="deptName" label="科室名称" />
                <el-table-column prop="count" label="违规次数" width="85" />
                <el-table-column prop="violationAmt" label="违规金额(元)" width="110" />
              </el-table>
            </div>
            <div>
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px">
                <b>二级维度关联分析（当前科室：{{ deptData.activeDeptCode }}）</b>
                <el-radio-group v-model="deptSubDim" size="small" @change="() => loadDept(deptData.activeDeptCode)">
                  <el-radio-button value="item">按项目</el-radio-button>
                  <el-radio-button value="doctor">按医生</el-radio-button>
                  <el-radio-button value="drg">按病组</el-radio-button>
                </el-radio-group>
              </div>
              <el-table :data="deptData.secondary" border size="small">
                <el-table-column prop="name" label="二级维度名称" />
                <el-table-column prop="count" label="违规次数" width="85" />
                <el-table-column prop="violationAmt" label="违规金额(元)" width="110" />
              </el-table>
            </div>
          </div>
          <div style="font-weight: 600; font-size: 13px; margin: 12px 0 6px">当前科室下钻明细（{{ deptData.activeDeptCode }}，共 {{ deptData.drillDetails?.length || 0 }} 条）</div>
          <el-table :data="deptData.drillDetails || []" border size="small" max-height="210">
            <el-table-column prop="medcasno" label="病案号" width="115" />
            <el-table-column prop="psn_name" label="患者" width="80" />
            <el-table-column prop="doctor_name" label="医生" width="80" />
            <el-table-column prop="item_name" label="违规项目" width="140" show-overflow-tooltip />
            <el-table-column prop="rule_name" label="违规规则" min-width="180" show-overflow-tooltip />
            <el-table-column prop="violation_amt" label="违规金额" width="95" />
          </el-table>
        </el-tab-pane>

        <!-- Item 86: 项目违规分析 -->
        <el-tab-pane label="项目违规分析" name="item">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px">
            <div>
              <div style="font-weight: 600; margin-bottom: 8px">主维度：医院项目（点击关联刷新）</div>
              <el-table :data="itemData.primary" border size="small" highlight-current-row @current-change="(r: any) => r && loadItem(r.itemName)">
                <el-table-column prop="itemName" label="项目名称" />
                <el-table-column prop="count" label="违规次数" width="85" />
                <el-table-column prop="violationAmt" label="违规金额(元)" width="110" />
              </el-table>
            </div>
            <div>
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px">
                <b>二级维度（项目：{{ itemData.activeItemName }}）</b>
                <el-radio-group v-model="itemSubDim" size="small" @change="() => loadItem(itemData.activeItemName)">
                  <el-radio-button value="dept">按科室</el-radio-button>
                  <el-radio-button value="drg">按病组</el-radio-button>
                </el-radio-group>
              </div>
              <el-table :data="itemData.secondary" border size="small">
                <el-table-column prop="name" label="二级维度名称" />
                <el-table-column prop="count" label="违规次数" width="85" />
                <el-table-column prop="violationAmt" label="违规金额(元)" width="110" />
              </el-table>
            </div>
          </div>
          <div style="font-weight: 600; font-size: 13px; margin: 12px 0 6px">当前项目违规下钻明细（{{ itemData.activeItemName }}，共 {{ itemData.drillDetails?.length || 0 }} 条）</div>
          <el-table :data="itemData.drillDetails || []" border size="small" max-height="210">
            <el-table-column prop="medcasno" label="病案号" width="115" />
            <el-table-column prop="psn_name" label="患者" width="80" />
            <el-table-column prop="dept_name" label="科室" width="120" />
            <el-table-column prop="doctor_name" label="医生" width="80" />
            <el-table-column prop="rule_name" label="触发规则" min-width="180" show-overflow-tooltip />
            <el-table-column prop="violation_amt" label="金额(元)" width="95" />
          </el-table>
        </el-tab-pane>

        <!-- Item 87: 违规单统计分析 -->
        <el-tab-pane label="违规单统计分析" name="bills">
          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">导入违规单总数</div><div class="kpi-value blue">{{ billStats.summary?.billCount ?? 0 }}</div></div>
            <div class="kpi-card"><div class="kpi-label">累计疑点金额</div><div class="kpi-value amber">¥{{ billStats.summary?.totalSuspected ?? 0 }}</div></div>
            <div class="kpi-card"><div class="kpi-label">累计确认扣款金额</div><div class="kpi-value red">¥{{ billStats.summary?.totalDeduct ?? 0 }}</div></div>
          </div>
          <EChartBox title="违规单疑点金额与扣款变化趋势" :option="billTrendOpt" height="240px" style="margin-bottom: 12px" />
          <div class="filter-bar">
            <el-radio-group v-model="billDim" size="small">
              <el-radio-button value="byDept">按科室统计</el-radio-button>
              <el-radio-button value="byRule">按违规规则统计</el-radio-button>
              <el-radio-button value="byDoctor">按医生统计</el-radio-button>
              <el-radio-button value="bySource">按单据来源统计</el-radio-button>
            </el-radio-group>
          </div>
          <el-table :data="activeBillRows" border size="small">
            <el-table-column prop="name" :label="billDim === 'byRule' ? '违规规则名称' : billDim === 'byDoctor' ? '医生姓名' : billDim === 'bySource' ? '违规单来源' : '科室名称'" />
            <el-table-column prop="count" label="违规单次数" width="110" />
            <el-table-column prop="suspectedAmt" label="疑点金额(元)" width="130" />
            <el-table-column prop="deductionAmt" label="扣款金额(元)" width="130" />
          </el-table>
        </el-tab-pane>

        <!-- Item 88: 病组(种)违规分析 -->
        <el-tab-pane label="病组（种）违规分析" name="drg">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px">
            <div>
              <div style="font-weight: 600; margin-bottom: 8px">主维度：住院 DRG 病组（点击关联刷新）</div>
              <el-table :data="drgData.primary" border size="small" highlight-current-row @current-change="(r: any) => r && loadDrg(r.drgCode)">
                <el-table-column prop="drgCode" label="DRG编码" width="90" />
                <el-table-column prop="drgName" label="病组名称" show-overflow-tooltip />
                <el-table-column prop="count" label="违规次数" width="85" />
                <el-table-column prop="violationAmt" label="违规金额" width="100" />
              </el-table>
            </div>
            <div>
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px">
                <b>二级维度（病组：{{ drgData.activeDrgCode }}）</b>
                <el-radio-group v-model="drgSubDim" size="small" @change="() => loadDrg(drgData.activeDrgCode)">
                  <el-radio-button value="dept">按科室</el-radio-button>
                  <el-radio-button value="item">按项目</el-radio-button>
                </el-radio-group>
              </div>
              <el-table :data="drgData.secondary" border size="small">
                <el-table-column prop="name" label="二级维度名称" />
                <el-table-column prop="count" label="违规次数" width="85" />
                <el-table-column prop="violationAmt" label="违规金额(元)" width="110" />
              </el-table>
            </div>
          </div>
          <div style="font-weight: 600; font-size: 13px; margin: 12px 0 6px">当前病组下钻违规明细（{{ drgData.activeDrgCode }}，共 {{ drgData.drillDetails?.length || 0 }} 条）</div>
          <el-table :data="drgData.drillDetails || []" border size="small" max-height="210">
            <el-table-column prop="medcasno" label="病案号" width="115" />
            <el-table-column prop="psn_name" label="患者" width="80" />
            <el-table-column prop="dept_name" label="科室" width="120" />
            <el-table-column prop="item_name" label="违规项目" width="140" show-overflow-tooltip />
            <el-table-column prop="rule_name" label="违规规则" min-width="180" show-overflow-tooltip />
            <el-table-column prop="violation_amt" label="金额(元)" width="95" />
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { api } from '../../api/client';
import EChartBox from '../../components/EChartBox.vue';

const tab = ref('compliance');
const dateRange = reactive({ startDate: '', endDate: '' });
const visitType = ref('all');
const sortBy = ref('amt');
const compGroupBy = ref('dept');
const compData = ref<any>({ list: [], drillDetails: [] });
const deptSubDim = ref('item');
const deptData = ref<any>({ primary: [], secondary: [], activeDeptCode: '', drillDetails: [] });
const itemSubDim = ref('dept');
const itemData = ref<any>({ primary: [], secondary: [], activeItemName: '', drillDetails: [] });
const billDim = ref<'byDept' | 'byRule' | 'byDoctor' | 'bySource'>('byDept');
const billStats = ref<any>({ summary: {}, byDept: [], byRule: [], byDoctor: [], bySource: [], trend: [] });
const drgSubDim = ref('dept');
const drgData = ref<any>({ primary: [], secondary: [], activeDrgCode: '', drillDetails: [] });

const activeBillRows = computed(() => billStats.value[billDim.value] || []);

function dateParams() {
  return {
    ...(dateRange.startDate ? { startDate: dateRange.startDate } : {}),
    ...(dateRange.endDate ? { endDate: dateRange.endDate } : {}),
  };
}

async function loadCompliance(drillKey?: string) {
  compData.value = (await api.get('/api/smart-audit/stats/compliance', { params: { ...dateParams(), visitType: visitType.value, groupBy: compGroupBy.value, sortBy: sortBy.value, drillKey } })).data.data;
}
async function loadDept(deptCode?: string) {
  deptData.value = (await api.get('/api/smart-audit/stats/department', { params: { ...dateParams(), visitType: visitType.value, subDim: deptSubDim.value, deptCode, sortBy: sortBy.value } })).data.data;
}
async function loadItem(itemName?: string) {
  itemData.value = (await api.get('/api/smart-audit/stats/item', { params: { ...dateParams(), visitType: visitType.value, subDim: itemSubDim.value, itemName, sortBy: sortBy.value } })).data.data;
}
async function loadDrg(drgCode?: string) {
  drgData.value = (await api.get('/api/smart-audit/stats/drg', { params: { ...dateParams(), subDim: drgSubDim.value, drgCode, sortBy: sortBy.value } })).data.data;
}
async function loadAll() {
  await Promise.all([
    loadCompliance(),
    loadDept(),
    loadItem(),
    loadDrg(),
    api.get('/api/smart-audit/stats/violation-bills', { params: dateParams() }).then((r) => (billStats.value = r.data.data)),
  ]);
}

const compChartOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  legend: { data: ['违规金额(元)', '依从率(%)'], top: 0 },
  xAxis: { type: 'category', data: (compData.value.list || []).slice(0, 10).map((x: any) => x.name), axisLabel: { rotate: 18, fontSize: 11 } },
  yAxis: [{ type: 'value', name: '元' }, { type: 'value', max: 100, name: '%' }],
  series: [
    { name: '违规金额(元)', type: 'bar', data: (compData.value.list || []).slice(0, 10).map((x: any) => x.violationAmt), itemStyle: { color: '#2684ff' } },
    { name: '依从率(%)', type: 'line', yAxisIndex: 1, data: (compData.value.list || []).slice(0, 10).map((x: any) => x.complianceRate), itemStyle: { color: '#16a34a' } },
  ],
}));

const billTrendOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  legend: { data: ['疑点金额', '扣款金额'], top: 0 },
  xAxis: { type: 'category', data: (billStats.value.trend || []).map((t: any) => t.name) },
  yAxis: { type: 'value', name: '元' },
  series: [
    { name: '疑点金额', type: 'bar', data: (billStats.value.trend || []).map((t: any) => t.suspectedAmt), itemStyle: { color: '#f59e0b' } },
    { name: '扣款金额', type: 'line', data: (billStats.value.trend || []).map((t: any) => t.deductionAmt), itemStyle: { color: '#ef4444' } },
  ],
}));

onMounted(loadAll);
</script>
