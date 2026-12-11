<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>医保审核规则与白名单管理</h2>
        <p>支持多条件查询、科室/医生白名单设置、门诊/住院/护士场景独立开关、强制拦截配置、自定义新增规则、批量启停及全操作留痕日志检索</p>
      </div>
      <div class="page-header-actions">
        <el-button type="primary" size="small" @click="createDialog = true">+ 自定义新增规则</el-button>
        <el-button type="success" size="small" :disabled="selectedIds.length === 0" @click="batchToggle(1)">批量开启 ({{ selectedIds.length }})</el-button>
        <el-button type="danger" plain size="small" :disabled="selectedIds.length === 0" @click="batchToggle(0)">批量关闭</el-button>
      </div>
    </div>

    <!-- Split Panel with Signature Purple-Blue Gradient Header (Matches image98) -->
    <div style="display: grid; grid-template-columns: 245px 1fr; gap: 14px">
      <div class="gradient-panel">
        <div class="gradient-panel-header"><span>规则筛选</span></div>
        <div style="padding: 12px">
          <el-input v-model="q.keyword" size="small" placeholder="搜索编码/规则名..." clearable style="margin-bottom: 12px" @keyup.enter="loadRules" />
          <div style="font-size: 12px; color: #606266; margin-bottom: 6px; font-weight: 600">按提醒/拦截级别</div>
          <el-radio-group v-model="q.alertLevel" style="display: flex; flex-direction: column; align-items: flex-start; gap: 6px; margin-bottom: 14px" @change="loadRules">
            <el-radio value="all">全部级别</el-radio>
            <el-radio value="red">🔴 红灯（强制拦截）</el-radio>
            <el-radio value="yellow">🟡 黄灯（涉嫌违规）</el-radio>
            <el-radio value="green">🟢 绿灯（温和提示）</el-radio>
          </el-radio-group>
          <div style="font-size: 12px; color: #606266; margin-bottom: 6px; font-weight: 600">按启用状态</div>
          <el-radio-group v-model="q.enabled" style="display: flex; flex-direction: column; align-items: flex-start; gap: 6px" @change="loadRules">
            <el-radio value="all">全部状态</el-radio>
            <el-radio value="1">已启用</el-radio>
            <el-radio value="0">已停用</el-radio>
          </el-radio-group>
        </div>
      </div>

      <div class="gradient-panel">
        <div class="gradient-panel-header">
          <span>智能审核知识库规则列表</span>
          <el-button size="small" @click="openLogs">查看操作留痕日志</el-button>
        </div>
        <div style="padding: 12px">
          <el-table :data="rules" border size="small" @selection-change="(rows: any[]) => (selectedIds = rows.map((r) => r.id))">
            <el-table-column type="selection" width="42" />
            <el-table-column prop="rule_code" label="规则编码" width="110" />
            <el-table-column prop="rule_name" label="规则名称" min-width="210" show-overflow-tooltip />
            <el-table-column label="级别" width="75" align="center">
              <template #default="{ row }">
                <el-tag size="small" :type="row.alert_level === 'red' ? 'danger' : row.alert_level === 'yellow' ? 'warning' : 'success'">
                  {{ row.alert_level === 'red' ? '红灯' : row.alert_level === 'yellow' ? '黄灯' : '绿灯' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="监控场景独立开关" align="center">
              <el-table-column label="门诊处方" width="76" align="center">
                <template #default="{ row }"><el-switch size="small" :model-value="Number(row.scene_outpatient) === 1" @change="(v: any) => patchRule(row, { scene_outpatient: v ? 1 : 0 })" /></template>
              </el-table-column>
              <el-table-column label="住院医嘱" width="76" align="center">
                <template #default="{ row }"><el-switch size="small" :model-value="Number(row.scene_inpatient) === 1" @change="(v: any) => patchRule(row, { scene_inpatient: v ? 1 : 0 })" /></template>
              </el-table-column>
              <el-table-column label="护士执行" width="76" align="center">
                <template #default="{ row }"><el-switch size="small" :model-value="Number(row.scene_nurse) === 1" @change="(v: any) => patchRule(row, { scene_nurse: v ? 1 : 0 })" /></template>
              </el-table-column>
              <el-table-column label="强制拦截" width="76" align="center">
                <template #default="{ row }"><el-switch size="small" active-color="#ff4d4f" :model-value="Number(row.force_block) === 1" @change="(v: any) => patchRule(row, { force_block: v ? 1 : 0 })" /></template>
              </el-table-column>
            </el-table-column>
            <el-table-column label="总开关" width="72" align="center">
              <template #default="{ row }"><el-switch size="small" :model-value="Number(row.enabled) === 1" @change="(v: any) => patchRule(row, { enabled: v ? 1 : 0 })" /></template>
            </el-table-column>
            <el-table-column label="白名单" width="110" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" size="small" @click="openWhitelist(row)">
                  白名单 ({{ (row.deptWhitelist?.length || 0) + (row.doctorWhitelist?.length || 0) }})
                </el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </div>
    </div>

    <!-- Whitelist Modal -->
    <el-dialog v-model="wlDialog" :title="`设置规则白名单 — ${wlRule?.rule_code || ''}`" width="500px">
      <el-form label-width="95px" size="small">
        <el-form-item label="科室白名单">
          <el-select v-model="wlDepts" multiple filterable style="width: 100%">
            <el-option v-for="d in depts" :key="d.code" :label="d.name" :value="d.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="医生白名单">
          <el-select v-model="wlDocs" multiple filterable style="width: 100%">
            <el-option v-for="d in doctors" :key="d.code" :label="`${d.name} (${d.title})`" :value="d.code" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="wlDialog = false">取消</el-button>
        <el-button type="primary" @click="saveWhitelist">保存白名单并留痕</el-button>
      </template>
    </el-dialog>

    <!-- Create Custom Rule Modal -->
    <el-dialog v-model="createDialog" title="自定义新增医保审核规则" width="520px">
      <el-form label-width="100px" size="small">
        <el-form-item label="规则名称"><el-input v-model="cForm.rule_name" placeholder="如：限制某高值耗材单次手术使用数量" /></el-form-item>
        <el-form-item label="提醒级别">
          <el-radio-group v-model="cForm.alert_level">
            <el-radio value="red">红灯(强制拦截)</el-radio>
            <el-radio value="yellow">黄灯(需填说明)</el-radio>
            <el-radio value="green">绿灯(温和提示)</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="触发项目关键词"><el-input v-model="cForm.kwStr" placeholder="多个关键词用逗号分隔" /></el-form-item>
        <el-form-item label="规则说明"><el-input v-model="cForm.description" type="textarea" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createDialog = false">取消</el-button>
        <el-button type="primary" @click="createRule">保存新增规则</el-button>
      </template>
    </el-dialog>

    <!-- Rule Audit Logs Drawer -->
    <el-drawer v-model="logDrawer" title="审核规则操作留痕日志" size="58%">
      <div class="filter-bar">
        <el-date-picker v-model="logQuery.startDate" type="date" value-format="YYYY-MM-DD" size="small" placeholder="操作起期" style="width: 135px" clearable @change="loadLogs" />
        <el-date-picker v-model="logQuery.endDate" type="date" value-format="YYYY-MM-DD" size="small" placeholder="操作止期" style="width: 135px" clearable @change="loadLogs" />
        <el-input v-model="logQuery.keyword" size="small" placeholder="按规则编码/名称/操作人检索" style="width: 210px" clearable @keyup.enter="loadLogs" />
        <el-button type="primary" size="small" @click="loadLogs">检索日志</el-button>
      </div>
      <el-table :data="ruleLogs" border size="small">
        <el-table-column prop="created_at" label="操作时间" width="160" />
        <el-table-column prop="operator_name" label="操作人" width="110" />
        <el-table-column prop="action" label="操作动作" width="95" />
        <el-table-column prop="rule_code" label="规则编码" width="115" />
        <el-table-column prop="rule_name" label="规则名称" show-overflow-tooltip />
      </el-table>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';
import { useAuthStore } from '../../stores/auth';

const auth = useAuthStore();
const depts = computed(() => auth.orgData?.depts || []);
const doctors = computed(() => auth.orgData?.doctors || []);

const q = reactive({ keyword: '', alertLevel: 'all', enabled: 'all' });
const rules = ref<any[]>([]);
const selectedIds = ref<string[]>([]);

const wlDialog = ref(false);
const wlRule = ref<any>(null);
const wlDepts = ref<string[]>([]);
const wlDocs = ref<string[]>([]);

const createDialog = ref(false);
const cForm = reactive({ rule_name: '', alert_level: 'yellow', kwStr: '', description: '' });

const logDrawer = ref(false);
const logQuery = reactive({ keyword: '', startDate: '', endDate: '' });
const ruleLogs = ref<any[]>([]);

async function loadRules() {
  rules.value = (await api.get('/api/smart-audit/rules', { params: q })).data.data;
}

async function patchRule(row: any, patch: Record<string, any>) {
  await api.put(`/api/smart-audit/rules/${row.id}`, patch);
  Object.assign(row, patch);
  ElMessage.success('规则变更已生效并写入操作留痕日志');
}

async function batchToggle(enabled: number) {
  const resp = await api.post('/api/smart-audit/rules/batch-toggle', { ids: selectedIds.value, enabled });
  ElMessage.success(resp.data.msg);
  await loadRules();
}

function openWhitelist(row: any) {
  wlRule.value = row;
  wlDepts.value = [...(row.deptWhitelist || [])];
  wlDocs.value = [...(row.doctorWhitelist || [])];
  wlDialog.value = true;
}

async function saveWhitelist() {
  await api.put(`/api/smart-audit/rules/${wlRule.value.id}/whitelist`, { deptWhitelist: wlDepts.value, doctorWhitelist: wlDocs.value });
  ElMessage.success('科室与医生白名单已更新');
  wlDialog.value = false;
  await loadRules();
}

async function createRule() {
  if (!cForm.rule_name.trim()) return;
  await api.post('/api/smart-audit/rules', {
    rule_name: cForm.rule_name,
    alert_level: cForm.alert_level,
    force_block: cForm.alert_level === 'red',
    targetItemKeywords: cForm.kwStr.split(',').map((s) => s.trim()).filter(Boolean),
    description: cForm.description,
  });
  ElMessage.success('自定义规则已新增');
  createDialog.value = false;
  cForm.rule_name = '';
  await loadRules();
}

async function loadLogs() {
  ruleLogs.value = (await api.get('/api/smart-audit/rules/logs', { params: logQuery })).data.data;
}

async function openLogs() {
  logDrawer.value = true;
  await loadLogs();
}

onMounted(async () => {
  if (!auth.orgData) await auth.loadOrgData();
  await loadRules();
});
</script>
