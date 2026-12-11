<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>首页问题检测</h2>
        <p>分类查看重点问题病案、一般问题病案的具体问题及病例分布情况，支持模拟质控/模拟分组与快捷批注</p>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">重点问题病案数</div><div class="kpi-value red">{{ dist.majorCount ?? 0 }}</div></div>
      <div class="kpi-card"><div class="kpi-label">一般问题病案数</div><div class="kpi-value amber">{{ dist.generalCount ?? 0 }}</div></div>
      <div class="kpi-card"><div class="kpi-label">提醒关注问题</div><div class="kpi-value blue">{{ dist.hintCount ?? 0 }}</div></div>
      <div class="kpi-card"><div class="kpi-label">触发规则类别数</div><div class="kpi-value">{{ dist.byRule?.length ?? 0 }}</div></div>
    </div>

    <div style="margin-bottom: 12px">
      <EChartBox title="首页质控问题触发规则分布（TOP 10）" :option="ruleChartOpt" height="210px" />
    </div>

    <div class="panel-card">
      <div class="filter-bar">
        <el-radio-group v-model="query.severity" size="small" @change="loadData">
          <el-radio-button value="all">全部问题</el-radio-button>
          <el-radio-button value="major">重点问题病案</el-radio-button>
          <el-radio-button value="general">一般问题病案</el-radio-button>
        </el-radio-group>
        <el-input v-model="query.keyword" size="small" placeholder="患者/病案号/规则名" style="width: 200px" clearable @keyup.enter="loadData" />
        <el-button type="primary" size="small" @click="loadData">筛选</el-button>
      </div>

      <el-table :data="list" border size="small">
        <el-table-column prop="medcasno" label="病案号" width="120" />
        <el-table-column prop="psn_name" label="姓名" width="85" />
        <el-table-column prop="dscg_dept_name" label="科室" width="120" />
        <el-table-column prop="doctor_name" label="医生" width="80" />
        <el-table-column label="问题分级" width="95">
          <template #default="{ row }">
            <el-tag size="small" :type="row.severity === 'major' ? 'danger' : 'warning'">
              {{ row.severity === 'major' ? '重点问题' : '一般问题' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="rule_name" label="质控规则" min-width="200" show-overflow-tooltip />
        <el-table-column prop="message" label="具体问题描述" min-width="220" show-overflow-tooltip />
        <el-table-column label="操作" width="165" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openSim(row)">模拟质控/分组</el-button>
            <el-button link type="warning" size="small" @click="openAnn(row)">填写批注</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="simDialog" :title="`病例详情与模拟质控分组 — ${curRow?.medcasno || ''}`" width="680px">
      <el-descriptions v-if="curRow" :column="3" border size="small" style="margin-bottom: 12px">
        <el-descriptions-item label="患者姓名">{{ curRow.psn_name }}</el-descriptions-item>
        <el-descriptions-item label="出院科室">{{ curRow.dscg_dept_name }}</el-descriptions-item>
        <el-descriptions-item label="主诊医生">{{ curRow.doctor_name }}</el-descriptions-item>
        <el-descriptions-item label="总费用">¥{{ curRow.total_fee }}</el-descriptions-item>
        <el-descriptions-item label="当前DRG">{{ curRow.drg_code || '未入组' }} {{ curRow.drg_name || '' }}</el-descriptions-item>
        <el-descriptions-item label="当前结余">¥{{ curRow.surplus_amt }}</el-descriptions-item>
        <el-descriptions-item label="触发问题" :span="3">{{ curRow.rule_name }}：{{ curRow.message }}</el-descriptions-item>
      </el-descriptions>
      <el-form label-width="85px" size="small">
        <el-form-item label="主要诊断">
          <el-select v-model="simDiag" filterable style="width: 100%">
            <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="次要诊断">
          <el-select v-model="simOtherDiags" multiple filterable clearable style="width: 100%" placeholder="可增删合并症/并发症（CC/MCC）">
            <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="主要手术">
          <el-select v-model="simOper" clearable filterable style="width: 100%">
            <el-option v-for="o in icd9" :key="o.code" :label="`${o.code} ${o.name}`" :value="o.code" />
          </el-select>
        </el-form-item>
        <el-button type="primary" size="small" @click="runSim">立即模拟校验与分组</el-button>
      </el-form>
      <div v-if="simRes" style="margin-top: 14px">
        <div class="qc-callout success">
          模拟入组：<b>{{ simRes.drgResult.drgCode || '未入组' }}</b> {{ simRes.drgResult.drgName }} | RW={{ simRes.drgResult.rw }} | 预计结余 ¥{{ simRes.drgResult.surplusAmt }}
        </div>
        <div style="font-size: 13px; margin-bottom: 6px">模拟质控状态：<b>{{ simRes.qcResult.passed ? '通过 ✓' : `仍有 ${simRes.qcResult.issues.length} 条问题` }}</b></div>
        <div v-for="iss in simRes.qcResult.issues || []" :key="iss.ruleCode" class="qc-callout" :class="iss.severity === 'major' ? 'danger' : ''">
          <b>[{{ iss.ruleCode }}] {{ iss.ruleName }}</b>：{{ iss.message }}
        </div>
      </div>
    </el-dialog>

    <el-dialog v-model="annDialog" :title="`填写质控批注 — ${curRow?.medcasno || ''}`" width="480px">
      <el-form label-width="85px" size="small">
        <el-form-item label="快捷批注">
          <el-select v-model="annPreset" placeholder="选择预置批注模板" style="width: 100%" @change="applyPreset">
            <el-option v-for="p in presets" :key="p.id" :label="`${p.category} - ${p.title}`" :value="p.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="批注内容"><el-input v-model="annContent" type="textarea" :rows="3" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="annDialog = false">取消</el-button>
        <el-button type="primary" @click="submitAnn">发送批注</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';
import EChartBox from '../../components/EChartBox.vue';

const query = reactive({ severity: 'all', keyword: '' });
const dist = ref<any>({});
const list = ref<any[]>([]);
const icd10 = ref<any[]>([]);
const icd9 = ref<any[]>([]);
const presets = ref<any[]>([]);

const simDialog = ref(false);
const curRow = ref<any>(null);
const simDiag = ref('');
const simOtherDiags = ref<string[]>([]);
const simOper = ref('');
const simRes = ref<any>(null);

const ruleChartOpt = computed(() => {
  const top = (dist.value.byRule || []).slice(0, 10);
  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 45, right: 20, top: 18, bottom: 52 },
    xAxis: { type: 'category', data: top.map((r: any) => r.ruleName), axisLabel: { rotate: 18, fontSize: 10 } },
    yAxis: { type: 'value', name: '条次' },
    series: [{ type: 'bar', data: top.map((r: any) => ({ value: r.count, itemStyle: { color: r.severity === 'major' ? '#ef4444' : '#f59e0b' } })) }],
  };
});

