<template>
  <div class="embed-page">
    <div class="embed-shell">
      <el-tabs v-model="activeTab" class="wanda-tabs">
        <!-- Tab 1: 预分组 -->
        <el-tab-pane label="预分组" name="pregroup">
          <div class="patient-banner">
            <div class="pt-left">
              <div class="pt-avatar">{{ (patient.psn_name || '张').slice(0, 1) }}</div>
              <div>
                <div class="pt-row1">
                  <span class="pt-name">{{ patient.psn_name || '张三' }}</span>
                  <el-tag size="small" type="primary">{{ patient.age || 56 }}岁</el-tag>
                  <el-tag size="small" type="info">{{ patient.dscg_dept_name || '肝外一科' }}</el-tag>
                  <el-tag size="small" type="warning">职工医保</el-tag>
                  <span class="pt-meta">住院号：{{ patient.ipt_otp_no || 'ZY202600001' }} | 已住院 {{ patient.act_ipt_days || 10 }} 天</span>
                </div>
                <div class="pt-row2">
                  <span><b>主要诊断：</b>{{ pred?.diagDetails?.[0]?.code }} {{ pred?.diagDetails?.[0]?.name }}</span>
                  <span style="margin-left: 16px"><b>偏差倍数：</b><el-tag size="small" :type="pred?.feeRatio > 1.2 ? 'danger' : 'success'">{{ pred?.feeRatio || 1.0 }}</el-tag></span>
                  <span style="margin-left: 16px"><b>病例状态：</b>{{ pred?.caseType === 'normal' ? '正常病案' : pred?.caseType === 'high_outlier' ? '高倍率预警' : '异常预警' }}</span>
                </div>
              </div>
            </div>
            <el-button size="small" type="primary" plain @click="runWanda6001">实时重调 6001 接口</el-button>
          </div>

          <div class="group-strip">
            <span>病组编码：<b>{{ pred?.drgCode || '未入组' }}</b></span>
            <span>病组名称：<b>{{ pred?.drgName || '-' }}</b></span>
            <span>国家版CC/MCC：<span class="cc-badge" :class="pred?.ccLevel || 'NONE'">{{ pred?.ccLevel || 'NONE' }}</span></span>
          </div>

          <div class="six-kpis">
            <div class="mini-kpi"><div class="mk-label">权重 (RW)</div><div class="mk-val blue">{{ pred?.rw ?? 0 }}</div></div>
            <div class="mini-kpi"><div class="mk-label">总费用</div><div class="mk-val">¥{{ Number(pred?.totalFee || 0).toFixed(2) }}</div></div>
            <div class="mini-kpi"><div class="mk-label">DRG支付标准</div><div class="mk-val blue">¥{{ Number(pred?.drgPayAmt || 0).toFixed(2) }}</div></div>
            <div class="mini-kpi"><div class="mk-label">标杆住院日</div><div class="mk-val">{{ pred?.stdDays ?? 0 }} 天</div></div>
            <div class="mini-kpi">
              <div class="mk-label">预计盈亏</div>
              <div class="mk-val" :class="(pred?.surplusAmt || 0) >= 0 ? 'green' : 'red'">¥{{ Number(pred?.surplusAmt || 0).toFixed(2) }}</div>
            </div>
            <div class="mini-kpi">
              <div class="mk-label">费用预警</div>
              <div class="mk-val" :class="(pred?.surplusAmt || 0) < 0 ? 'red' : 'green'">{{ (pred?.surplusAmt || 0) < 0 ? '费用超额' : '费用正常' }}</div>
            </div>
          </div>

          <div class="bottom-grid">
            <EChartBox v-if="feeRows.length > 0" title="费用结构雷达对比（本院 vs 标杆）" :option="radarOption" height="250px" />
            <div v-else class="panel-card" style="margin-bottom: 0; display: flex; align-items: center; justify-content: center; min-height: 250px; color: #909399">正在加载费用结构标杆对比...</div>
            <div class="panel-card" style="margin-bottom: 0">
              <div style="font-weight: 600; margin-bottom: 10px">费用分项标杆对标</div>
              <el-table :data="feeRows" size="small" border>
                <el-table-column prop="label" label="项目名称" />
                <el-table-column prop="actual" label="病例费用(元)" align="right" />
                <el-table-column prop="benchmark" label="院内标杆(元)" align="right" />
                <el-table-column label="状态" width="90" align="center">
                  <template #default="{ row }">
                    <el-tag size="small" :type="row.overBenchmark ? 'danger' : 'success'">{{ row.overBenchmark ? '偏高 ▲' : '达标 ✓' }}</el-tag>
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </div>
        </el-tab-pane>

        <!-- Tab 2: 监管信息 -->
        <el-tab-pane :label="`监管信息 (${violations.length})`" name="supervision">
          <div v-if="violations.length === 0" class="qc-callout success">当前病例未触发医保监管违规预警。</div>
          <div v-for="v in violations" :key="v.violationId || v.id" class="qc-callout" :class="v.alertLevel === 'red' || v.alert_level === 'red' ? 'danger' : ''">
            <div style="display: flex; justify-content: space-between; font-weight: 600; margin-bottom: 4px">
              <span>{{ v.ruleName || v.rule_name }}</span>
              <el-tag size="small" :type="(v.alertLevel || v.alert_level) === 'red' ? 'danger' : 'warning'">
                {{ (v.alertLevel || v.alert_level) === 'red' ? '红灯高危' : '黄灯预警' }}
              </el-tag>
            </div>
            <div>{{ v.reason || v.rule_name }}（项目：{{ v.itemName || v.item_name }}，金额：¥{{ v.violationAmt || v.violation_amt }}）</div>
          </div>
        </el-tab-pane>

        <!-- Tab 3: 轮询分组 -->
        <el-tab-pane label="轮询分组" name="polling">
          <el-table :data="pollingGroups" border size="small">
            <el-table-column prop="drgCode" label="分组代码" width="120">
              <template #default="{ row }">
                <b>{{ row.drgCode }}</b>
                <el-tag v-if="row.isCurrent" size="small" type="warning" style="margin-left: 6px">当前组</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="drgName" label="分组名称" />
            <el-table-column prop="groupType" label="分组类型" width="90" />
            <el-table-column prop="rw" label="权重" width="80" />
            <el-table-column prop="stdDays" label="标杆住院日" width="100" />
            <el-table-column prop="stdFee" label="DRG费用(元)" width="110" />
            <el-table-column prop="estSurplus" label="预计盈亏(元)" width="120">
              <template #default="{ row }">
                <span :style="{ color: row.estSurplus >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.estSurplus }}</span>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- Tab 4: 相似分组 -->
        <el-tab-pane label="相似分组" name="similar">
          <el-table :data="similarGroups" border size="small">
            <el-table-column prop="rank" label="序号" width="60" />
            <el-table-column prop="probability" label="组合概率(%)" width="110" />
            <el-table-column prop="score" label="分值" width="80" />
            <el-table-column prop="estFee" label="预估费用(元)" width="110" />
            <el-table-column prop="feeRatio" label="偏差倍数" width="90" />
            <el-table-column prop="drgCode" label="病组编码" width="100" />
            <el-table-column prop="drgName" label="病组名称" />
            <el-table-column prop="groupType" label="类型" width="90" />
          </el-table>
        </el-tab-pane>

        <!-- Tab 5: 模拟分组 -->
        <el-tab-pane label="模拟分组" name="simulate">
          <div class="multiplier-bar">
            <div class="mb-seg low">低倍率 (&lt;0.4)</div>
            <div class="mb-seg ok">正常 (结余)</div>
            <div class="mb-seg warn">正常 (超支)</div>
            <div class="mb-seg high">高倍率 (&gt;2.5)</div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 12px">
            <div class="panel-card">
              <div style="font-weight: 600; margin-bottom: 8px">诊断调整（含国家版 CC/MCC 标识）</div>
              <el-form label-width="80px" size="small">
                <el-form-item label="主要诊断">
                  <el-select v-model="simForm.mainDiagCode" filterable style="width: 100%">
                    <el-option v-for="d in icd10List" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
                  </el-select>
                </el-form-item>
                <el-form-item label="其他诊断">
                  <el-select v-model="simForm.otherDiagCodes" multiple filterable style="width: 100%">
                    <el-option v-for="d in icd10List" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
                  </el-select>
                </el-form-item>
              </el-form>
            </div>
            <div class="panel-card">
              <div style="font-weight: 600; margin-bottom: 8px">手术调整（按主诊智能推荐）</div>
              <el-form label-width="80px" size="small">
                <el-form-item label="手术操作">
                  <el-select v-model="simForm.operCodes" multiple filterable style="width: 100%">
                    <el-option v-for="o in icd9List" :key="o.code" :label="`${o.code} ${o.name} (${o.surgery_level})`" :value="o.code" />
                  </el-select>
                </el-form-item>
                <el-button type="primary" size="small" @click="runSimulate">执行模拟分组</el-button>
              </el-form>
            </div>
          </div>
        </el-tab-pane>

        <!-- Tab 6: 质控提醒 -->
        <el-tab-pane :label="`质控提醒 (${qcIssues.length})`" name="qc">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px">
            <span>病案号：<b>{{ patient.medcasno }}</b>（{{ patient.psn_name }}）</span>
            <span class="qc-stamp" :class="qcIssues.length > 0 ? 'fail' : 'pass'">{{ qcIssues.length > 0 ? '未通过' : '质控通过' }}</span>
          </div>
          <div v-if="qcIssues.length === 0" class="qc-callout success">病案首页质控规则全部校验通过。</div>
          <div v-for="q in qcIssues" :key="q.ruleCode" class="qc-callout" :class="q.severity === 'major' ? 'danger' : ''">
            <div><b>[{{ q.ruleCode }}] {{ q.ruleName }}</b></div>
            <div style="margin-top: 4px">{{ q.message }} — 建议：{{ q.suggestion }}</div>
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';
import EChartBox from '../../components/EChartBox.vue';

