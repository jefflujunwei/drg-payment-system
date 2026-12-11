<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>医保结算清单生成与多节点审核</h2>
        <p>支持自动生成清单（含血液透析患者）、自定义分类与分页、待审/通过/退回/超时四大审核箱、固化流转、批量撤销、自动审核与更多组合优选</p>
      </div>
      <div class="page-header-actions">
        <el-button type="primary" size="small" @click="autoGenerate">自动生成清单（含血透）</el-button>
        <el-button type="success" size="small" @click="runAutoApprove">按校验条件自动审核</el-button>
        <el-button v-if="q.tab === 'approved'" type="danger" plain size="small" :disabled="selectedIds.length === 0" @click="batchRevoke">批量撤销 ({{ selectedIds.length }})</el-button>
        <el-button type="warning" plain size="small" @click="downloadFile(`/api/setl-qc/lists/export?tab=${q.tab}`, `结算清单-${q.tab}.xlsx`)">导出清单</el-button>
      </div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="q.tab" @tab-change="loadLists">
        <el-tab-pane :label="`待审核清单 (${counts.pending})`" name="pending" />
        <el-tab-pane :label="`审核通过清单 (${counts.approved})`" name="approved" />
        <el-tab-pane :label="`审核退回清单 (${counts.rejected})`" name="rejected" />
        <el-tab-pane :label="`超时未审核清单 (${counts.overdue})`" name="overdue" />
      </el-tabs>

      <!-- Custom Classification Filters (Item 36) -->
      <div class="filter-bar">
        <el-select v-model="q.isRead" size="small" style="width: 115px" @change="loadLists">
          <el-option label="全部已读状态" value="all" />
          <el-option label="未读清单" value="0" />
          <el-option label="已读清单" value="1" />
        </el-select>
        <el-checkbox v-model="q.readm31" @change="loadLists">31天再入院</el-checkbox>
        <el-checkbox v-model="q.isDoubtful" @change="loadLists">疑问病例</el-checkbox>
        <el-checkbox v-model="q.emrInconsistent" @change="loadLists">与病案不一致</el-checkbox>
        <el-checkbox v-model="q.isHemodialysis" @change="loadLists">血液透析清单</el-checkbox>
        <el-input v-model="q.keyword" size="small" placeholder="姓名/病案号/结算ID/DRG" style="width: 190px" clearable @keyup.enter="loadLists" />
        <el-button type="primary" size="small" @click="loadLists">筛选</el-button>
      </div>

      <el-table :data="list" border size="small" @selection-change="(rows: any[]) => (selectedIds = rows.map((r) => r.id))">
        <el-table-column type="selection" width="42" />
        <el-table-column prop="setl_id" label="结算ID" width="130" />
        <el-table-column prop="medcasno" label="病案号" width="115" />
        <el-table-column prop="psn_name" label="患者姓名" width="85" />
        <el-table-column prop="dept_name" label="科室" width="120" />
        <el-table-column prop="drg_code" label="DRG组" width="80" />
        <el-table-column prop="total_fee" label="总费用" width="92" />
        <el-table-column label="预计结余" width="92">
          <template #default="{ row }">
            <span :style="{ color: Number(row.est_surplus) >= 0 ? '#16a34a' : '#f5222d', fontWeight: 600 }">{{ row.est_surplus }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="current_node_name" label="当前节点" width="115" />
        <el-table-column label="分类标识" min-width="190">
          <template #default="{ row }">
            <el-tag v-if="Number(row.is_read) === 0" size="small" type="info" style="margin: 2px">未读</el-tag>
            <el-tag v-if="Number(row.readm_31days_flag) === 1" size="small" type="warning" style="margin: 2px">31天再入院</el-tag>
            <el-tag v-if="Number(row.emr_inconsistent) === 1" size="small" type="danger" style="margin: 2px">与病案不一致</el-tag>
            <el-tag v-if="Number(row.missing_surgery_flag) === 1" size="small" type="danger" style="margin: 2px">疑似漏手术</el-tag>
            <el-tag v-if="Number(row.is_hemodialysis) === 1" size="small" type="primary" style="margin: 2px">血透</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="230" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openDetail(row.id)">详情/模拟/组合</el-button>
            <el-button v-if="q.tab === 'pending' || q.tab === 'overdue'" link type="success" size="small" @click="approveOne(row.id)">审核通过</el-button>
            <el-button v-if="q.tab === 'pending' || q.tab === 'overdue'" link type="danger" size="small" @click="openRejectDialog(row)">退回</el-button>
            <el-button v-if="q.tab === 'rejected'" link type="success" size="small" @click="resubmitOne(row.id)">重新发起审核</el-button>
          </template>
        </el-table-column>
      </el-table>

      <div style="margin-top: 12px; display: flex; justify-content: flex-end">
        <el-pagination
          v-model:current-page="q.page"
          v-model:page-size="q.pageSize"
          :total="total"
          :page-sizes="[5, 10, 15, 30, 50]"
          layout="total, sizes, prev, pager, next"
          @change="loadLists"
        />
      </div>
    </div>

    <!-- Settlement List Detail + Simulate + More Combos Drawer (Items 34, 35, 41, 42) -->
    <el-drawer v-model="drawerVisible" :title="`医保结算清单详情 — ${detail?.setlList?.medcasno || ''} (${detail?.setlList?.psn_name || ''})`" size="72%">
      <el-tabs v-if="detail" v-model="drawerTab">
        <el-tab-pane label="清单详情与质控" name="info">
          <div v-if="detail.prevReadmCase" class="qc-callout">
            <b>31天再入院关联上次病例：</b>病案号 {{ detail.prevReadmCase.medcasno }}（入院 {{ detail.prevReadmCase.adm_time }}，主诊 {{ detail.prevReadmCase.main_diag_name }}，分组 {{ detail.prevReadmCase.drg_code }}）
          </div>
          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">入组 DRG</div><div class="kpi-value blue">{{ detail.setlList.drg_code || '未入组' }}</div><div class="kpi-sub">RW={{ detail.setlList.rw }}</div></div>
            <div class="kpi-card"><div class="kpi-label">住院总费用</div><div class="kpi-value">¥{{ detail.setlList.total_fee }}</div></div>
            <div class="kpi-card"><div class="kpi-label">预计结余</div><div class="kpi-value" :class="Number(detail.setlList.est_surplus) >= 0 ? 'green' : 'red'">¥{{ detail.setlList.est_surplus }}</div></div>
            <div class="kpi-card"><div class="kpi-label">固化快照版本</div><div class="kpi-value">v{{ detail.setlList.solidified_version }}</div></div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px">
            <EChartBox title="清单费用分布占比" :option="feePieOpt" height="230px" />
            <div class="panel-card" style="margin-bottom: 0">
              <div style="font-weight: 600; margin-bottom: 8px">大数据质控规则校验结果</div>
              <div v-if="detail.qc.issues.length === 0" class="qc-callout success">清单完整性、逻辑性与规范性规则全部通过 ✓</div>
              <div v-for="i in detail.qc.issues" :key="i.ruleCode" class="qc-callout" :class="i.severity === 'major' ? 'danger' : ''">
                <b>[{{ i.ruleCode }}] {{ i.ruleName }}</b>：{{ i.message }}
              </div>
            </div>
          </div>
        </el-tab-pane>

        <el-tab-pane label="模拟分组与多结算切换" name="sim">
          <div class="filter-bar">
            <el-select v-model="simMainDiag" filterable size="small" style="width: 240px">
              <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
            </el-select>
            <el-select v-model="simOpers" multiple filterable size="small" style="width: 260px" placeholder="调整手术操作">
              <el-option v-for="o in icd9" :key="o.code" :label="`${o.code} ${o.name}`" :value="o.code" />
            </el-select>
            <el-button type="primary" size="small" @click="runSetlSim">模拟分组/多结算测算</el-button>
            <el-button type="success" size="small" @click="saveSetlEdit">保存编辑到清单</el-button>
          </div>
          <el-table v-if="simOut" :data="simOut.settlementComparison.methods" border size="small">
            <el-table-column prop="methodName" label="地区政策结算方式" width="180" />
            <el-table-column prop="payAmount" label="测算结算金额(元)" width="140" />
            <el-table-column prop="estSurplus" label="预计盈亏(元)" width="130" />
            <el-table-column prop="basis" label="测算依据" />
          </el-table>
        </el-tab-pane>

        <el-tab-pane label="更多组合与疑似手术缺漏" name="combos">
          <div v-if="combos?.missingSurgeryAlert" class="qc-callout danger">
            <b>疑似手术缺漏提醒：</b>{{ combos.missingSurgeryHint }}
            <el-button size="small" type="danger" plain style="margin-left: 10px" @click="markMissingSurgery">标记疑似手术缺漏</el-button>
          </div>
          <el-table :data="combos?.combos || []" border size="small" style="margin-bottom: 14px">
            <el-table-column prop="strategy" label="优选策略" width="170" />
            <el-table-column prop="drgCode" label="DRG编码" width="90" />
            <el-table-column prop="drgName" label="病组名称" min-width="180" />
            <el-table-column prop="rw" label="RW" width="70" />
            <el-table-column prop="estSurplus" label="预计结余" width="100" />
            <el-table-column prop="surplusDelta" label="结余提升" width="95" />
            <el-table-column prop="complianceNote" label="合规提示" min-width="180" />
          </el-table>

          <div class="panel-card" style="background: #f8fafc; margin-bottom: 0">
            <div style="font-weight: 600; font-size: 13px; margin-bottom: 8px">自定义组合配置测算（自由搭配主诊/次诊/手术）</div>
            <div class="filter-bar">
              <el-select v-model="customComboForm.mainDiagCode" filterable size="small" placeholder="主诊断" style="width: 210px">
                <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
              </el-select>
              <el-select v-model="customComboForm.otherDiagCodes" multiple filterable clearable size="small" placeholder="次要诊断(CC/MCC)" style="width: 220px">
                <el-option v-for="d in icd10" :key="d.code" :label="`${d.code} ${d.name} [${d.cc_level}]`" :value="d.code" />
              </el-select>
              <el-select v-model="customComboForm.operCodes" multiple filterable clearable size="small" placeholder="手术操作" style="width: 200px">
                <el-option v-for="o in icd9" :key="o.code" :label="`${o.code} ${o.name}`" :value="o.code" />
              </el-select>
              <el-button type="primary" size="small" @click="runCustomCombo">测算自定义组合</el-button>
            </div>
            <div v-if="customComboRes" class="qc-callout success" style="margin-bottom: 0">
              测算结果：<b>{{ customComboRes.customCombo.drgCode || '未入组' }}</b> {{ customComboRes.customCombo.drgName }} |
              RW=<b>{{ customComboRes.customCombo.rw }}</b> | 预计结余 <b>¥{{ customComboRes.customCombo.surplusAmt }}</b>
              （较当前变化 <b>{{ customComboRes.surplusDelta >= 0 ? `+¥${customComboRes.surplusDelta}` : `-¥${Math.abs(customComboRes.surplusDelta)}` }}</b>）
            </div>
          </div>
        </el-tab-pane>
      </el-tabs>
    </el-drawer>

    <el-dialog v-model="rejectDialog" title="退回结算清单至指定审核节点" width="460px">
      <el-form label-width="95px" size="small">
        <el-form-item label="退回目标节点">
          <el-radio-group v-model="rejectForm.targetNodeSeq">
            <el-radio :value="1">节点 1：病案编码初审</el-radio>
            <el-radio :value="2">节点 2：医保办复核</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="退回原因说明">
          <el-input v-model="rejectForm.reason" type="textarea" :rows="3" placeholder="请输入退回修改说明" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="rejectDialog = false">取消</el-button>
        <el-button type="danger" @click="confirmReject">确认退回</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api, downloadFile } from '../../api/client';