const annDialog = ref(false);
const annPreset = ref('');
const annContent = ref('');

async function loadData() {
  const resp = await api.get('/api/emr-qc/issues', { params: query });
  dist.value = resp.data.data.distribution;
  list.value = resp.data.data.list;
}

function openSim(row: any) {
  curRow.value = row;
  simDiag.value = row.main_diag_code;
  simOtherDiags.value = [];
  simOper.value = row.main_oper_code || '';
  simRes.value = null;
  simDialog.value = true;
}

async function runSim() {
  const resp = await api.post(`/api/emr-qc/cases/${curRow.value.case_id}/simulate-qc`, {
    mainDiagCode: simDiag.value,
    otherDiagCodes: simOtherDiags.value,
    operCodes: simOper.value ? [simOper.value] : [],
  });
  simRes.value = resp.data.data;
}

function openAnn(row: any) {
  curRow.value = row;
  annPreset.value = '';
  annContent.value = '';
  annDialog.value = true;
}

function applyPreset(id: string) {
  const p = presets.value.find((x) => x.id === id);
  if (p) annContent.value = p.template_text;
}

async function submitAnn() {
  if (!annContent.value.trim()) return;
  await api.post('/api/emr-qc/annotations', {
    caseId: curRow.value.case_id,
    domain: 'emr',
    presetType: presets.value.find((x) => x.id === annPreset.value)?.title || '问题病案批注',
    content: annContent.value,
  });
  ElMessage.success('批注已发送');
  annDialog.value = false;
}

onMounted(async () => {
  const [d10, d9, pRes] = await Promise.all([api.get('/api/dict/icd10'), api.get('/api/dict/icd9'), api.get('/api/emr-qc/settings/annotation-presets')]);
  icd10.value = d10.data.data;
  icd9.value = d9.data.data;
  presets.value = pRes.data.data;
  await loadData();
});
</script>
