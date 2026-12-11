<template>
  <div class="login-page">
    <div class="login-hero">
      <div class="hero-badge">V1.0 · CHS-DRG 2.0 支付改革与智能监管一体化平台</div>
      <h1>疾病诊断相关分组（DRG）<br />支付管理系统</h1>
      <p class="hero-org">中国人民解放军海军军医大学第三附属医院（杨浦院区 / 嘉定院区）</p>
      <div class="hero-features">
        <div class="feat-item">
          <div class="feat-num">01</div>
          <div>
            <div class="feat-title">DRG 运营分析与在院预分组</div>
            <div class="feat-desc">驾驶舱、多维下钻、多种结算测算、本地政策适配与结算核对</div>
          </div>
        </div>
        <div class="feat-item">
          <div class="feat-num">02</div>
          <div>
            <div class="feat-title">病案首页与结算清单双质控</div>
            <div class="feat-desc">同屏质控比对、血透清单自动生成、多节点审核固化与一键归档</div>
          </div>
        </div>
        <div class="feat-item">
          <div class="feat-num">03</div>
          <div>
            <div class="feat-title">医保局加密上报与智能审核</div>
            <div class="feat-desc">双院区局端直连上报、三色前置拦截备案、违规申诉与全国飞检共享库</div>
          </div>
        </div>
      </div>
    </div>

    <div class="login-form-panel">
      <div class="login-card">
        <h2>欢迎登录系统</h2>
        <p class="login-sub">请输入您的医院业务账号与密码</p>

        <el-form :model="form" label-position="top" @submit.prevent="onSubmit">
          <el-form-item label="登录账号">
            <el-input v-model="form.username" size="large" prefix-icon="User" placeholder="请输入账号" />
          </el-form-item>
          <el-form-item label="登录密码">
            <el-input
              v-model="form.password"
              type="password"
              show-password
              size="large"
              prefix-icon="Lock"
              placeholder="请输入密码"
              @keyup.enter="onSubmit"
            />
          </el-form-item>
          <el-button type="primary" size="large" :loading="loading" style="width: 100%; margin-top: 6px" @click="onSubmit">
            登 录
          </el-button>
        </el-form>

        <div class="quick-accounts">
          <div class="qa-title">软测演示快捷角色填充</div>
          <div class="qa-grid">
            <el-button size="small" plain type="primary" @click="fill('drg_test', 'WsWonders.300168')">
              软测默认 (drg_test)
            </el-button>
            <el-button size="small" plain @click="fill('admin', 'Admin@2026')">系统管理员 (admin)</el-button>
            <el-button size="small" plain @click="fill('ybb_auditor', 'Drg@2026')">医保办审核员</el-button>
            <el-button size="small" plain @click="fill('coder_zhang', 'Drg@2026')">病案编码员</el-button>
            <el-button size="small" plain @click="fill('doctor_li', 'Drg@2026')">临床医生</el-button>
            <el-button size="small" plain @click="fill('engineer_wang', 'Drg@2026')">上报工程师</el-button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { ElMessage } from 'element-plus';
import { useAuthStore } from '../stores/auth';

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();

const loading = ref(false);
const form = reactive({
  username: 'drg_test',
  password: 'WsWonders.300168',
});

function fill(u: string, p: string) {
  form.username = u;
  form.password = p;
}

async function onSubmit() {
  if (!form.username || !form.password) {
    ElMessage.warning('请输入账号和密码');
    return;
  }
  loading.value = true;
  try {
    await auth.login(form.username, form.password);
    ElMessage.success('登录成功，欢迎进入 DRG 支付管理系统');
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/drg-ops/cockpit';
    router.replace(redirect);
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.login-page {
  display: flex;
  min-height: 100vh;
  background: linear-gradient(135deg, #041436 0%, #0d3b8c 55%, #1968d8 100%);
}
.login-hero {
  flex: 1.25;
  padding: 64px 72px;
  color: #ffffff;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.hero-badge {
  display: inline-block;
  align-self: flex-start;
  padding: 5px 14px;
  border-radius: 20px;
  background: rgba(0, 212, 255, 0.16);
  border: 1px solid rgba(0, 212, 255, 0.45);
  color: #7ee8ff;
  font-size: 12.5px;
  margin-bottom: 20px;
}
.login-hero h1 {
  margin: 0;
  font-size: 36px;
  line-height: 1.3;
  font-weight: 700;
}
.hero-org {
  margin: 14px 0 34px;
  font-size: 15px;
  color: #c2dcff;
}
.hero-features {
  display: flex;
  flex-direction: column;
  gap: 18px;
  max-width: 520px;
}
.feat-item {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  padding: 14px 16px;
}
.feat-num {
  width: 30px;
  height: 30px;
  border-radius: 6px;
  background: #00c6ff;
  color: #041436;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.feat-title {
  font-size: 14.5px;
  font-weight: 600;
  margin-bottom: 4px;
}
.feat-desc {
  font-size: 12.5px;
  color: #c7d9f7;
}
.login-form-panel {
  flex: 0.9;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
  background: rgba(255, 255, 255, 0.04);
}
.login-card {
  width: 420px;
  background: #ffffff;
  border-radius: 10px;
  padding: 36px 34px 28px;
  box-shadow: 0 18px 48px rgba(0, 15, 45, 0.35);
}
.login-card h2 {
  margin: 0;
  font-size: 22px;
  color: #1f2937;
}
.login-sub {
  margin: 6px 0 24px;
  font-size: 13px;
  color: #909399;
}
.quick-accounts {
  margin-top: 22px;
  padding-top: 16px;
  border-top: 1px dashed #e4e7ed;
}
.qa-title {
  font-size: 12px;
  color: #909399;
  margin-bottom: 10px;
}
.qa-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.qa-grid .el-button {
  margin-left: 0;
}
</style>
