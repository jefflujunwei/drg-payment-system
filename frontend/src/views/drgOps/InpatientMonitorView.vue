<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>在院管理与 DRG 分组监测分析</h2>
        <p>覆盖分组预测、模拟分组（含国家版 CC/MCC 标识与主诊推荐手术）、目标分组、多种结算方式对比、费用明细下钻及在院实时监测</p>
      </div>
      <div class="page-header-actions">
        <el-button plain @click="openIndicatorCfg">自定义展示指标</el-button>
        <el-button type="warning" plain @click="exportMonitor">导出监测清单</el-button>
        <el-button type="primary" @click="openEmbedPopup">打开 HIS 嵌入页演示</el-button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">监测总病例</div><div class="kpi-value blue">{{ summary.total ?? 0 }}</div></div>
      <div class="kpi-card"><div class="kpi-label">在院病例</div><div class="kpi-value">{{ summary.inHospital ?? 0 }}</div></div>
      <div class="kpi-card"><div class="kpi-label">提交前病例</div><div class="kpi-value amber">{{ summary.preSubmit ?? 0 }}</div></div>
      <div class="kpi-card"><div class="kpi-label">已提交病例</div><div class="kpi-value green">{{ summary.submitted ?? 0 }}</div></div>
      <div class="kpi-card"><div class="kpi-label">风险预警病例</div><div class="kpi-value red">{{ summary.abnormalCount ?? 0 }}</div></div>
      <div class="kpi-card"><div class="kpi-label">预计超支病例</div><div class="kpi-value red">{{ summary.overBudgetCount ?? 0 }}</div></div>
    </div>

    <div class="panel-card">
      <div class="filter-bar">
        <el-select v-model="query.caseStage" style="width: 130px" @change="loadList">
          <el-option label="全部病例范围" value="all" />
          <el-option label="在院病例" value="in_hospital" />
          <el-option label="提交前病例" value="pre_submit" />
          <el-option label="已提交病例" value="submitted" />
          <el-option label="已出院病例" value="discharged" />
        </el-select>
        <el-select v-model="query.deptCode" clearable placeholder="科室" style="width: 140px" @change="loadList">
          <el-option v-for="d in depts" :key="d.code" :label="d.name" :value="d.code" />
        </el-select>
        <el-input v-model="query.wardName" clearable placeholder="病区名称" style="width: 120px" @keyup.enter="loadList" />
        <el-select v-model="query.medGroupCode" clearable placeholder="医疗组" style="width: 150px" @change="loadList">
          <el-option v-for="g in medGroups" :key="g.code" :label="g.name" :value="g.code" />
        </el-select>
        <el-select v-model="query.doctorCode" clearable filterable placeholder="主诊医生" style="width: 125px" @change="loadList">
          <el-option v-for="doc in doctors" :key="doc.code" :label="doc.name" :value="doc.code" />
        </el-select>
        <el-select v-model="query.insutype" clearable placeholder="医保类型" style="width: 130px" @change="loadList">
          <el-option label="职工医保" value="310" />
          <el-option label="居民医保" value="390" />
          <el-option label="公务员补助" value="320" />
        </el-select>
        <el-select v-model="query.clrWay" clearable placeholder="结算类型" style="width: 135px" @change="loadList">
          <el-option label="DRG病组支付" value="40" />
          <el-option label="按床日结算" value="3" />
          <el-option label="中医优势病种" value="60" />
        </el-select>
        <el-checkbox v-model="query.onlyAbnormal" @change="loadList">仅看异常预警病例</el-checkbox>
        <el-input v-model="query.keyword" placeholder="姓名/病案号/DRG编码" style="width: 185px" clearable @keyup.enter="loadList" />
        <el-button type="primary" @click="loadList">查询</el-button>
      </div>

      <el-table :data="list" border size="small" v-loading="loading">
        <el-table-column prop="medcasno" label="病案号" width="120" />
        <el-table-column prop="psn_name" label="患者姓名" width="90" />
        <el-table-column label="病例范围" width="95">
          <template #default="{ row }">
            <el-tag size="small" :type="row.case_stage === 'in_hospital' ? 'primary' : row.case_stage === 'pre_submit' ? 'warning' : 'success'">
              {{ stageLabel(row.case_stage) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="dscg_dept_name" label="科室" width="120" />
        <el-table-column prop="doctor_name" label="主诊医生" width="85" />
        <el-table-column v-if="hasInd('drg_code')" prop="drg_code" label="预测DRG" width="85" />
        <el-table-column v-if="hasInd('rw')" prop="rw" label="RW" width="68" />
        <el-table-column v-if="hasInd('total_fee')" prop="total_fee" label="总费用(元)" width="100" />
        <el-table-column v-if="hasInd('std_fee')" prop="std_fee" label="标杆费用" width="95" />
        <el-table-column v-if="hasInd('surplus_amt')" label="预计盈亏" width="98">
          <template #default="{ row }">
            <span :style="{ color: Number(row.surplus_amt) >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.surplus_amt }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="hasInd('act_ipt_days')" prop="act_ipt_days" label="住院日" width="68" />
        <el-table-column v-if="hasInd('warning_level')" label="预警详情" min-width="180">
          <template #default="{ row }">
            <el-tag v-for="w in row.warnings" :key="w" size="small" type="danger" style="margin: 2px">{{ w }}</el-tag>
            <el-tag v-if="row.warnings.length === 0" size="small" type="success">运行正常</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="230" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openWorkbench(row, 'simulate')">模拟分组</el-button>
            <el-button link type="primary" size="small" @click="openWorkbench(row, 'target')">目标分组</el-button>
            <el-button link type="success" size="small" @click="openWorkbench(row, 'compare')">结算对比</el-button>
            <el-button link type="warning" size="small" @click="openWorkbench(row, 'fees')">费用明细</el-button>
          </template>
        </el-table-column>
      </el-table>

      <div style="margin-top: 12px; display: flex; justify-content: flex-end">
        <el-pagination
          v-model:current-page="query.page"
          v-model:page-size="query.pageSize"
          :total="total"
          :page-sizes="[10, 20, 50]"
          layout="total, sizes, prev, pager, next"
          @change="loadList"
        />
      </div>
    </div>

    <!-- Custom Indicator Config Dialog (Item 6) -->
    <el-dialog v-model="indDialogVisible" title="配置在院监测展示指标" width="480px">
      <el-checkbox-group v-model="selectedIndicators" style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px">
        <el-checkbox v-for="item in availableIndicators" :key="item.key" :value="item.key">{{ item.label }}</el-checkbox>
      </el-checkbox-group>
      <template #footer>
        <el-button @click="indDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveIndicatorCfg">保存配置</el-button>
      </template>
    </el-dialog>

    <!-- Comprehensive Inpatient Workbench Drawer (Items 1, 2, 3, 4, 5) -->
    <el-drawer v-model="wbVisible" :title="`在院病例综合测算工作台 — ${activeCase?.psn_name || ''} (${activeCase?.medcasno || ''})`" size="72%">
      <el-tabs v-model="wbTab">
        <!-- Tab 1: 模拟分组 (Item 2: 调整主次诊断手术顺序 + 国家版 CC/MCC 标识 + 主诊推荐手术) -->
        <el-tab-pane label="模拟分组（含国家版CC/MCC）" name="simulate">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px">
            <div class="panel-card" style="margin-bottom: 0">
              <div style="font-weight: 600; margin-bottom: 10px">诊断调整（检索展示国家版 CC/MCC 标识）</div>
              <el-form label-width="80px" size="small">
                <el-form-item label="主要诊断">
                  <el-select v-model="simForm.mainDiagCode" filterable style="width: 100%" @change="loadRecommendedOps">
                    <el-option v-for="d in icd10List" :key="d.code" :label="`${d.code} ${d.name}`" :value="d.code">
                      <div style="display: flex; justify-content: space-between; align-items: center">
                        <span>{{ d.code }} {{ d.name }}</span>
                        <span class="cc-badge" :class="d.cc_level">{{ d.cc_level }}</span>
                      </div>
                    </el-option>
                  </el-select>
                </el-form-item>
                <el-form-item label="其他诊断">
                  <el-select v-model="simForm.otherDiagCodes" multiple filterable style="width: 100%">
                    <el-option v-for="d in icd10List" :key="d.code" :label="`${d.code} ${d.name} (${d.cc_level})`" :value="d.code">
                      <div style="display: flex; justify-content: space-between; align-items: center">
                        <span>{{ d.code }} {{ d.name }}</span>
                        <span class="cc-badge" :class="d.cc_level">{{ d.cc_level }}</span>
                      </div>
                    </el-option>
                  </el-select>
                </el-form-item>
                <el-form-item label="主次调序">
                  <div style="display: flex; flex-wrap: wrap; gap: 6px">
                    <el-button
                      v-for="oc in simForm.otherDiagCodes"
                      :key="oc"
                      size="small"
                      plain
                      type="warning"
                      @click="promoteToMainDiag(oc)"
                    >
                      将 {{ oc }} 设为主诊
                    </el-button>
                    <span v-if="simForm.otherDiagCodes.length === 0" style="color: #909399; font-size: 12px">添加其他诊断后可一键互换主次诊断顺序</span>
                  </div>
                </el-form-item>
                <el-form-item label="已填CC/MCC">
                  <div style="display: flex; flex-wrap: wrap; gap: 6px">
                    <span v-for="d in simAfter?.diagDetails || []" :key="d.code" class="cc-badge" :class="d.ccLevel">
                      {{ d.isMain ? '[主]' : '' }}{{ d.code }} {{ d.name }} ({{ d.ccLevel }})
                    </span>
                  </div>
                </el-form-item>
              </el-form>
            </div>

            <div class="panel-card" style="margin-bottom: 0">
              <div style="font-weight: 600; margin-bottom: 10px">手术操作（按主诊智能推荐手术）</div>
              <el-form label-width="80px" size="small">
                <el-form-item label="手术列表">
                  <el-select v-model="simForm.operCodes" multiple filterable style="width: 100%">
                    <el-option v-for="o in icd9List" :key="o.code" :label="`${o.code} ${o.name}`" :value="o.code">
                      <div style="display: flex; justify-content: space-between">
                        <span>{{ o.code }} {{ o.name }}</span>
                        <el-tag v-if="o.recommended" size="small" type="success">主诊推荐</el-tag>
                      </div>
                    </el-option>
                  </el-select>
                </el-form-item>
                <el-form-item label="手术排序">
                  <div style="display: flex; flex-wrap: wrap; gap: 6px">
                    <el-tag v-for="(op, idx) in simForm.operCodes" :key="op" size="small" :type="idx === 0 ? 'primary' : 'info'">
                      {{ idx === 0 ? '[主手]' : `[${idx + 1}]` }} {{ op }}
                      <el-button v-if="idx > 0" link type="primary" size="small" style="margin-left: 4px" @click="promoteMainOper(idx)">设为主手</el-button>
                    </el-tag>
                  </div>
                </el-form-item>
                <el-form-item label="推荐手术">
                  <div style="display: flex; flex-wrap: wrap; gap: 6px">
                    <el-button
                      v-for="rec in simAfter?.recommendedSurgeries || []"
                      :key="rec.code"
                      size="small"
                      plain
                      type="primary"
                      @click="addOper(rec.code)"
                    >
                      + {{ rec.code }} {{ rec.name }}
                    </el-button>
                  </div>
                </el-form-item>
                <el-button type="primary" @click="runSimulate">执行大数据模拟分组</el-button>
              </el-form>
            </div>
          </div>

          <!-- Before vs After Comparison Table -->
          <el-table v-if="simAfter" :data="simCompareRows" border size="small" style="margin-bottom: 12px">
            <el-table-column prop="metric" label="对比维度" width="150" />
            <el-table-column prop="before" label="模拟前（原入组）" />
            <el-table-column prop="after" label="模拟后（新入组）" />
            <el-table-column prop="delta" label="变化量" width="160">
              <template #default="{ row }">
                <b :style="{ color: String(row.delta).startsWith('+') ? '#16a34a' : String(row.delta).startsWith('-') ? '#f5222d' : '#1890ff' }">{{ row.delta }}</b>
              </template>
            </el-table-column>
          </el-table>

          <!-- 相近入组模拟参考 (Item 2) -->
          <div v-if="simAfter?.similarGroups?.length" style="margin-top: 8px">
            <div style="font-weight: 600; font-size: 13px; margin-bottom: 6px">模拟相近入组参考</div>
            <el-table :data="simAfter.similarGroups" border size="small">
              <el-table-column prop="drgCode" label="相近DRG编码" width="110" />
              <el-table-column prop="drgName" label="相近病组名称" />
              <el-table-column prop="probability" label="匹配概率(%)" width="105" />
              <el-table-column prop="estFee" label="预估标准费用" width="115" />
              <el-table-column prop="feeRatio" label="偏差倍数" width="90" />
            </el-table>
          </div>
        </el-tab-pane>

        <!-- Tab 2: 目标分组 (Item 3) -->
        <el-tab-pane label="目标分组预测" name="target">
          <div class="filter-bar">
            <el-select v-model="targetDrgCode" filterable placeholder="从本地分组目录选择目标 DRG 病组" style="width: 380px">
              <el-option v-for="g in drgCatalog" :key="g.drg_code" :label="`${g.drg_code} - ${g.drg_name} (RW:${g.rw}, 标准¥${g.std_fee})`" :value="g.drg_code" />
            </el-select>
            <el-button type="primary" @click="runTargetGroup">模拟目标分组</el-button>
          </div>
          <div v-if="targetRes" class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">目标病组</div><div class="kpi-value blue">{{ targetRes.targetDrg.drgCode }}</div><div class="kpi-sub">{{ targetRes.targetDrg.drgName }}</div></div>
            <div class="kpi-card"><div class="kpi-label">目标权重 RW</div><div class="kpi-value">{{ targetRes.targetDrg.rw }}</div><div class="kpi-sub">标杆住院日 {{ targetRes.targetDrg.stdDays }} 天</div></div>
            <div class="kpi-card"><div class="kpi-label">目标支付标准</div><div class="kpi-value blue">¥{{ targetRes.targetDrg.stdFee }}</div><div class="kpi-sub">偏差倍数 {{ targetRes.targetDrg.feeRatio }}</div></div>
            <div class="kpi-card"><div class="kpi-label">目标预计结余</div><div class="kpi-value" :class="targetRes.targetDrg.estSurplus >= 0 ? 'green' : 'red'">¥{{ targetRes.targetDrg.estSurplus }}</div><div class="kpi-sub">较原分组变化 ¥{{ targetRes.targetDrg.surplusDelta }}</div></div>
          </div>
        </el-tab-pane>

        <!-- Tab 3: 多种结算方式对比查看 (Item 4 标黄) -->
        <el-tab-pane label="多种结算方式对比" name="compare">
          <div v-if="cmpRes">
            <div class="qc-callout success">
              <b>最优结算方式优先推荐：{{ cmpRes.bestMethod.methodName }}</b> — 预计医保结算金额 <b>¥{{ cmpRes.bestMethod.payAmount }}</b>（预计结余 ¥{{ cmpRes.bestMethod.estSurplus }}）
            </div>
            <EChartBox title="DRG病组 / 按床日 / 中医优势病种结算金额对比" :option="cmpChartOpt" height="240px" />
            <el-table :data="cmpRes.methods" border size="small" style="margin-top: 12px" default-expand-all>
              <el-table-column type="expand">
                <template #default="{ row }">
                  <div style="padding: 8px 18px; background: #f8fafc; font-size: 12.5px">
                    <b>{{ row.methodName }} · 费用构成明细与占比：</b>
                    基础支付 ¥{{ row.breakdown?.basePayment }} |
                    政策追加 ¥{{ row.breakdown?.policyAddition }} |
                    药品额度 ¥{{ row.breakdown?.drugAllowance }} ({{ row.payAmount ? Math.round((row.breakdown?.drugAllowance / row.payAmount) * 100) : 0 }}%) |
                    耗材额度 ¥{{ row.breakdown?.consumableAllowance }} ({{ row.payAmount ? Math.round((row.breakdown?.consumableAllowance / row.payAmount) * 100) : 0 }}%) |
                    医疗服务额度 ¥{{ row.breakdown?.serviceAllowance }} ({{ row.payAmount ? Math.round((row.breakdown?.serviceAllowance / row.payAmount) * 100) : 0 }}%)
                  </div>
                </template>
              </el-table-column>
              <el-table-column label="结算方式" width="180">
                <template #default="{ row }">
                  <b>{{ row.methodName }}</b>
                  <el-tag v-if="row.isBest" size="small" type="success" style="margin-left: 6px">金额最高·优先推荐</el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="payAmount" label="测算结算金额(元)" width="140" />
              <el-table-column prop="totalFee" label="患者总费用(元)" width="130" />
              <el-table-column prop="estSurplus" label="预计盈亏(元)" width="120">
                <template #default="{ row }">
                  <span :style="{ color: row.estSurplus >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.estSurplus }}</span>
                </template>
              </el-table-column>
              <el-table-column prop="basis" label="测算依据与政策规则" />
            </el-table>
          </div>
        </el-tab-pane>

        <!-- Tab 4: 费用明细与院内标杆下钻 (Item 5) -->
        <el-tab-pane label="费用结构与明细下钻" name="fees">
          <div class="filter-bar">
            <span>点击费用类别下钻明细：</span>
            <el-button size="small" :type="!feeCategory ? 'primary' : 'default'" @click="loadFees('')">全部明细</el-button>
            <el-button v-for="s in feeStructure" :key="s.category" size="small" :type="feeCategory === s.category ? 'primary' : 'default'" @click="loadFees(s.category)">
              {{ s.label }} (¥{{ s.actual }})
            </el-button>
          </div>
          <el-table :data="feeStructure" border size="small" style="margin-bottom: 12px">
            <el-table-column prop="label" label="费用结构分类" />
            <el-table-column prop="actual" label="病例实际费用(元)" />
            <el-table-column prop="benchmark" label="同病组院内标杆值(元)" />
            <el-table-column prop="ratio" label="费用占比(%)" />
            <el-table-column label="对标状态" width="100">
              <template #default="{ row }">
                <el-tag size="small" :type="row.overBenchmark ? 'danger' : 'success'">{{ row.overBenchmark ? '高于标杆' : '优于标杆' }}</el-tag>
              </template>
            </el-table-column>
          </el-table>
          <el-table :data="feeItems" border size="small" max-height="300">
            <el-table-column prop="hilist_code" label="医保目录编码" width="110" />
            <el-table-column prop="hilist_name" label="费用项目名称" min-width="180" />
            <el-table-column prop="fee_category" label="分类" width="90" />
            <el-table-column prop="cnt" label="数量" width="70" />
            <el-table-column prop="pric" label="单价(元)" width="90" />
            <el-table-column prop="det_item_fee_sumamt" label="总金额(元)" width="100" />
            <el-table-column prop="bilg_dept_name" label="开单科室" width="120" />
            <el-table-column prop="bilg_dr_name" label="开单医生" width="90" />
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api, downloadFile } from '../../api/client';
import { useAuthStore } from '../../stores/auth';
import EChartBox from '../../components/EChartBox.vue';

const auth = useAuthStore();
const depts = computed(() => auth.orgData?.depts || []);
const medGroups = computed(() => auth.orgData?.medGroups || []);
const doctors = computed(() => auth.orgData?.doctors || []);
const loading = ref(false);
const list = ref<any[]>([]);
const total = ref(0);
const summary = ref<any>({});
const selectedIndicators = ref<string[]>(['drg_code', 'rw', 'std_fee', 'total_fee', 'surplus_amt', 'act_ipt_days', 'warning_level']);
const availableIndicators = ref<any[]>([]);
const indDialogVisible = ref(false);

const query = reactive({
  caseStage: 'all',
  deptCode: '',
  wardName: '',
  medGroupCode: '',
  doctorCode: '',
  insutype: '',
  clrWay: '',
  onlyAbnormal: false,
  keyword: '',
  page: 1,
  pageSize: 15,
});

const wbVisible = ref(false);
const wbTab = ref('simulate');
const activeCase = ref<any>(null);
const icd10List = ref<any[]>([]);
const icd9List = ref<any[]>([]);
const drgCatalog = ref<any[]>([]);
const simForm = reactive({ mainDiagCode: '', otherDiagCodes: [] as string[], operCodes: [] as string[] });
const simBefore = ref<any>(null);
const simAfter = ref<any>(null);
const targetDrgCode = ref('HB11');
const targetRes = ref<any>(null);
const cmpRes = ref<any>(null);
const feeStructure = ref<any[]>([]);
const feeItems = ref<any[]>([]);
const feeCategory = ref('');

function hasInd(k: string) {
  return selectedIndicators.value.length === 0 || selectedIndicators.value.includes(k);
}
function stageLabel(s: string) {
  return s === 'in_hospital' ? '在院病例' : s === 'pre_submit' ? '提交前' : s === 'submitted' ? '已提交' : '已出院';
}

async function loadList() {
  loading.value = true;
  try {
    const resp = await api.get('/api/drg/inpatient/monitor', { params: query });
    list.value = resp.data.data.list;
    total.value = resp.data.data.total;
    summary.value = resp.data.data.summary;
    if (resp.data.data.indicators?.length) selectedIndicators.value = resp.data.data.indicators;
  } finally {
    loading.value = false;
  }
}

async function openIndicatorCfg() {
  const resp = await api.get('/api/drg/inpatient/monitor/indicators');
  availableIndicators.value = resp.data.data.available;
  selectedIndicators.value = resp.data.data.selected;
  indDialogVisible.value = true;
}

async function saveIndicatorCfg() {
  await api.put('/api/drg/inpatient/monitor/indicators', { indicators: selectedIndicators.value });
  ElMessage.success('监测展示指标配置已保存');
  indDialogVisible.value = false;
}

function exportMonitor() {
  const qs = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (v !== '' && v !== false && v !== 'all' && k !== 'page' && k !== 'pageSize') qs.set(k, String(v));
  });
  downloadFile(`/api/drg/inpatient/monitor/export?${qs.toString()}`, '在院DRG监测分析.xlsx');
}