import EChartBox from '../../components/EChartBox.vue';

const q = reactive({
  tab: 'pending',
  isRead: 'all',
  readm31: false,
  isDoubtful: false,
  emrInconsistent: false,
  isHemodialysis: false,
  keyword: '',
  page: 1,
  pageSize: 15,
});

const counts = ref<Record<string, number>>({ pending: 0, approved: 0, rejected: 0, overdue: 0 });
const list = ref<any[]>([]);
const total = ref(0);
const selectedIds = ref<string[]>([]);

const drawerVisible = ref(false);
const drawerTab = ref('info');
const detail = ref<any>(null);
const combos = ref<any>(null);
const icd10 = ref<any[]>([]);
const icd9 = ref<any[]>([]);
const simMainDiag = ref('');
const simOpers = ref<string[]>([]);
const simOut = ref<any>(null);
const customComboForm = reactive({ mainDiagCode: '', otherDiagCodes: [] as string[], operCodes: [] as string[] });
const customComboRes = ref<any>(null);
const rejectDialog = ref(false);
const rejectForm = reactive({ id: '', targetNodeSeq: 1, reason: '诊断手术编码需核对修改' });

async function loadLists() {
  const resp = await api.get('/api/setl-qc/lists', { params: q });
  counts.value = resp.data.data.counts;
  list.value = resp.data.data.list;
  total.value = resp.data.data.total;
}

