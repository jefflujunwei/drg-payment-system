<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>同屏质控（病案首页 vs 医保结算清单）</h2>
        <p>左右 50%/50% 同屏对比同一病例的两份文书与两套质控结果，支持病案模拟调整、清单编辑保存、推荐更多组合参考及一键通过/退回/撤销</p>
      </div>
      <div class="page-header-actions">
        <el-select v-model="caseId" filterable size="small" style="width: 260px" @change="loadDual">
          <el-option v-for="c in caseOpts" :key="c.id" :label="`${c.medcasno} ${c.psn_name} (${c.dscg_dept_name})`" :value="c.id" />
        </el-select>
        <el-button type="primary" size="small" @click="loadDual">刷新比对</el-button>
      </div>
    </div>

    <div v-if="dual" class="qc-callout" :class="dual.dualScreenDiff.mainDiagConsistent ? 'success' : 'danger'">
      <b>文书一致性比对结论：</b>
      主诊断 {{ dual.dualScreenDiff.mainDiagConsistent ? '一致 ✓' : '不一致 ✕（请核对调整）' }} |
      主手术 {{ dual.dualScreenDiff.mainOperConsistent ? '一致 ✓' : '不一致 ✕' }} |
      当前清单审核状态：<el-tag size="small">{{ dual.setlList?.audit_status || '未生成' }}</el-tag>
    </div>

    <!-- 50/50 Dual Screen Cards (Matches image44) -->
    <div v-if="dual" style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px">
      <!-- Left: 病案首页 -->
      <div class="panel-card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px">
          <b>左侧 · 病案首页（模拟分组：{{ emrDrg?.drgCode || '未入组' }} / RW {{ emrDrg?.rw }}）</b>
          <el-button type="primary" plain size="small" @click="simulateEmr">模拟调整病案入组</el-button>
        </div>

        <el-form label-width="75px" size="small" style="margin-bottom: 10px">
          <el-form-item label="病案主诊">
            <el-select v-model="emrMainDiag" filterable style="width: 100%">
              <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
            </el-select>
          </el-form-item>
          <el-form-item label="病案次诊">
            <el-select v-model="emrOtherDiags" multiple filterable clearable style="width: 100%" placeholder="选择次要诊断（CC/MCC）">
              <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
            </el-select>
          </el-form-item>
          <el-form-item label="病案主手">
            <el-select v-model="emrMainOper" clearable filterable style="width: 100%">
              <el-option v-for="o in icd9" :key="o.code" :label="`${o.code} ${o.name}`" :value="o.code" />
            </el-select>
          </el-form-item>
        </el-form>

        <div style="font-weight: 600; font-size: 13px; margin-bottom: 6px">病案首页规则质控结果 ({{ emrIssues.length }})</div>
        <div v-if="emrIssues.length === 0" class="qc-callout success">病案首页质控校验通过 ✓</div>
        <div v-for="i in emrIssues" :key="i.ruleCode" class="qc-callout" :class="i.severity === 'major' ? 'danger' : ''">
          <b>[{{ i.ruleCode }}] {{ i.ruleName }}</b>：{{ i.message }}
        </div>
      </div>

      <!-- Right: 医保结算清单 -->
      <div class="panel-card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px">
          <b>右侧 · 医保结算清单（当前入组：{{ setlDrg?.drgCode || '未入组' }} / 结余 ¥{{ setlDrg?.surplusAmt }}）</b>
          <el-button type="primary" size="small" @click="saveSetl">保存清单调整</el-button>
        </div>

        <el-form label-width="75px" size="small" style="margin-bottom: 10px">
          <el-form-item label="清单主诊">
            <el-select v-model="setlMainDiag" filterable style="width: 100%">
              <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
            </el-select>
          </el-form-item>
          <el-form-item label="清单次诊">
            <el-select v-model="setlOtherDiags" multiple filterable clearable style="width: 100%" placeholder="选择结算清单次要诊断（CC/MCC）">
              <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
            </el-select>
          </el-form-item>
          <el-form-item label="清单主手">
            <el-select v-model="setlMainOper" clearable filterable style="width: 100%">
              <el-option v-for="o in icd9" :key="o.code" :label="`${o.code} ${o.name}`" :value="o.code" />
            </el-select>
          </el-form-item>
        </el-form>

        <div style="font-weight: 600; font-size: 13px; margin-bottom: 6px">结算清单规则质控结果 ({{ setlIssues.length }})</div>
        <div v-if="setlIssues.length === 0" class="qc-callout success">结算清单质控校验通过 ✓</div>
        <div v-for="i in setlIssues" :key="i.ruleCode" class="qc-callout" :class="i.severity === 'major' ? 'danger' : ''">
          <b>[{{ i.ruleCode }}] {{ i.ruleName }}</b>：{{ i.message }}
        </div>

        <!-- Recommended Combos -->
        <div style="margin-top: 12px; padding-top: 10px; border-top: 1px solid #ebeef5">
          <div style="font-weight: 600; font-size: 13px; margin-bottom: 6px">基于清单信息推荐更多组合参考</div>
          <el-table :data="dual.moreCombos?.combos || []" border size="small">
            <el-table-column prop="strategy" label="优选策略" width="145" />
            <el-table-column prop="drgCode" label="推荐DRG" width="85" />
            <el-table-column prop="rw" label="RW" width="60" />
            <el-table-column prop="surplusDelta" label="结余变化" width="90">
              <template #default="{ row }">
                <span :style="{ color: row.surplusDelta >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.surplusDelta >= 0 ? `+${row.surplusDelta}` : row.surplusDelta }}</span>
              </template>
            </el-table-column>
            <el-table-column label="套用" width="70">
              <template #default="{ row }">
                <el-button link type="primary" size="small" @click="applyCombo(row)">选用</el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>

        <div style="margin-top: 12px; display: flex; justify-content: flex-end; gap: 8px">
          <el-button type="success" size="small" @click="doAction('approve')">清单审核通过</el-button>
          <el-button type="danger" plain size="small" @click="doAction('reject')">审核退回</el-button>
          <el-button type="warning" plain size="small" @click="doAction('revoke')">审核撤销</el-button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';