function promoteToMainDiag(code: string) {
  const prevMain = simForm.mainDiagCode;
  simForm.mainDiagCode = code;
  simForm.otherDiagCodes = [prevMain, ...simForm.otherDiagCodes.filter((c) => c !== code)].filter(Boolean);
  loadRecommendedOps();
  runSimulate();
}

function promoteMainOper(idx: number) {
  const arr = [...simForm.operCodes];
  const [picked] = arr.splice(idx, 1);
  simForm.operCodes = [picked, ...arr];
  runSimulate();
}

function openEmbedPopup() {
  const id = list.value[0]?.id || 'CASE20260001';
  window.open(`/embed/drg-prior?caseId=${id}&apinode=3`, '_blank');
}

async function loadRecommendedOps() {
  const resp = await api.get('/api/dict/icd9', { params: { mainDiagCode: simForm.mainDiagCode } });
  icd9List.value = resp.data.data;
}

function addOper(code: string) {
  if (!simForm.operCodes.includes(code)) simForm.operCodes.push(code);
}

async function openWorkbench(row: any, tab: string) {
  activeCase.value = row;
  wbTab.value = tab;
  wbVisible.value = true;
  const predResp = await api.get(`/api/drg/inpatient/predict/${row.id}`);
  const d = predResp.data.data;
  simForm.mainDiagCode = row.main_diag_code;
  simForm.otherDiagCodes = (d.diags || []).filter((x: any) => !x.is_main).map((x: any) => x.diag_code);
  simForm.operCodes = (d.opers || []).map((x: any) => x.oper_code);
  simBefore.value = d.prediction;
  simAfter.value = d.prediction;
  await loadRecommendedOps();
  await Promise.all([runCompare(), loadFees(''), runTargetGroup()]);
}

