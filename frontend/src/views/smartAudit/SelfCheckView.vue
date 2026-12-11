<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>医院自查自纠与全国飞检共享库</h2>
        <p>覆盖自查政策知识库转规则、自动化自查方案配置与扫描、违规数据下载、统计分析与 PDF 报告下载、医生工作站申诉反馈及六大领域全国飞检共享库</p>
      </div>
      <div class="page-header-actions">
        <el-button type="warning" plain size="small" @click="downloadFile('/api/smart-audit/self-check/results/export', '自查自纠违规数据.xlsx')">下载违规数据 Excel</el-button>
        <el-button type="primary" size="small" @click="downloadFile('/api/smart-audit/self-check/stats/report', '自查自纠统计分析报告.pdf')">下载统计分析报告 PDF</el-button>
      </div>
    </div>

    <div class="panel-card">
      <el-tabs v-model="tab">
        <!-- Item 90: 知识库 -->
        <el-tab-pane label="自查自纠知识库" name="kb">
          <div class="filter-bar">
            <el-button type="primary" size="small" @click="policyDialog = true">+ 新增政策/负面清单文件</el-button>
          </div>
          <el-table :data="kbPolicies" border size="small">
            <el-table-column prop="policy_no" label="文号" width="150" />
            <el-table-column prop="title" label="政策与负面清单名称" min-width="260" />
            <el-table-column prop="province" label="发布机构/地区" width="120" />
            <el-table-column prop="issue_date" label="发布日期" width="110" />
            <el-table-column label="已转化审核规则" width="140">
              <template #default="{ row }">
                <el-tag size="small" :type="row.converted_rule_id ? 'success' : 'info'">{{ row.converted_rule_id || '未转化' }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="210" fixed="right">
              <template #default="{ row }">
                <el-button link type="info" size="small" @click="openPolicyView(row)">查看全文</el-button>
                <el-button link type="primary" size="small" @click="convertPolicy(row.id)">转化为审核规则</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- Item 91: 方案配置 -->
        <el-tab-pane label="自查方案配置与扫描" name="plans">
          <div class="filter-bar">
            <el-button type="primary" size="small" @click="planDialog = true">+ 新建自查自纠方案（含区间/政策/科室配置）</el-button>
          </div>
          <el-table :data="plans" border size="small">
            <el-table-column prop="plan_name" label="自查方案名称" min-width="240" />
            <el-table-column label="核查区间" width="190">
              <template #default="{ row }">{{ row.start_date }} ~ {{ row.end_date }}</template>
            </el-table-column>
            <el-table-column prop="found_count" label="检出疑点数" width="100" />
            <el-table-column prop="found_amt" label="涉及金额(元)" width="120" />
            <el-table-column prop="last_run_at" label="最近扫描时间" width="160" />
            <el-table-column label="操作" width="140" fixed="right">
              <template #default="{ row }">
                <el-button link type="success" size="small" @click="runPlan(row.id)">立即执行自动化扫描</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- Items 92, 94: 违规数据下载与医生申诉反馈 -->
        <el-tab-pane label="违规疑点分发与临床反馈" name="results">
          <div class="filter-bar">
            <el-button type="primary" size="small" :disabled="selectedResIds.length === 0" @click="dispatchResults">分配至临床医生 HIS 反馈 ({{ selectedResIds.length }})</el-button>
          </div>
          <el-table :data="results" border size="small" @selection-change="(rows: any[]) => (selectedResIds = rows.map((r) => r.id))">
            <el-table-column type="selection" width="42" />
            <el-table-column prop="medcasno" label="病案号" width="115" />
            <el-table-column prop="psn_name" label="患者姓名" width="85" />
            <el-table-column prop="dept_name" label="科室" width="120" />
            <el-table-column prop="doctor_name" label="临床医生" width="85" />
            <el-table-column prop="focus_domain" label="重点领域" width="100" />
            <el-table-column prop="rule_name" label="违规规则" min-width="190" show-overflow-tooltip />
            <el-table-column prop="violation_amt" label="涉及金额" width="95" />
            <el-table-column label="反馈状态" width="105">
              <template #default="{ row }">
                <el-tag size="small" :type="row.dispatch_status === 'feedback_submitted' ? 'success' : row.dispatch_status === 'dispatched' ? 'warning' : 'info'">
                  {{ row.dispatch_status === 'feedback_submitted' ? '医生已反馈' : row.dispatch_status === 'dispatched' ? '已分配医生' : '待分配' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="doctor_feedback" label="临床反馈说明" min-width="160" show-overflow-tooltip />
            <el-table-column label="操作" width="120" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" size="small" @click="submitDoctorFeedback(row.id)">模拟医生反馈</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- Item 93: 违规数据统计分析看板 -->
        <el-tab-pane label="自查自纠统计分析" name="stats">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
            <EChartBox title="按飞检重点领域检出金额分布" :option="domainChartOpt" height="270px" />
            <EChartBox title="按临床科室自查疑点金额排行" :option="deptChartOpt" height="270px" />
          </div>
        </el-tab-pane>

        <!-- Item 95: 全国飞检共享库（六大重点领域） -->
        <el-tab-pane label="全国飞检共享库（六大领域）" name="flycheck">
          <div class="filter-bar">
            <el-radio-group v-model="flyDomain" size="small" @change="loadFlyCheck">
              <el-radio-button value="all">全部领域</el-radio-button>
              <el-radio-button value="骨科">骨科</el-radio-button>
              <el-radio-button value="血液净化">血液净化</el-radio-button>
              <el-radio-button value="心血管内科">心血管内科</el-radio-button>
              <el-radio-button value="检查">检查</el-radio-button>
              <el-radio-button value="检验">检验</el-radio-button>
              <el-radio-button value="康复理疗">康复理疗</el-radio-button>
            </el-radio-group>
          </div>
          <el-table :data="flyPolicies" border size="small">
            <el-table-column prop="focus_domain" label="重点领域" width="105">
              <template #default="{ row }"><el-tag size="small" type="primary">{{ row.focus_domain }}</el-tag></template>
            </el-table-column>
            <el-table-column prop="province" label="来源省市" width="175" />
            <el-table-column prop="title" label="飞检政策与规则清单" min-width="240" />
            <el-table-column label="已纳入状态" width="165">
              <template #default="{ row }">
                <el-tag v-if="Number(row.adopted_self_check) === 1" size="small" type="success" style="margin-right: 4px">自查自纠</el-tag>
                <el-tag v-if="Number(row.adopted_daily_audit) === 1" size="small" type="warning">日常监管</el-tag>
                <span v-if="!row.adopted_self_check && !row.adopted_daily_audit" style="color: #909399; font-size: 12px">未纳入</span>
              </template>
            </el-table-column>
            <el-table-column label="一键应用" width="210" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" size="small" @click="adoptFly(row.id, 'self_check')">纳入自查自纠</el-button>
                <el-button link type="warning" size="small" @click="adoptFly(row.id, 'daily_audit')">纳入日常监管</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- Add Policy Dialog -->
    <el-dialog v-model="policyDialog" title="新增自查自纠政策文件" width="540px">
      <el-form label-width="95px" size="small">
        <el-form-item label="政策文号"><el-input v-model="policyForm.policy_no" placeholder="如：沪医保监〔2026〕28号" /></el-form-item>
        <el-form-item label="政策名称"><el-input v-model="policyForm.title" placeholder="请输入政策文件或负面清单标题" /></el-form-item>
        <el-form-item label="发布机构"><el-input v-model="policyForm.province" /></el-form-item>
        <el-form-item label="重点领域">
          <el-select v-model="policyForm.focus_domain" style="width: 100%">
            <el-option label="综合监管" value="综合监管" />
            <el-option label="骨科" value="骨科" />
            <el-option label="血液净化" value="血液净化" />
            <el-option label="心血管内科" value="心血管内科" />
            <el-option label="检查" value="检查" />
            <el-option label="检验" value="检验" />
            <el-option label="康复理疗" value="康复理疗" />
          </el-select>
        </el-form-item>
        <el-form-item label="发布日期"><el-date-picker v-model="policyForm.issue_date" type="date" value-format="YYYY-MM-DD" style="width: 100%" /></el-form-item>
        <el-form-item label="政策条款全文"><el-input v-model="policyForm.content" type="textarea" :rows="4" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="policyDialog = false">取消</el-button>
        <el-button type="primary" @click="createPolicy">保存入库</el-button>
      </template>
    </el-dialog>

    <!-- View Policy Content Dialog -->
    <el-dialog v-model="policyViewDialog" :title="activePolicy?.title || '政策全文'" width="600px">
      <div v-if="activePolicy">
        <div style="font-size: 12px; color: #64748b; margin-bottom: 10px">
          文号：{{ activePolicy.policy_no }} | 发布单位：{{ activePolicy.province }} | 领域：{{ activePolicy.focus_domain }} | 日期：{{ activePolicy.issue_date }}
        </div>
        <div style="white-space: pre-wrap; line-height: 1.7; background: #f8fafc; padding: 12px; border-radius: 6px; border: 1px solid #e2e8f0">
          {{ activePolicy.content || '该政策文件聚焦医保基金规范使用、严查串换项目、分解收费及超标准收费行为。' }}
        </div>
      </div>
    </el-dialog>

    <!-- Create Self-Check Plan Dialog (Item 91) -->
    <el-dialog v-model="planDialog" title="新建自查自纠方案配置" width="560px">
      <el-form label-width="110px" size="small">
        <el-form-item label="方案名称"><el-input v-model="planForm.plan_name" placeholder="如：2026年第四季度重点领域自查方案" /></el-form-item>
        <el-form-item label="核查数据区间">
          <div style="display: flex; gap: 8px; width: 100%">
            <el-date-picker v-model="planForm.start_date" type="date" value-format="YYYY-MM-DD" style="flex: 1" />
            <el-date-picker v-model="planForm.end_date" type="date" value-format="YYYY-MM-DD" style="flex: 1" />
          </div>
        </el-form-item>
        <el-form-item label="关联政策知识库">
          <el-select v-model="planForm.policyIds" multiple filterable clearable style="width: 100%" placeholder="选择依据的政策/负面清单">
            <el-option v-for="p in kbPolicies" :key="p.id" :label="`${p.policy_no} ${p.title}`" :value="p.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="自查科室范围">
          <el-select v-model="planForm.deptScope" multiple filterable clearable style="width: 100%" placeholder="留空表示全院所有临床科室">
            <el-option v-for="d in depts" :key="d.code" :label="d.name" :value="d.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="启用自动化扫描"><el-switch v-model="planForm.auto_schedule" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="planDialog = false">取消</el-button>
        <el-button type="primary" @click="createPlan">保存方案</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api, downloadFile } from '../../api/client';
import { useAuthStore } from '../../stores/auth';
import EChartBox from '../../components/EChartBox.vue';

const auth = useAuthStore();
const depts = computed(() => auth.orgData?.depts || []);
const tab = ref('flycheck');
const kbPolicies = ref<any[]>([]);
const plans = ref<any[]>([]);
const policyDialog = ref(false);
const policyForm = reactive({
  policy_no: '',
  title: '',
  province: '上海市医保局',
  focus_domain: '综合监管',
  issue_date: '2026-12-01',
  content: '',
});
const policyViewDialog = ref(false);
const activePolicy = ref<any>(null);
const planDialog = ref(false);
const planForm = reactive({
  plan_name: '2026年12月重点高值耗材专项自查方案',
  start_date: '2026-01-01',
  end_date: '2026-12-31',
  policyIds: [] as string[],
  deptScope: [] as string[],
  auto_schedule: true,
});
const results = ref<any[]>([]);
const selectedResIds = ref<string[]>([]);
const stats = ref<any>({ byDomain: [], byDept: [] });
const flyDomain = ref('all');
const flyPolicies = ref<any[]>([]);

async function loadFlyCheck() {
  flyPolicies.value = (await api.get('/api/smart-audit/fly-check', { params: { focusDomain: flyDomain.value } })).data.data;
}

async function loadAll() {
  const [kb, pl, res, st] = await Promise.all([
    api.get('/api/smart-audit/self-check/policies'),
    api.get('/api/smart-audit/self-check/plans'),
    api.get('/api/smart-audit/self-check/results'),
    api.get('/api/smart-audit/self-check/stats'),
  ]);
  kbPolicies.value = kb.data.data;
  plans.value = pl.data.data;
  results.value = res.data.data;
  stats.value = st.data.data;
  await loadFlyCheck();
}

function openPolicyView(row: any) {
  activePolicy.value = row;
  policyViewDialog.value = true;
}

async function createPolicy() {
  if (!policyForm.title.trim()) {
    ElMessage.warning('请输入政策文件名称');
    return;
  }
  await api.post('/api/smart-audit/self-check/policies', policyForm);
  ElMessage.success('政策文件已新增入库');
  policyDialog.value = false;
  policyForm.policy_no = '';
  policyForm.title = '';
  policyForm.content = '';
  await loadAll();
}

async function convertPolicy(id: string) {
  const resp = await api.post(`/api/smart-audit/self-check/policies/${id}/convert-rule`, {});
  ElMessage.success(resp.data.msg);
  await loadAll();
}

async function createPlan() {
  if (!planForm.plan_name.trim()) {
    ElMessage.warning('请输入自查方案名称');
    return;
  }
  await api.post('/api/smart-audit/self-check/plans', planForm);
  ElMessage.success('自查方案已创建');
  planDialog.value = false;
  await loadAll();
}

async function runPlan(id: string) {
  const resp = await api.post(`/api/smart-audit/self-check/plans/${id}/run`, {});
  ElMessage.success(resp.data.msg);
  await loadAll();
}

async function dispatchResults() {
  const resp = await api.post('/api/smart-audit/self-check/results/dispatch', { ids: selectedResIds.value });
  ElMessage.success(resp.data.msg);
  await loadAll();
}

async function submitDoctorFeedback(id: string) {
  const { value } = await ElMessageBox.prompt('请填写临床医生自查整改反馈意见：', '临床医生工作站反馈', {
    inputValue: '已核查病历并完成问题医嘱整改，同意退回不合理费用。',
  });
  await api.post(`/api/smart-audit/self-check/results/${id}/feedback`, { feedback: value });
  ElMessage.success('临床反馈已提交');
  await loadAll();
}

async function adoptFly(id: string, target: 'self_check' | 'daily_audit') {
  const resp = await api.post(`/api/smart-audit/fly-check/${id}/adopt`, { target });
  ElMessage.success(resp.data.msg);
  await loadFlyCheck();
}

const domainChartOpt = computed(() => ({
  tooltip: { trigger: 'item', formatter: '{b}: ¥{c}' },
  series: [{ type: 'pie', radius: ['40%', '68%'], data: (stats.value.byDomain || []).map((d: any) => ({ name: d.focus_domain, value: d.amt })) }],
}));

const deptChartOpt = computed(() => ({
  tooltip: { trigger: 'axis' },
  xAxis: { type: 'category', data: (stats.value.byDept || []).map((d: any) => d.dept_name), axisLabel: { rotate: 20, fontSize: 11 } },
  yAxis: { type: 'value', name: '元' },
  series: [{ type: 'bar', data: (stats.value.byDept || []).map((d: any) => d.amt), itemStyle: { color: '#ef4444' } }],
}));

onMounted(async () => {
  if (!auth.orgData) await auth.loadOrgData();
  await loadAll();
});
</script>
