<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>第三方嵌入实时质控（医生端 / 病案端）</h2>
        <p>模拟在院内电子病历系统中集成调用实时质控页面，支持查看预测分组、质控结果、批注回复；病案端支持主诊/主手模拟分组与临床诊断差异对比</p>
      </div>
      <div class="page-header-actions">
        <el-radio-group v-model="roleType" size="small" @change="loadDetail">
          <el-radio-button value="doctor">医生端实时质控</el-radio-button>
          <el-radio-button value="coder">病案端实时质控</el-radio-button>
        </el-radio-group>
        <el-select v-model="caseId" size="small" filterable style="width: 220px" @change="loadDetail">
          <el-option v-for="c in caseOpts" :key="c.id" :label="`${c.medcasno} ${c.psn_name} (${c.dscg_dept_name})`" :value="c.id" />
        </el-select>
      </div>
    </div>

    <div v-if="detail" style="display: grid; grid-template-columns: 1.2fr 1fr; gap: 12px">
      <!-- Left: Prediction + Clinical Diff + Coder Simulation -->
      <div>
        <div class="panel-card">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px">
            <b>单份病例预测分组信息（{{ roleType === 'coder' ? '病案端视角' : '医生端视角' }}）</b>
            <el-tag :type="detail.qc.passed ? 'success' : 'danger'">{{ detail.qc.passed ? '质控通过' : `存在 ${detail.qc.issues.length} 项质控问题` }}</el-tag>
          </div>
          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">预测 DRG 分组</div><div class="kpi-value blue">{{ detail.prediction.drgCode || '未入组' }}</div><div class="kpi-sub">{{ detail.prediction.drgName }}</div></div>
            <div class="kpi-card" v-if="detail.personalization?.showRw !== false"><div class="kpi-label">权重 (RW)</div><div class="kpi-value">{{ detail.prediction.rw }}</div><div class="kpi-sub">CC/MCC: {{ detail.prediction.ccLevel }}</div></div>
            <div class="kpi-card" v-if="detail.personalization?.showSurplus !== false">
              <div class="kpi-label">预计结余</div>
              <div class="kpi-value" :class="detail.prediction.surplusAmt >= 0 ? 'green' : 'red'">¥{{ detail.prediction.surplusAmt }}</div>
              <div class="kpi-sub">总费用 ¥{{ detail.prediction.totalFee }}</div>
            </div>
          </div>

          <!-- Coder Clinical Diagnosis Diff (Item 18) -->
          <div v-if="roleType === 'coder' && detail.clinicalDiff" class="qc-callout" :class="detail.clinicalDiff.isConsistent ? 'success' : 'danger'">
            <b>与临床诊断对比：</b>
            {{ detail.clinicalDiff.isConsistent ? '编目主诊断与临床主诊断一致' : `存在差异！临床主诊：${detail.clinicalDiff.clinicalDiagCode} ${detail.clinicalDiff.clinicalDiagName} vs 病案编目主诊：${detail.clinicalDiff.coderDiagCode} ${detail.clinicalDiff.coderDiagName}` }}
          </div>

          <!-- Coder Simulation Controls (Item 18) -->
          <div v-if="roleType === 'coder'" style="margin-top: 10px; padding-top: 10px; border-top: 1px solid #ebeef5">
            <div style="font-weight: 600; margin-bottom: 8px">病案端实时调整主诊断 / 主手术模拟分组</div>
            <div class="filter-bar">
              <el-select v-model="simMainDiag" filterable size="small" style="width: 240px" placeholder="调整主诊断">
                <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
              </el-select>
              <el-select v-model="simMainOper" clearable filterable size="small" style="width: 240px" placeholder="调整主手术">
                <el-option v-for="o in icd9" :key="o.code" :label="`${o.code} ${o.name}`" :value="o.code" />
              </el-select>
              <el-button type="primary" size="small" @click="runCoderSim">模拟质控与分组</el-button>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div style="font-weight: 600; margin-bottom: 8px">实时质控结果明细</div>
          <div v-if="detail.qc.issues.length === 0" class="qc-callout success">所有病案首页规则校验均已通过。</div>
          <div v-for="q in detail.qc.issues" :key="q.ruleCode" class="qc-callout" :class="q.severity === 'major' ? 'danger' : ''">
            <b>[{{ q.ruleCode }}] {{ q.ruleName }}</b>
            <div>{{ q.message }}（建议：{{ q.suggestion }}）</div>
          </div>
        </div>
      </div>

      <!-- Right: Annotations & Reply (Items 17, 18) -->
      <div class="panel-card">
        <div style="font-weight: 600; margin-bottom: 10px">系统内批注与沟通回复</div>
        <div v-if="detail.annotations.length === 0" style="color: #909399; font-size: 13px; margin-bottom: 12px">当前病例暂无批注记录。</div>
        <div v-for="a in detail.annotations" :key="a.id" class="ann-box">
          <div style="display: flex; justify-content: space-between; font-size: 12px; color: #606266">
            <span><b>{{ a.author_name }}</b> · {{ a.preset_type || '质控批注' }}</span>
            <span>{{ a.created_at }}</span>
          </div>
          <div style="margin: 6px 0; font-size: 13px">{{ a.content }}</div>
          <div v-if="a.reply_content" class="ann-reply"><b>回复：</b>{{ a.reply_content }}（{{ a.replied_at }}）</div>
          <div v-else style="display: flex; gap: 6px; margin-top: 6px">
            <el-input v-model="replyInputs[a.id]" size="small" placeholder="填写批注回复内容..." />
            <el-button size="small" type="primary" @click="sendReply(a.id)">回复</el-button>
          </div>
        </div>

        <div style="margin-top: 14px; padding-top: 12px; border-top: 1px dashed #dcdfe6">
          <div style="font-weight: 600; margin-bottom: 8px">新增质控批注</div>
          <el-input v-model="newAnn" type="textarea" :rows="2" placeholder="输入批注提醒内容发送给临床/病案人员" />
          <el-button type="primary" size="small" style="margin-top: 8px" @click="addAnnotation">发送批注</el-button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';