async function runSimulate() {
  const resp = await api.post('/api/drg/inpatient/simulate', {
    caseId: activeCase.value?.id,
    mainDiagCode: simForm.mainDiagCode,
    otherDiagCodes: simForm.otherDiagCodes,
    operCodes: simForm.operCodes,
  });
  simBefore.value = resp.data.data.before;
  simAfter.value = resp.data.data.after;
  ElMessage.success(`模拟入组完成：${simAfter.value.drgCode || '未入组'}（RW=${simAfter.value.rw}）`);
}

async function runTargetGroup() {
  if (!targetDrgCode.value) return;
  const resp = await api.post('/api/drg/inpatient/target-group', { caseId: activeCase.value?.id, targetDrgCode: targetDrgCode.value });
  targetRes.value = resp.data.data;
}

async function runCompare() {
  const resp = await api.post('/api/drg/inpatient/compare-settlement', { caseId: activeCase.value?.id });
  cmpRes.value = resp.data.data;
}

async function loadFees(cat: string) {
  feeCategory.value = cat;
  const resp = await api.get(`/api/drg/inpatient/fees/${activeCase.value.id}`, { params: cat ? { category: cat } : {} });
  feeStructure.value = resp.data.data.structure;
  feeItems.value = resp.data.data.items;
}

