<template>
  <div class="page-wrap">
    <div class="page-header-card">
      <div class="page-header-left">
        <h2>RBAC 用户与角色账号管理</h2>
        <p>基于 RBAC 模型管理全院业务账号、分配功能角色、启停状态及登录密码重置</p>
      </div>
      <div class="page-header-actions">
        <el-button type="primary" size="small" @click="openCreate">+ 新增用户账号</el-button>
      </div>
    </div>

    <div class="panel-card">
      <div class="filter-bar">
        <el-input v-model="keyword" size="small" placeholder="搜索账号/姓名/手机号" style="width: 210px" clearable @keyup.enter="loadUsers" />
        <el-button type="primary" size="small" @click="loadUsers">查询</el-button>
      </div>
      <el-table :data="users" border size="small">
        <el-table-column prop="username" label="登录账号" width="135" />
        <el-table-column prop="real_name" label="真实姓名" width="150" />
        <el-table-column prop="role_name" label="绑定角色" width="160">
          <template #default="{ row }"><el-tag size="small">{{ row.role_name || row.role_code }}</el-tag></template>
        </el-table-column>
        <el-table-column prop="phone" label="联系电话" width="130" />
        <el-table-column prop="email" label="电子邮箱" min-width="190" />
        <el-table-column prop="last_login_at" label="最近登录时间" width="160" />
        <el-table-column label="账号状态" width="90" align="center">
          <template #default="{ row }">
            <el-switch :model-value="Number(row.status) === 1" :disabled="row.username === 'drg_test' || row.username === 'admin'" @change="(v: any) => toggleUser(row, Boolean(v))" />
          </template>
        </el-table-column>
        <el-table-column label="操作" width="140" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openEdit(row)">编辑/改角色</el-button>
            <el-button v-if="row.id !== 'USR01' && row.id !== 'USR02'" link type="danger" size="small" @click="delUser(row.id)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="dialogVisible" :title="form.id ? '编辑用户信息' : '新增 RBAC 用户'" width="460px">
      <el-form label-width="85px" size="small">
        <el-form-item label="登录账号"><el-input v-model="form.username" :disabled="Boolean(form.id)" /></el-form-item>
        <el-form-item label="真实姓名"><el-input v-model="form.real_name" /></el-form-item>
        <el-form-item label="所属角色">
          <el-select v-model="form.role_id" style="width: 100%">
            <el-option v-for="r in roles" :key="r.id" :label="r.name" :value="r.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="联系电话"><el-input v-model="form.phone" /></el-form-item>
        <el-form-item label="登录密码"><el-input v-model="form.password" type="password" placeholder="新增必填，编辑留空则不修改" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveUser">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../../api/client';

const keyword = ref('');
const users = ref<any[]>([]);
const roles = ref<any[]>([]);
const dialogVisible = ref(false);
const form = reactive({ id: '', username: '', real_name: '', role_id: 'ROLE_DOC', phone: '', password: '' });

async function loadUsers() {
  users.value = (await api.get('/api/auth/users', { params: { keyword: keyword.value } })).data.data;
}

function openCreate() {
  Object.assign(form, { id: '', username: '', real_name: '', role_id: 'ROLE_DOC', phone: '', password: 'Drg@2026' });
  dialogVisible.value = true;
}

function openEdit(row: any) {
  Object.assign(form, { id: row.id, username: row.username, real_name: row.real_name, role_id: row.role_id, phone: row.phone, password: '' });
  dialogVisible.value = true;
}

async function saveUser() {
  if (form.id) {
    await api.put(`/api/auth/users/${form.id}`, { real_name: form.real_name, role_id: form.role_id, phone: form.phone, password: form.password || undefined });
    ElMessage.success('用户信息已更新');
  } else {
    await api.post('/api/auth/users', form);
    ElMessage.success('新用户已创建');
  }
  dialogVisible.value = false;
  await loadUsers();
}

async function toggleUser(row: any, status: boolean) {
  await api.put(`/api/auth/users/${row.id}`, { status: status ? 1 : 0 });
  row.status = status ? 1 : 0;
  ElMessage.success('用户状态已更新');
}

async function delUser(id: string) {
  await api.delete(`/api/auth/users/${id}`);
  ElMessage.success('用户已删除');
  await loadUsers();
}

onMounted(async () => {
  roles.value = (await api.get('/api/auth/roles')).data.data;
  await loadUsers();
});
</script>
