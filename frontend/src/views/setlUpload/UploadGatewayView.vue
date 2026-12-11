<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>医保结算清单上报接口与多院区参数配置</h2>
        <p>适配国家/上海市医保局加密签到（SM2/SM4）、信息上传（4101A）、状态修改（4102）、信息查询（4103）四大接口及杨浦/嘉定双院区独立参数</p>
      </div>
    </div>

    <!-- Multi-Campus Config Table (Item 64) -->
    <div class="panel-card">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px">
        <span style="font-weight: 600">多院区定点医疗机构上报参数配置（杨浦院区 / 嘉定院区）</span>
        <el-button type="primary" size="small" @click="addDialog = true">+ 新增院区上报配置</el-button>
      </div>
      <el-table :data="configs" border size="small">
        <el-table-column prop="campus_name" label="院区名称" width="180" />
        <el-table-column label="定点医疗机构编码" width="160">
          <template #default="{ row }"><el-input v-model="row.fixmedins_code" size="small" /></template>
        </el-table-column>
        <el-table-column label="定点医疗机构名称" min-width="230">
          <template #default="{ row }"><el-input v-model="row.fixmedins_name" size="small" /></template>
        </el-table-column>
        <el-table-column label="就医地医保区划" width="130">
          <template #default="{ row }"><el-input v-model="row.med_region_code" size="small" /></template>
        </el-table-column>
        <el-table-column prop="encrypt_mode" label="加密方式" width="105" />
        <el-table-column prop="sign_token" label="当前签到令牌" width="190" show-overflow-tooltip />
        <el-table-column label="操作" width="175" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="saveCfg(row)">保存参数</el-button>
            <el-button link type="success" size="small" @click="doSignIn(row.campus_code)">加密签到验证</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 4 NHSA Gateway Interactive Test Bench (Items 60–63) -->
    <div class="panel-card">
      <div style="font-weight: 600; margin-bottom: 10px">医保局端四大标准接口在线联调验证</div>
      <div class="filter-bar">
        <el-select v-model="selectedSlId" filterable size="small" style="width: 280px" placeholder="选择结算清单进行局端接口测试">
          <el-option v-for="s in sampleLists" :key="s.id" :label="`${s.setl_id} | ${s.psn_name} (${s.campus_code})`" :value="s.id" />
        </el-select>
        <el-button type="primary" size="small" @click="callApi('upload')">1. 信息上传接口 (4101A)</el-button>
        <el-button type="danger" plain size="small" @click="callApi('uploadFail')">模拟上传失败触发工单</el-button>
        <el-button type="warning" size="small" @click="callApi('status')">2. 状态修改接口 (4102撤销)</el-button>
        <el-button type="success" size="small" @click="callApi('query')">3. 信息查询接口 (4103)</el-button>
      </div>
      <pre v-if="lastResponse" class="json-box">{{ JSON.stringify(lastResponse, null, 2) }}</pre>
    </div>

    <el-dialog v-model="addDialog" title="新增多院区定点医疗机构上报配置" width="500px">
      <el-form label-width="125px" size="small">
        <el-form-item label="院区编码"><el-input v-model="addForm.campus_code" placeholder="如：PUDONG" /></el-form-item>
        <el-form-item label="院区名称"><el-input v-model="addForm.campus_name" placeholder="如：浦东分院区" /></el-form-item>
        <el-form-item label="定点医疗机构编码"><el-input v-model="addForm.fixmedins_code" placeholder="如：H31011500099" /></el-form-item>
        <el-form-item label="定点医疗机构名称"><el-input v-model="addForm.fixmedins_name" placeholder="医院完整定点名称" /></el-form-item>
        <el-form-item label="就医地医保区划"><el-input v-model="addForm.med_region_code" placeholder="310115" /></el-form-item>
        <el-form-item label="医保区划名称"><el-input v-model="addForm.med_region_name" placeholder="上海市浦东新区" /></el-form-item>
        <el-form-item label="国密加密方式">
          <el-select v-model="addForm.encrypt_mode" style="width: 100%">
            <el-option label="SM2_SM4（国密标准）" value="SM2_SM4" />
            <el-option label="SM4_ONLY" value="SM4_ONLY" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="addDialog = false">取消</el-button>
        <el-button type="primary" @click="createCfg">保存新增配置</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';

const configs = ref<any[]>([]);
const sampleLists = ref<any[]>([]);
const selectedSlId = ref('');
const lastResponse = ref<any>(null);
const addDialog = ref(false);
const addForm = reactive({
  campus_code: '',
  campus_name: '',
  fixmedins_code: '',
  fixmedins_name: '',
  med_region_code: '310115',
  med_region_name: '上海市浦东新区',
  encrypt_mode: 'SM2_SM4',
});

async function createCfg() {
  if (!addForm.campus_code.trim() || !addForm.fixmedins_code.trim()) {
    ElMessage.warning('请填写院区编码与定点医疗机构编码');
    return;
  }
  await api.post('/api/setl-upload/configs', addForm);
  ElMessage.success('新院区上报配置已新增');
  addDialog.value = false;
  addForm.campus_code = '';
  addForm.campus_name = '';
  addForm.fixmedins_code = '';
  addForm.fixmedins_name = '';
  await loadAll();
}

async function loadAll() {
  const [cRes, lRes] = await Promise.all([api.get('/api/setl-upload/configs'), api.get('/api/setl-upload/list', { params: { pageSize: 20 } })]);
  configs.value = cRes.data.data;
  sampleLists.value = lRes.data.data.list;
  if (!selectedSlId.value && sampleLists.value.length) selectedSlId.value = sampleLists.value[0].id;
}

async function saveCfg(row: any) {
  await api.put(`/api/setl-upload/configs/${row.id}`, row);
  ElMessage.success(`${row.campus_name}上报参数已保存`);
}

async function doSignIn(campusCode: string) {
  const resp = await api.post('/api/setl-upload/gateway/sign-in', { campusCode });
  lastResponse.value = resp.data;
  ElMessage.success(resp.data.msg);
  await loadAll();
}

async function callApi(type: 'upload' | 'uploadFail' | 'status' | 'query') {
  if (!selectedSlId.value) return;
  let resp;
  if (type === 'upload') resp = await api.post('/api/setl-upload/gateway/upload', { setlListId: selectedSlId.value, forceFail: false });
  else if (type === 'uploadFail') resp = await api.post('/api/setl-upload/gateway/upload', { setlListId: selectedSlId.value, forceFail: true });
  else if (type === 'status') resp = await api.post('/api/setl-upload/gateway/update-status', { setlListId: selectedSlId.value, action: 'revoke' });
  else resp = await api.post('/api/setl-upload/gateway/query', { setlListId: selectedSlId.value });
  lastResponse.value = resp.data;
  ElMessage.success(resp.data.msg);
}

onMounted(loadAll);
</script>

<style scoped>
.json-box {
  background: #0f172a;
  color: #7dd3fc;
  padding: 12px 14px;
  border-radius: 6px;
  font-size: 12px;
  max-height: 280px;
  overflow: auto;
}
</style>
