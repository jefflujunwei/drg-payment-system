<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>风险病例核查</h2>
        <p>跟踪全院疑似入错组病例、编码前后分组不一致病例及无分组病例，展示问题病例分布及占比并支持模拟分组与批注</p>
      </div>
    </div>

    <div class="kpi-grid">
      <div v-for="d in summary.distribution || []" :key="d.type" class="kpi-card">
        <div class="kpi-label">{{ d.label }}</div>
        <div class="kpi-value red">{{ d.count }} 例</div>
        <div class="kpi-sub">占全院比例 {{ d.ratio }}%</div>
      </div>
    </div>

    <div class="panel-card">
      <div class="filter-bar">
        <el-radio-group v-model="riskType" size="small" @change="loadData">
          <el-radio-button value="all">全部风险病例</el-radio-button>
          <el-radio-button value="wrong_group">疑似入错组</el-radio-button>
          <el-radio-button value="coding_changed">编码前后分组不一致</el-radio-button>
          <el-radio-button value="ungrouped">无分组/歧义病例</el-radio-button>
        </el-radio-group>
      </div>

      <el-table :data="list" border size="small">
        <el-table-column prop="medcasno" label="病案号" width="120" />
        <el-table-column prop="psn_name" label="姓名" width="85" />
        <el-table-column prop="dscg_dept_name" label="出院科室" width="125" />
        <el-table-column prop="doctor_name" label="主诊医生" width="85" />
        <el-table-column prop="pre_code_drg_code" label="编码前DRG" width="95" />
        <el-table-column prop="drg_code" label="编码后DRG" width="95">
          <template #default="{ row }">{{ row.drg_code || '未入组' }}</template>
        </el-table-column>
        <el-table-column prop="total_fee" label="总费用(元)" width="100" />
        <el-table-column label="风险标签" min-width="200">
          <template #default="{ row }">
            <el-tag v-for="rt in row.riskTypes" :key="rt" size="small" type="danger" style="margin: 2px">
              {{ rt === 'wrong_group' ? '疑似入错组' : rt === 'coding_changed' ? '编码前后不一致' : '无分组病例' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="170" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openSimDialog(row)">详情与模拟分组</el-button>
            <el-button link type="warning" size="small" @click="quickAnn(row)">填写批注</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="simDialog" :title="`风险病例核查与模拟分组 — ${curRow?.medcasno || ''}`" width="680px">
      <el-descriptions v-if="curRow" :column="3" border size="small" style="margin-bottom: 12px">
        <el-descriptions-item label="患者姓名">{{ curRow.psn_name }}</el-descriptions-item>
        <el-descriptions-item label="出院科室">{{ curRow.dscg_dept_name }}</el-descriptions-item>
        <el-descriptions-item label="主诊医生">{{ curRow.doctor_name }}</el-descriptions-item>
        <el-descriptions-item label="编码前DRG">{{ curRow.pre_code_drg_code || '无' }}</el-descriptions-item>
        <el-descriptions-item label="编码后DRG">{{ curRow.drg_code || '未入组' }}</el-descriptions-item>
        <el-descriptions-item label="总费用">¥{{ curRow.total_fee }}</el-descriptions-item>
      </el-descriptions>
      <el-form label-width="85px" size="small">
        <el-form-item label="主要诊断">
          <el-select v-model="simForm.mainDiagCode" filterable style="width: 100%">
            <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="次要诊断">
          <el-select v-model="simForm.otherDiagCodes" multiple filterable clearable style="width: 100%" placeholder="选择合并症/并发症（CC/MCC）">
            <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="主要手术">
          <el-select v-model="simForm.mainOperCode" clearable filterable style="width: 100%">
            <el-option v-for="o in icd9" :key="o.code" :label="`${o.code} ${o.name}`" :value="o.code" />
          </el-select>
        </el-form-item>
        <el-button type="primary" size="small" @click="runSim">执行模拟质控与分组</el-button>
      </el-form>
      <div v-if="simRes" style="margin-top: 12px">
        <div class="qc-callout success">
          模拟入组：<b>{{ simRes.drgResult.drgCode || '未入组' }}</b> {{ simRes.drgResult.drgName }} | RW={{ simRes.drgResult.rw }} | 预计结余 ¥{{ simRes.drgResult.surplusAmt }}
        </div>
        <div style="font-size: 13px; margin-bottom: 6px">模拟质控结果：<b>{{ simRes.qcResult.passed ? '通过 ✓' : `触发 ${simRes.qcResult.issues.length} 条质控提示` }}</b></div>
        <div v-for="iss in simRes.qcResult.issues || []" :key="iss.ruleCode" class="qc-callout" :class="iss.severity === 'major' ? 'danger' : ''">
          <b>[{{ iss.ruleCode }}] {{ iss.ruleName }}</b>：{{ iss.message }}
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../../api/client';

const riskType = ref('all');
const summary = ref<any>({});
const list = ref<any[]>([]);
const icd10 = ref<any[]>([]);
const icd9 = ref<any[]>([]);
const simDialog = ref(false);
const curRow = ref<any>(null);
const simForm = reactive({ mainDiagCode: '', otherDiagCodes: [] as string[], mainOperCode: '' });
const simRes = ref<any>(null);

async function loadData() {
  const resp = await api.get('/api/emr-qc/risk-cases', { params: { riskType: riskType.value } });
  summary.value = resp.data.data.summary;
  list.value = resp.data.data.list;
}

function openSimDialog(row: any) {
  curRow.value = row;
  simForm.mainDiagCode = row.main_diag_code || '';
  simForm.otherDiagCodes = [];
  simForm.mainOperCode = row.main_oper_code || '';
  simRes.value = null;
  simDialog.value = true;
}

async function runSim() {
  const resp = await api.post(`/api/emr-qc/cases/${curRow.value.id}/simulate-qc`, {
    mainDiagCode: simForm.mainDiagCode,
    otherDiagCodes: simForm.otherDiagCodes,
    operCodes: simForm.mainOperCode ? [simForm.mainOperCode] : [],
  });
  simRes.value = resp.data.data;
}

async function quickAnn(row: any) {
  const { value } = await ElMessageBox.prompt(`请填写病例 ${row.medcasno}（${row.psn_name}）的风险核查批注：`, '风险病例批注', {
    confirmButtonText: '发送',
    cancelButtonText: '取消',
    inputValue: '请核实主要诊断及主手术操作编码是否漏填或错编。',
  });
  if (value) {
    await api.post('/api/emr-qc/annotations', { caseId: row.id, domain: 'emr', presetType: '风险病例核查', content: value });
    ElMessage.success('风险批注已发送至临床与病案端');
  }
}

onMounted(async () => {
  const [d10, d9] = await Promise.all([api.get('/api/dict/icd10'), api.get('/api/dict/icd9')]);
  icd10.value = d10.data.data;
  icd9.value = d9.data.data;
  await loadData();
});
</script>