const caseId = ref('CASE20260033');
const caseOpts = ref<any[]>([]);
const icd10 = ref<any[]>([]);
const icd9 = ref<any[]>([]);
const dual = ref<any>(null);
const emrMainDiag = ref('');
const emrOtherDiags = ref<string[]>([]);
const emrMainOper = ref('');
const setlMainDiag = ref('');
const setlOtherDiags = ref<string[]>([]);
const setlMainOper = ref('');
const emrDrg = ref<any>(null);
const setlDrg = ref<any>(null);
const emrIssues = ref<any[]>([]);
const setlIssues = ref<any[]>([]);

async function loadDual() {
  const resp = await api.get(`/api/emr-qc/dual-screen/${caseId.value}`);
  dual.value = resp.data.data;
  emrDrg.value = dual.value.emrDrg;
  setlDrg.value = dual.value.setlDrg;
  emrIssues.value = dual.value.emrQcIssues || [];
  setlIssues.value = dual.value.setlQcIssues || [];
  emrMainDiag.value = dual.value.dualScreenDiff.emrMainDiag?.diag_code || dual.value.caseInfo.main_diag_code;
  emrOtherDiags.value = (dual.value.dualScreenDiff.emrDiags || []).filter((d: any) => !d.is_main).map((d: any) => d.diag_code);
  emrMainOper.value = dual.value.dualScreenDiff.emrMainOper?.oper_code || '';
  setlMainDiag.value = dual.value.dualScreenDiff.setlMainDiag?.diag_code || dual.value.caseInfo.main_diag_code;
  setlOtherDiags.value = (dual.value.dualScreenDiff.setlDiags || []).filter((d: any) => !d.is_main).map((d: any) => d.diag_code);
  setlMainOper.value = dual.value.dualScreenDiff.setlMainOper?.oper_code || '';
}

async function simulateEmr() {
  const emrDiagsPayload = [
    { diag_code: emrMainDiag.value, diag_name: icd10.value.find((d) => d.code === emrMainDiag.value)?.name || emrMainDiag.value, is_main: 1 },
    ...emrOtherDiags.value
      .filter((code) => code !== emrMainDiag.value)
      .map((code) => ({ diag_code: code, diag_name: icd10.value.find((d) => d.code === code)?.name || code, is_main: 0 })),
  ];
  const resp = await api.post(`/api/emr-qc/dual-screen/${caseId.value}/simulate-emr`, {
    emrDiags: emrDiagsPayload,
    emrOpers: emrMainOper.value ? [{ oper_code: emrMainOper.value, oper_name: icd9.value.find((o) => o.code === emrMainOper.value)?.name || emrMainOper.value, is_main: 1 }] : [],
  });
  emrDrg.value = resp.data.data.drg;
  emrIssues.value = resp.data.data.qc.emrIssues;
  ElMessage.success(`病案端模拟完成：${emrDrg.value.drgCode || '未入组'}`);
}

async function saveSetl() {
  const diagObj = icd10.value.find((d) => d.code === setlMainDiag.value);
  const operObj = icd9.value.find((o) => o.code === setlMainOper.value);
  const setlDiagsPayload = [
    { diag_code: setlMainDiag.value, diag_name: diagObj?.name || setlMainDiag.value, is_main: 1, cc_level: diagObj?.cc_level || 'NONE' },
    ...setlOtherDiags.value
      .filter((code) => code !== setlMainDiag.value)
      .map((code) => {
        const o = icd10.value.find((d) => d.code === code);
        return { diag_code: code, diag_name: o?.name || code, is_main: 0, cc_level: o?.cc_level || 'NONE' };
      }),
  ];
  const resp = await api.put(`/api/emr-qc/dual-screen/${caseId.value}/save-setl`, {
    setlDiags: setlDiagsPayload,
    setlOpers: setlMainOper.value ? [{ oper_code: setlMainOper.value, oper_name: operObj?.name || setlMainOper.value, is_main: 1 }] : [],
  });
  setlDrg.value = resp.data.data.drg;
  ElMessage.success('结算清单调整已保存并重算入组');
  await loadDual();
}

function applyCombo(combo: any) {
  setlMainDiag.value = combo.mainDiagCode;
  setlMainOper.value = combo.operCodes?.[0] || '';
  ElMessage.info(`已套用「${combo.strategy}」，点击「保存清单调整」即可生效`);
}

async function doAction(action: 'approve' | 'reject' | 'revoke') {
  const resp = await api.post(`/api/emr-qc/dual-screen/${caseId.value}/action`, { action });
  ElMessage.success(resp.data.msg);
  await loadDual();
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
  await loadDual();
});
</script>