async function autoGenerate() {
  const resp = await api.post('/api/setl-qc/generate', { includeHemodialysis: true });
  ElMessage.success(resp.data.msg);
  await loadLists();
}

async function runAutoApprove() {
  const resp = await api.post('/api/setl-qc/lists/auto-approve', {});
  ElMessage.success(resp.data.msg);
  await loadLists();
}

async function approveOne(id: string) {
  const resp = await api.post(`/api/setl-qc/lists/${id}/approve`, { remark: '审核通过固化流转' });
  ElMessage.success(resp.data.msg);
  await loadLists();
}

function openRejectDialog(row: any) {
  rejectForm.id = row.id;
  rejectForm.targetNodeSeq = 1;
  rejectForm.reason = '诊断手术编码需核对修改';
  rejectDialog.value = true;
}

async function confirmReject() {
  const resp = await api.post(`/api/setl-qc/lists/${rejectForm.id}/reject`, {
    targetNodeSeq: rejectForm.targetNodeSeq,
    reason: rejectForm.reason,
  });
  ElMessage.success(resp.data.msg);
  rejectDialog.value = false;
  await loadLists();
}

async function resubmitOne(id: string) {
  const resp = await api.post(`/api/setl-qc/lists/${id}/resubmit`, {});
  ElMessage.success(resp.data.msg);
  await loadLists();
}