const roleType = ref<'doctor' | 'coder'>('coder');
const caseId = ref('CASE20260036');
const caseOpts = ref<any[]>([]);
const detail = ref<any>(null);
const icd10 = ref<any[]>([]);
const icd9 = ref<any[]>([]);
const simMainDiag = ref('');
const simMainOper = ref('');
const replyInputs = reactive<Record<string, string>>({});
const newAnn = ref('');

async function loadDetail() {
  const resp = await api.get(`/api/emr-qc/embed/${roleType.value}/${caseId.value}`);
  detail.value = resp.data.data;
  simMainDiag.value = detail.value.caseInfo.main_diag_code;
  simMainOper.value = detail.value.caseInfo.main_oper_code || '';
}

async function runCoderSim() {
  const resp = await api.post(`/api/emr-qc/cases/${caseId.value}/simulate-qc`, {
    mainDiagCode: simMainDiag.value,
    operCodes: simMainOper.value ? [simMainOper.value] : [],
  });
  detail.value.prediction = resp.data.data.drgResult;
  detail.value.qc = resp.data.data.qcResult;
  ElMessage.success(`病案端模拟重算完成：${detail.value.prediction.drgCode || '未入组'}`);
}

async function sendReply(id: string) {
  const txt = replyInputs[id];
  if (!txt?.trim()) { ElMessage.warning('请输入回复内容'); return; }
  await api.post(`/api/emr-qc/annotations/${id}/reply`, { replyContent: txt });
  ElMessage.success('批注回复成功');
  await loadDetail();
}

async function addAnnotation() {
  if (!newAnn.value.trim()) return;
  await api.post('/api/emr-qc/annotations', { caseId: caseId.value, domain: 'emr', content: newAnn.value });
  newAnn.value = '';
  ElMessage.success('批注已发送');
  await loadDetail();
}

onMounted(async () => {
  const [cRes, d10, d9] = await Promise.all([
    api.get('/api/drg/analytics/cases', { params: { pageSize: 40 } }),
    api.get('/api/dict/icd10'),
    api.get('/api/dict/icd9'),
  ]);
  caseOpts.value = cRes.data.data.list;
  icd10.value = d10.data.data;
  icd9.value = d9.data.data;
  if (caseOpts.value.length && !caseOpts.value.some((x) => x.id === caseId.value)) {
    caseId.value = caseOpts.value[0].id;
  }
  await loadDetail();
});
</script>

<style scoped>
.ann-box {
  background: #f8fafc;
  border: 1px solid #e6ebf5;
  border-radius: 6px;
  padding: 10px 12px;
  margin-bottom: 10px;
}
.ann-reply {
  background: #eef6ff;
  border-radius: 4px;
  padding: 6px 8px;
  font-size: 12.5px;
  color: #1d4ed8;
}
</style>