const route = useRoute();
const activeTab = ref('pregroup');
const patient = ref<any>({});
const pred = ref<any>(null);
const violations = ref<any[]>([]);
const qcIssues = ref<any[]>([]);
const feeRows = ref<any[]>([]);
const icd10List = ref<any[]>([]);
const icd9List = ref<any[]>([]);
const simForm = reactive({ mainDiagCode: 'C22.000', otherDiagCodes: ['K72.900'], operCodes: ['50.2200'] });
const pollingGroups = computed(() => pred.value?.pollingGroups || []);
const similarGroups = computed(() => pred.value?.similarGroups || []);

const radarOption = computed(() => {
  if (!feeRows.value.length) return {};
  return {
    tooltip: {},
    legend: { data: ['本病例', '院内标杆'], bottom: 0 },
    radar: {
      indicator: feeRows.value.map((r) => ({ name: r.label, max: Math.max(Number(r.actual) || 0, Number(r.benchmark) || 0, 1000) * 1.25 })),
      radius: '62%',
    },
    series: [
      {
        type: 'radar',
        data: [
          { value: feeRows.value.map((r) => Number(r.actual) || 0), name: '本病例', areaStyle: { opacity: 0.25 } },
          { value: feeRows.value.map((r) => Number(r.benchmark) || 0), name: '院内标杆', lineStyle: { type: 'dashed' } },
        ],
      },
    ],
  };
});