const simCompareRows = computed(() => {
  if (!simAfter.value) return [];
  const b = simBefore.value || simAfter.value;
  const a = simAfter.value;
  const fmtDelta = (n: number) => (n > 0 ? `+${n.toFixed(2)}` : n.toFixed(2));
  return [
    { metric: 'DRG 分组编码', before: `${b.drgCode || '未入组'} ${b.drgName}`, after: `${a.drgCode || '未入组'} ${a.drgName}`, delta: b.drgCode === a.drgCode ? '未变化' : '分组已变更' },
    { metric: '病组权重 (RW)', before: b.rw, after: a.rw, delta: fmtDelta(a.rw - b.rw) },
    { metric: 'DRG 支付标准 (元)', before: `¥${b.drgPayAmt}`, after: `¥${a.drgPayAmt}`, delta: fmtDelta(a.drgPayAmt - b.drgPayAmt) },
    { metric: '预计盈亏结余 (元)', before: `¥${b.surplusAmt}`, after: `¥${a.surplusAmt}`, delta: fmtDelta(a.surplusAmt - b.surplusAmt) },
    { metric: '国家版 CC/MCC 级别', before: b.ccLevel, after: a.ccLevel, delta: b.ccLevel === a.ccLevel ? '一致' : `${b.ccLevel} → ${a.ccLevel}` },
  ];
});

const cmpChartOpt = computed(() => {
  const m = cmpRes.value?.methods || [];
  return {
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: m.map((x: any) => x.methodName) },
    yAxis: { type: 'value', name: '结算金额(元)' },
    series: [
      {
        type: 'bar',
        barWidth: 46,
        data: m.map((x: any) => ({ value: x.payAmount, itemStyle: { color: x.isBest ? '#16a34a' : '#2684ff' } })),
        label: { show: true, position: 'top', formatter: '¥{c}' },
      },
    ],
  };
});

onMounted(async () => {
  if (!auth.orgData) await auth.loadOrgData();
  const [d10, d9, cat] = await Promise.all([api.get('/api/dict/icd10'), api.get('/api/dict/icd9'), api.get('/api/dict/drg-catalog')]);
  icd10List.value = d10.data.data;
  icd9List.value = d9.data.data;
  drgCatalog.value = cat.data.data;
  await loadList();
});
</script>