async function batchRevoke() {
  const resp = await api.post('/api/setl-qc/lists/batch-revoke', { ids: selectedIds.value, reason: '批量勾选撤销重审' });
  ElMessage.success(resp.data.msg);
  await loadLists();
}

async function openDetail(id: string) {
  const [dRes, cRes] = await Promise.all([api.get(`/api/setl-qc/lists/${id}`), api.get(`/api/setl-qc/lists/${id}/more-combos`)]);
  detail.value = dRes.data.data;
  combos.value = cRes.data.data;
  simMainDiag.value = detail.value.diags?.[0]?.diag_code || detail.value.caseInfo?.main_diag_code;
  simOpers.value = (detail.value.opers || []).map((o: any) => o.oper_code);
  simOut.value = null;
  customComboForm.mainDiagCode = simMainDiag.value;
  customComboForm.otherDiagCodes = (detail.value.diags || []).slice(1).map((d: any) => d.diag_code);
  customComboForm.operCodes = [...simOpers.value];
  customComboRes.value = null;
  drawerTab.value = 'info';
  drawerVisible.value = true;
}

async function runCustomCombo() {
  if (!detail.value?.setlList?.id || !customComboForm.mainDiagCode) return;
  const resp = await api.post(`/api/setl-qc/lists/${detail.value.setlList.id}/custom-combo`, customComboForm);
  customComboRes.value = resp.data.data;
}

async function runSetlSim() {
  const resp = await api.post(`/api/setl-qc/lists/${detail.value.setlList.id}/simulate`, {
    mainDiagCode: simMainDiag.value,
    operCodes: simOpers.value,
  });
  simOut.value = resp.data.data;
}

async function saveSetlEdit() {
  const dObj = icd10.value.find((x) => x.code === simMainDiag.value);
  await api.put(`/api/setl-qc/lists/${detail.value.setlList.id}`, {
    diags: [{ diag_code: simMainDiag.value, diag_name: dObj?.name || simMainDiag.value, is_main: 1, cc_level: dObj?.cc_level || 'NONE' }],
    opers: simOpers.value.map((code, idx) => ({ oper_code: code, oper_name: icd9.value.find((o) => o.code === code)?.name || code, is_main: idx === 0 ? 1 : 0 })),
  });
  ElMessage.success('清单编辑已保存并重算入组');
  await Promise.all([openDetail(detail.value.setlList.id), loadLists()]);
}

async function markMissingSurgery() {
  await api.put(`/api/setl-qc/lists/${detail.value.setlList.id}/flags`, { missing_surgery_flag: 1, missing_surgery_hint: combos.value.missingSurgeryHint });
  ElMessage.success('已标记为疑似手术缺漏病例');
  await loadLists();
}

const feePieOpt = computed(() => ({
  tooltip: { trigger: 'item', formatter: '{b}: ¥{c} ({d}%)' },
  series: [{ type: 'pie', radius: ['40%', '68%'], data: (detail.value?.feeDistribution || []).map((f: any) => ({ name: f.name, value: f.amount })) }],
}));

onMounted(async () => {
  const [d10, d9] = await Promise.all([api.get('/api/dict/icd10'), api.get('/api/dict/icd9')]);
  icd10.value = d10.data.data;
  icd9.value = d9.data.data;
  await loadLists();
});
</script>
