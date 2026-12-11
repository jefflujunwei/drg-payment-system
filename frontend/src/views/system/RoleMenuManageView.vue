<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>RBAC 角色与独立菜单权限管理</h2>
        <p>基于 RBAC 模型将权限与角色解耦绑定，左侧管理角色列表，右侧独立维护菜单树并实时分配角色可见菜单权限</p>
      </div>
      <div class="page-header-actions">
        <el-button type="primary" size="small" @click="roleDialog = true">+ 新增角色</el-button>
        <el-button type="primary" plain size="small" @click="menuDialog = true">+ 新增独立菜单</el-button>
      </div>
    </div>

    <!-- 50/50 Split Panel (Matches image61 aesthetic) -->
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px">
      <div class="panel-card">
        <div style="font-weight: 600; margin-bottom: 10px">角色列表（点击行选择分配菜单权限）</div>
        <div class="qc-callout" style="margin-bottom: 10px">
          当前选中角色：<b>{{ activeRole?.name || '请点击下方任意角色' }}</b>（编码：{{ activeRole?.code || '-' }}）
        </div>
        <el-table :data="roles" border size="small" highlight-current-row @current-change="selectRole">
          <el-table-column prop="code" label="角色编码" width="130" />
          <el-table-column prop="name" label="角色名称" width="160" />
          <el-table-column prop="data_scope" label="数据范围" width="85" />
          <el-table-column prop="description" label="职责描述" show-overflow-tooltip />
          <el-table-column label="操作" width="70">
            <template #default="{ row }">
              <el-button v-if="row.id !== 'ROLE_ADMIN' && row.id !== 'ROLE_BIZ'" link type="danger" size="small" @click.stop="deleteRole(row.id)">删除</el-button>
              <el-tag v-else size="small" type="info">内置</el-tag>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <div class="panel-card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px">
          <b>菜单权限独立分配（已勾选 {{ checkedMenuIds.length }} 项）</b>
          <el-button type="success" size="small" :disabled="!activeRole" @click="saveRoleMenus">✓ 保存角色权限分配</el-button>
        </div>
        <el-tree
          ref="treeRef"
          :data="menuTreeData"
          show-checkbox
          node-key="id"
          default-expand-all
          :props="{ label: 'name', children: 'children' }"
          @check="onTreeCheck"
        />
      </div>
    </div>

    <el-dialog v-model="roleDialog" title="新增 RBAC 业务角色" width="440px">
      <el-form label-width="85px" size="small">
        <el-form-item label="角色编码"><el-input v-model="roleForm.code" placeholder="如 dept_director" /></el-form-item>
        <el-form-item label="角色名称"><el-input v-model="roleForm.name" placeholder="如 科主任视角" /></el-form-item>
        <el-form-item label="描述说明"><el-input v-model="roleForm.description" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="roleDialog = false">取消</el-button>
        <el-button type="primary" @click="createRole">保存角色</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="menuDialog" title="独立新增系统菜单项" width="460px">
      <el-form label-width="85px" size="small">
        <el-form-item label="菜单编码"><el-input v-model="menuForm.code" placeholder="custom_report" /></el-form-item>
        <el-form-item label="菜单名称"><el-input v-model="menuForm.name" placeholder="自定义统计报表" /></el-form-item>
        <el-form-item label="路由路径"><el-input v-model="menuForm.path" placeholder="/drg-ops/cockpit" /></el-form-item>
        <el-form-item label="所属模块">
          <el-select v-model="menuForm.parent_id" style="width: 100%">
            <el-option v-for="d in rootMenus" :key="d.id" :label="d.name" :value="d.id" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="menuDialog = false">取消</el-button>
        <el-button type="primary" @click="createMenu">新增菜单</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, nextTick, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';

const roles = ref<any[]>([]);
const menus = ref<any[]>([]);
const activeRole = ref<any>(null);
const checkedMenuIds = ref<string[]>([]);
const treeRef = ref<any>(null);

const roleDialog = ref(false);
const roleForm = reactive({ code: '', name: '', description: '' });
const menuDialog = ref(false);
const menuForm = reactive({ code: '', name: '', path: '/drg-ops/cockpit', parent_id: 'M1' });

const rootMenus = computed(() => menus.value.filter((m) => !m.parent_id));
const menuTreeData = computed(() =>
  rootMenus.value.map((r) => ({
    ...r,
    children: menus.value.filter((c) => c.parent_id === r.id),
  }))
);

async function loadAll() {
  const [rRes, mRes] = await Promise.all([api.get('/api/auth/roles'), api.get('/api/auth/menus')]);
  roles.value = rRes.data.data;
  menus.value = mRes.data.data;
  if (roles.value.length && !activeRole.value) selectRole(roles.value[0]);
}

function selectRole(row: any) {
  if (!row) return;
  activeRole.value = row;
  checkedMenuIds.value = [...(row.menuIds || [])];
  nextTick(() => {
    const leafIds = checkedMenuIds.value.filter((id) => !rootMenus.value.some((r) => r.id === id));
    treeRef.value?.setCheckedKeys(leafIds);
  });
}

function onTreeCheck() {
  const checked = treeRef.value?.getCheckedKeys() || [];
  const half = treeRef.value?.getHalfCheckedKeys() || [];
  checkedMenuIds.value = Array.from(new Set([...checked, ...half]));
}

async function saveRoleMenus() {
  if (!activeRole.value) return;
  onTreeCheck();
  await api.put(`/api/auth/roles/${activeRole.value.id}`, { menuIds: checkedMenuIds.value });
  ElMessage.success(`角色「${activeRole.value.name}」菜单权限已保存`);
  await loadAll();
}

async function createRole() {
  await api.post('/api/auth/roles', { ...roleForm, menuIds: ['M1', 'M1_2'] });
  ElMessage.success('新角色已创建');
  roleDialog.value = false;
  await loadAll();
}

async function deleteRole(id: string) {
  await api.delete(`/api/auth/roles/${id}`);
  ElMessage.success('角色已删除');
  activeRole.value = null;
  await loadAll();
}

async function createMenu() {
  await api.post('/api/auth/menus', menuForm);
  ElMessage.success('菜单已新增');
  menuDialog.value = false;
  await loadAll();
}

onMounted(loadAll);
</script>