async function runWanda6001() {
  const resp = await api.post('/zfjg/prior/drgyjpt', {
    apinode: String(route.query.apinode || '3'),
    mdtrt: { mdtrt_id: patient.value.mdtrt_id || 'MDT20260001', psn_name: patient.value.psn_name || '张三', gend: '1', age: patient.value.age || 56, act_ipt_days: patient.value.act_ipt_days || 10, adm_caty: 'D01', adm_caty_name: '肝外一科' },
    diaglist: [
      { maindiag_flag: '1', diag_code: simForm.mainDiagCode, diag_name: simForm.mainDiagCode },
      ...simForm.otherDiagCodes.map((c) => ({ maindiag_flag: '0', diag_code: c, diag_name: c })),
    ],
    operlist: simForm.operCodes.map((c, idx) => ({ mainoper_flag: idx === 0 ? '1' : '0', oper_code: c, oper_name: c })),
    paylist: { zfy: Number(patient.value.total_fee || 48500), ypf: 12000, hcf: 14500, ylf: 13000, yjf: 6000, hlf: 2200, qtf: 800 },
    feelist: [
      { hilist_code: 'JY001', hilist_name: '生化全套', cnt: 1, pric: 240, det_item_fee_sumamt: 240 },
      { hilist_code: 'JY002', hilist_name: '肝功能常规', cnt: 1, pric: 85, det_item_fee_sumamt: 85 },
    ],
  });
  pred.value = resp.data.result.preGroup;
  violations.value = resp.data.result.supervision?.allAlerts || [];
  const es = resp.data.result.expenseStructure;
  if (!feeRows.value.length && es?.actual && es?.benchmark) {
    feeRows.value = [
      { label: '药品费', actual: es.actual.drug, benchmark: es.benchmark.drug, overBenchmark: es.actual.drug > es.benchmark.drug },
      { label: '耗材费', actual: es.actual.consumable, benchmark: es.benchmark.consumable, overBenchmark: es.actual.consumable > es.benchmark.consumable },
      { label: '医疗服务费', actual: es.actual.medical, benchmark: es.benchmark.medical, overBenchmark: es.actual.medical > es.benchmark.medical },
      { label: '医技检查费', actual: es.actual.tech, benchmark: es.benchmark.tech, overBenchmark: es.actual.tech > es.benchmark.tech },
      { label: '护理费', actual: es.actual.nursing, benchmark: es.benchmark.nursing, overBenchmark: es.actual.nursing > es.benchmark.nursing },
    ];
  }
  ElMessage.success('万达 6001 实时接口 (/zfjg/prior/drgyjpt) 调用成功');
}

