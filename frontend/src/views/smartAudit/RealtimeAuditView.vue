<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>HIS / EMR 医保智能实时审核仿真工作站（支付监管一体化）</h2>
        <p>完整演示医生门诊开处方、住院开医嘱、护士执行医嘱、出院预审四大场景，触发绿/黄/红三色分级提醒、强制前置拦截、审核备案及 DRG 支付联动</p>
      </div>
      <div class="page-header-actions">
        <el-button size="small" type="danger" plain @click="loadPreset('red')">演示：红灯强制拦截</el-button>
        <el-button size="small" type="warning" plain @click="loadPreset('yellow')">演示：黄灯联合违规+备案</el-button>
        <el-button size="small" type="success" plain @click="loadPreset('nurse')">演示：护士执行医嘱审核</el-button>
      </div>
    </div>

    <div style="display: grid; grid-template-columns: 1.15fr 1fr; gap: 14px">
      <!-- Left: Simulated HIS Order / Nursing / Discharge Panel -->
      <div class="panel-card">
        <div style="font-weight: 600; margin-bottom: 10px">临床工作站模拟开单与实时触发</div>
        <el-form label-width="92px" size="small">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px">
            <el-form-item label="实时审核场景">
              <el-select v-model="form.scene" style="width: 100%">
                <el-option label="医生门诊开处方" value="outpatient_rx" />
                <el-option label="医生住院开医嘱" value="inpatient_order" />
                <el-option label="护士执行医嘱/收费" value="nurse_exec" />
                <el-option label="办理预出院/出院一键审核" value="pre_discharge" />
              </el-select>
            </el-form-item>
            <el-form-item label="提醒触发环节">
              <el-radio-group v-model="form.triggerStage">
                <el-radio value="single_item">单条医嘱</el-radio>
                <el-radio value="save_order">保存处方综合</el-radio>
              </el-radio-group>
            </el-form-item>
            <el-form-item label="患者姓名"><el-input v-model="form.psnName" /></el-form-item>
            <el-form-item label="患者性别">
              <el-radio-group v-model="form.gend">
                <el-radio value="1">男</el-radio>
                <el-radio value="2">女</el-radio>
              </el-radio-group>
            </el-form-item>
            <el-form-item label="开单科室">
              <el-select v-model="form.deptCode" style="width: 100%" @change="syncDeptName">
                <el-option v-for="d in depts" :key="d.code" :label="d.name" :value="d.code" />
              </el-select>
            </el-form-item>
            <el-form-item label="当前主要诊断">
              <el-select v-model="form.mainDiagCode" filterable style="width: 100%">
                <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name}`" :value="d.code" />
              </el-select>
            </el-form-item>
          </div>
        </el-form>

        <div style="display: flex; justify-content: space-between; align-items: center; margin: 10px 0 6px">
          <b style="font-size: 13px">本次开具处方 / 医嘱收费项目明细</b>
          <el-button size="small" plain @click="addItemRow">+ 添加医嘱项目</el-button>
        </div>
        <el-table :data="form.items" border size="small" style="margin-bottom: 12px">
          <el-table-column label="项目名称" min-width="190">
            <template #default="{ row }"><el-input v-model="row.itemName" size="small" /></template>
          </el-table-column>
          <el-table-column label="数量" width="90">
            <template #default="{ row }"><el-input-number v-model="row.qty" :min="1" size="small" controls-position="right" style="width: 72px" /></template>
          </el-table-column>
          <el-table-column label="金额(元)" width="105">
            <template #default="{ row }"><el-input-number v-model="row.amount" :min="1" size="small" controls-position="right" style="width: 88px" /></template>
          </el-table-column>
          <el-table-column label="删" width="55">
            <template #default="{ $index }"><el-button link type="danger" size="small" @click="form.items.splice($index, 1)">移除</el-button></template>
          </el-table-column>
        </el-table>

        <div style="display: flex; gap: 10px">
          <el-button type="primary" @click="runCheck">提交医嘱并触发实时审核</el-button>
          <el-button type="info" plain @click="checkPreDischargeCase">一键预出院违规总览</el-button>
        </div>
      </div>

      <!-- Right: Integrated Supervision + DRG Pre-Grouping Feedback Panel (Items 70, 71, 74) -->
      <div>
        <div class="panel-card">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px">
            <b>实时审核结果（三色分级与前置拦截）</b>
            <el-tag v-if="auditRes" :type="auditRes.canProceed ? (auditRes.requiresOverrideReason ? 'warning' : 'success') : 'danger'">
              {{ !auditRes.canProceed ? '红灯强制拦截：禁止开具医嘱' : auditRes.requiresOverrideReason ? '黄灯警告：需填理由备案' : '校验通过' }}
            </el-tag>
          </div>

          <div v-if="!auditRes" style="color: #909399; font-size: 13px">点击左侧演示按钮或「提交医嘱并触发实时审核」查看实时审核与支付监管一体化效果。</div>

          <template v-else>
            <!-- Red Force Block Alerts -->
            <div v-for="a in auditRes.redAlerts" :key="a.violationId" class="qc-callout danger">
              <div style="font-weight: 700">🔴 [强制拦截 · {{ a.ruleCode }}] {{ a.ruleName }}</div>
              <div style="margin-top: 4px">{{ a.reason }}</div>
              <div style="margin-top: 4px; font-size: 12px"><b>处理要求：</b>红灯违规无法开具医嘱，请返回修正处方项目！</div>
            </div>

            <!-- Yellow Warning + Override Filing (Item 71) -->
            <div v-for="a in auditRes.yellowAlerts" :key="a.violationId" class="qc-callout">
              <div style="font-weight: 700">🟡 [涉嫌违规 · {{ a.ruleCode }}] {{ a.ruleName }}</div>
              <div style="margin-top: 4px">{{ a.reason }}</div>
            </div>

            <div v-if="auditRes.requiresOverrideReason" style="margin: 10px 0; padding: 10px; background: #fffbe6; border: 1px solid #ffe58f; border-radius: 6px">
              <div style="font-weight: 600; font-size: 13px; margin-bottom: 6px">审核备案：如需继续使用上述黄灯预警项目，请填写临床合理说明理由</div>
              <div style="display: flex; gap: 8px">
                <el-input v-model="overrideReason" size="small" placeholder="如：术后急诊复查肝功能指标动态变化，具有明确临床指征" />
                <el-button type="warning" size="small" @click="submitOverride">提交备案继续执行</el-button>
              </div>
            </div>

            <!-- Green Soft Hints -->
            <div v-for="a in auditRes.greenAlerts" :key="a.violationId" class="qc-callout success">
              <div style="font-weight: 700">🟢 [温和提示 · {{ a.ruleCode }}] {{ a.ruleName }}</div>
              <div style="margin-top: 4px">{{ a.reason }}</div>
            </div>
          </template>
        </div>

        <!-- Integrated Payment + DRG Grouping Card (Item 74) -->
        <div v-if="auditRes?.drgPrediction" class="panel-card">
          <div style="font-weight: 600; margin-bottom: 8px">支付监管一体化 — 同步 DRG 预分组测算</div>
          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">同步入组 DRG</div><div class="kpi-value blue">{{ auditRes.drgPrediction.drgCode || '未入组' }}</div><div class="kpi-sub">{{ auditRes.drgPrediction.drgName }}</div></div>
            <div class="kpi-card"><div class="kpi-label">权重 / 标准费用</div><div class="kpi-value">{{ auditRes.drgPrediction.rw }} / ¥{{ auditRes.drgPrediction.stdFee }}</div></div>
            <div class="kpi-card"><div class="kpi-label">预计盈亏</div><div class="kpi-value" :class="auditRes.drgPrediction.surplusAmt >= 0 ? 'green' : 'red'">¥{{ auditRes.drgPrediction.surplusAmt }}</div></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';
import { useAuthStore } from '../../stores/auth';

const auth = useAuthStore();
const depts = computed(() => auth.orgData?.depts || []);
const icd10 = ref<any[]>([]);
const auditRes = ref<any>(null);
const overrideReason = ref('术后急诊复查肝功动态变化，确需临床继续执行');

const form = reactive({
  scene: 'inpatient_order',
  triggerStage: 'save_order',
  psnName: '王建国',
  gend: '1',
  age: 58,
  deptCode: 'D01',
  deptName: '肝外一科',
  doctorCode: 'DR02',
  doctorName: '李明浩',
  mainDiagCode: 'C22.000',
  operCodes: ['50.2200'],
  totalFee: 36500,
  items: [
    { itemCode: 'JY001', itemName: '生化全套(肝肾功+电解质)', qty: 1, unitPrice: 240, amount: 240 },
    { itemCode: 'JY002', itemName: '肝功能常规检验', qty: 1, unitPrice: 85, amount: 85 },
    { itemCode: 'XY003', itemName: '复方甘草酸苷注射液', qty: 2, unitPrice: 42, amount: 84 },
  ],
});

function syncDeptName(code: string) {
  form.deptName = depts.value.find((d: any) => d.code === code)?.name || code;
}

function addItemRow() {
  form.items.push({ itemCode: 'NEW01', itemName: '一级护理费', qty: 1, unitPrice: 45, amount: 45 });
}

function loadPreset(type: 'red' | 'yellow' | 'nurse') {
  if (type === 'red') {
    form.scene = 'inpatient_order';
    form.gend = '1';
    form.mainDiagCode = 'K80.000';
    form.items = [
      { itemCode: 'FK001', itemName: '妇科子宫附件彩超检查', qty: 1, unitPrice: 180, amount: 180 },
      { itemCode: 'XY001', itemName: '替雷利珠单抗注射液(PD-1)', qty: 1, unitPrice: 1450, amount: 1450 },
    ];
  } else if (type === 'yellow') {
    form.scene = 'inpatient_order';
    form.gend = '2';
    form.mainDiagCode = 'C22.000';
    form.items = [
      { itemCode: 'JY001', itemName: '生化全套(肝肾功+电解质)', qty: 1, unitPrice: 240, amount: 240 },
      { itemCode: 'JY002', itemName: '肝功能常规检验', qty: 1, unitPrice: 85, amount: 85 },
      { itemCode: 'XY003', itemName: '复方甘草酸苷注射液', qty: 2, unitPrice: 42, amount: 84 },
    ];
  } else {
    form.scene = 'nurse_exec';
    form.gend = '1';
    form.mainDiagCode = 'C22.000';
    form.items = [
      { itemCode: 'HL001', itemName: '特级护理费', qty: 1, unitPrice: 120, amount: 120 },
      { itemCode: 'HL002', itemName: '一级护理费', qty: 1, unitPrice: 45, amount: 45 },
      { itemCode: 'HL003', itemName: '术后引流管护理与大换药', qty: 2, unitPrice: 65, amount: 130 },
    ];
  }
  runCheck();
}

async function runCheck() {
  const resp = await api.post('/api/smart-audit/realtime/check', { ...form, includeDrg: true, persistLog: true });
  auditRes.value = resp.data.data;
  if (!auditRes.value.canProceed) ElMessage.error('触发红灯强制前置拦截！医嘱已被阻断');
  else if (auditRes.value.requiresOverrideReason) ElMessage.warning('触发黄灯违规预警，请修改或填写审核备案理由');
  else ElMessage.success('实时审核通过');
}

async function submitOverride() {
  const ids = (auditRes.value?.yellowAlerts || []).map((a: any) => a.violationId);
  await api.post('/api/smart-audit/realtime/record-override', { violationIds: ids, reason: overrideReason.value });
  ElMessage.success('审核备案成功，已记录临床理由并放行医嘱');
}

async function checkPreDischargeCase() {
  const resp = await api.get('/api/smart-audit/realtime/pre-discharge/CASE20260001');
  auditRes.value = resp.data.data.liveScan;
  ElMessage.info(`病例 CASE20260001 预出院一键核查完成，共检出 ${resp.data.data.violationCount} 条违规线索`);
}

onMounted(async () => {
  if (!auth.orgData) await auth.loadOrgData();
  icd10.value = (await api.get('/api/dict/icd10')).data.data;
  await runCheck();
});
</script>