async function runSimulate() {
  const resp = await api.post('/api/drg/inpatient/simulate', {
    caseId: patient.value.id,
    mainDiagCode: simForm.mainDiagCode,
    otherDiagCodes: simForm.otherDiagCodes,
    operCodes: simForm.operCodes,
    totalFee: Number(patient.value.total_fee || 45000),
  });
  pred.value = resp.data.data.after;
  ElMessage.success(`模拟分组已更新：${pred.value.drgCode}（RW=${pred.value.rw}）`);
}

onMounted(async () => {
  const caseId = String(route.query.caseId || 'CASE20260001');
  if (localStorage.getItem('drg_token')) {
    const [predRes, feeRes, d10, d9] = await Promise.all([
      api.get(`/api/drg/inpatient/predict/${caseId}`),
      api.get(`/api/drg/inpatient/fees/${caseId}`),
      api.get('/api/dict/icd10'),
      api.get('/api/dict/icd9'),
    ]);
    patient.value = predRes.data.data.caseInfo;
    pred.value = predRes.data.data.prediction;
    qcIssues.value = predRes.data.data.qc?.issues || [];
    violations.value = predRes.data.data.violations || [];
    feeRows.value = feeRes.data.data.structure || [];
    icd10List.value = d10.data.data || [];
    icd9List.value = d9.data.data || [];
    simForm.mainDiagCode = patient.value.main_diag_code;
    simForm.otherDiagCodes = (predRes.data.data.diags || []).filter((d: any) => !d.is_main).map((d: any) => d.diag_code);
    simForm.operCodes = (predRes.data.data.opers || []).map((o: any) => o.oper_code);
  } else {
    await runWanda6001();
  }
});
</script>

<style scoped>
.embed-page {
  min-height: 100vh;
  background: #f2f5f9;
  padding: 14px;
}
.embed-shell {
  max-width: 1120px;
  margin: 0 auto;
  background: #ffffff;
  border-radius: 8px;
  border: 1px solid #e4e7ed;
  padding: 14px 18px;
}
.patient-banner {
  background: #f7f9fc;
  border: 1px solid #e4ecf7;
  border-radius: 6px;
  padding: 12px 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}
.pt-left {
  display: flex;
  gap: 12px;
  align-items: center;
}
.pt-avatar {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #2684ff;
  color: #fff;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}
.pt-row1 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.pt-name {
  font-size: 16px;
  font-weight: 700;
}
.pt-meta {
  font-size: 12px;
  color: #606266;
}
.pt-row2 {
  font-size: 12.5px;
  color: #303133;
}
.group-strip {
  display: flex;
  gap: 24px;
  padding: 8px 12px;
  background: #edf5ff;
  border-radius: 4px;
  margin-bottom: 12px;
  font-size: 13px;
}
.six-kpis {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 10px;
  margin-bottom: 14px;
}
.mini-kpi {
  background: #ffffff;
  border: 1px solid #ebeef5;
  border-radius: 6px;
  padding: 10px;
  text-align: center;
}
.mk-label { font-size: 12px; color: #909399; margin-bottom: 4px; }
.mk-val { font-size: 17px; font-weight: 700; color: #303133; }
.mk-val.blue { color: #1890ff; }
.mk-val.green { color: #16a34a; }
.mk-val.red { color: #f5222d; }
.bottom-grid {
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  gap: 14px;
}
.multiplier-bar {
  display: grid;
  grid-template-columns: 1fr 2fr 2fr 1fr;
  border-radius: 4px;
  overflow: hidden;
  color: #fff;
  font-size: 12px;
  text-align: center;
}
.mb-seg { padding: 6px 4px; font-weight: 600; }
.mb-seg.low { background: #fa8c16; }
.mb-seg.ok { background: #16a34a; }
.mb-seg.warn { background: #1890ff; }
.mb-seg.high { background: #f5222d; }
.qc-stamp {
  border: 2px solid;
  border-radius: 4px;
  padding: 2px 12px;
  font-weight: 800;
  transform: rotate(-8deg);
}
.qc-stamp.fail { color: #f5222d; border-color: #f5222d; }
.qc-stamp.pass { color: #16a34a; border-color: #16a34a; }
</style>
