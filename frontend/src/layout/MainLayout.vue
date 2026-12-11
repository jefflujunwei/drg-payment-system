<template>
  <div class="app-shell">
    <!-- Left Dark Navy Sidebar -->
    <aside class="app-sidebar" :class="{ collapsed: isCollapsed }">
      <div class="sidebar-logo" @click="router.push('/drg-ops/cockpit')">
        <div class="logo-mark">DRG</div>
        <div v-if="!isCollapsed" class="logo-text">
          <div class="logo-main">DRG支付管理系统</div>
          <div class="logo-sub">海军军医大学第三附属医院</div>
        </div>
      </div>

      <el-scrollbar class="sidebar-scroll">
        <el-menu
          :default-active="route.path"
          :collapse="isCollapsed"
          background-color="#001529"
          text-color="#bfcbd9"
          active-text-color="#ffffff"
          unique-opened
          router
        >
          <el-sub-menu v-for="group in menuTree" :key="group.id" :index="group.path || group.id">
            <template #title>
              <el-icon><component :is="resolveIcon(group.icon, 'Menu')" /></el-icon>
              <span>{{ group.name }}</span>
            </template>
            <el-menu-item v-for="child in group.children" :key="child.id" :index="child.path">
              <el-icon><component :is="resolveIcon(child.icon, 'Document')" /></el-icon>
              <span>{{ child.name }}</span>
            </el-menu-item>
          </el-sub-menu>
        </el-menu>
      </el-scrollbar>
    </aside>

    <!-- Right Main Workspace -->
    <div class="app-main">
      <!-- Top 50px White Header -->
      <header class="app-header">
        <div class="header-left">
          <el-button link class="collapse-btn" @click="isCollapsed = !isCollapsed">
            <el-icon :size="18"><Expand v-if="isCollapsed" /><Fold v-else /></el-icon>
          </el-button>
          <el-breadcrumb separator="/">
            <el-breadcrumb-item :to="{ path: '/drg-ops/cockpit' }">首页</el-breadcrumb-item>
            <el-breadcrumb-item v-if="route.meta.module">{{ route.meta.module }}</el-breadcrumb-item>
            <el-breadcrumb-item>{{ route.meta.title || '工作台' }}</el-breadcrumb-item>
          </el-breadcrumb>
        </div>

        <div class="header-right">
          <el-select
            v-model="quickJump"
            filterable
            clearable
            size="small"
            placeholder="快速定位功能模块..."
            style="width: 185px"
            @change="handleQuickJump"
          >
            <el-option v-for="m in leafMenus" :key="m.path" :label="m.name" :value="m.path" />
          </el-select>

          <el-tooltip content="打开万达6001第三方嵌入独立页">
            <el-button link type="primary" size="small" @click="openEmbedDemo">
              <el-icon><Monitor /></el-icon>
              <span>嵌入页演示</span>
            </el-button>
          </el-tooltip>

          <el-tooltip content="全屏切换">
            <el-button link @click="toggleFullscreen">
              <el-icon :size="16"><FullScreen /></el-icon>
            </el-button>
          </el-tooltip>

          <el-dropdown trigger="click" @command="handleUserCmd">
            <div class="user-trigger">
              <div class="user-avatar">{{ (auth.user?.realName || '测').slice(0, 1) }}</div>
              <span class="user-name">{{ auth.user?.username || 'drg_test' }}</span>
              <el-tag size="small" type="primary" effect="plain">{{ auth.user?.roleName || auth.user?.roleCode }}</el-tag>
              <el-icon><ArrowDown /></el-icon>
            </div>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item disabled>姓名：{{ auth.user?.realName }}</el-dropdown-item>
                <el-dropdown-item command="users">用户与权限管理</el-dropdown-item>
                <el-dropdown-item divided command="logout">退出登录</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </header>

      <!-- 34px White TagsView Multi-Tab Bar (Matches RuoYi/Wanda screenshots) -->
      <div class="tags-view">
        <div
          v-for="tab in visitedTabs"
          :key="tab.path"
          class="tag-pill"
          :class="{ active: tab.path === route.path }"
          @click="router.push(tab.path)"
        >
          <span v-if="tab.path === route.path" class="tag-dot"></span>
          <span>{{ tab.title }}</span>
          <el-icon v-if="visitedTabs.length > 1" class="tag-close" @click.stop="closeTab(tab.path)"><Close /></el-icon>
        </div>
      </div>

      <!-- Content Area -->
      <main class="app-content">
        <router-view />
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import * as ElementPlusIconsVue from '@element-plus/icons-vue';
import { useAuthStore, MenuItem } from '../stores/auth';

const validIcons = new Set(Object.keys(ElementPlusIconsVue));
function resolveIcon(name: string | undefined, fallback: string) {
  if (name === 'Shield') return 'Stamp';
  return name && validIcons.has(name) ? name : fallback;
}

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const isCollapsed = ref(false);
const quickJump = ref('');
const visitedTabs = ref<Array<{ path: string; title: string }>>([
  { path: '/drg-ops/cockpit', title: 'DRG驾驶舱' },
]);

const menuTree = computed(() => {
  const dirs = auth.menus.filter((m) => !m.parent_id).sort((a, b) => a.sort_order - b.sort_order);
  return dirs
    .map((d) => ({
      ...d,
      children: auth.menus
        .filter((c) => c.parent_id === d.id)
        .sort((a, b) => a.sort_order - b.sort_order),
    }))
    .filter((d) => d.children.length > 0);
});

const leafMenus = computed<MenuItem[]>(() => auth.menus.filter((m) => m.parent_id && m.path));

watch(
  () => route.path,
  (newPath) => {
    const title = String(route.meta.title || '工作台');
    if (!visitedTabs.value.some((t) => t.path === newPath)) {
      visitedTabs.value.push({ path: newPath, title });
      if (visitedTabs.value.length > 10) visitedTabs.value.shift();
    }
  },
  { immediate: true }
);

function closeTab(path: string) {
  const idx = visitedTabs.value.findIndex((t) => t.path === path);
  if (idx === -1) return;
  visitedTabs.value.splice(idx, 1);
  if (route.path === path && visitedTabs.value.length > 0) {
    const next = visitedTabs.value[Math.max(0, idx - 1)];
    router.push(next.path);
  }
}

function handleQuickJump(val: string) {
  if (val) {
    router.push(val);
    quickJump.value = '';
  }
}

function openEmbedDemo() {
  window.open('/embed/drg-prior?caseId=CASE20260001&apinode=3', '_blank');
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.();
  } else {
    document.exitFullscreen?.();
  }
}

function handleUserCmd(cmd: string) {
  if (cmd === 'users') router.push('/system/users');
  if (cmd === 'logout') {
    auth.logout();
    router.push('/login');
  }
}

onMounted(async () => {
  await auth.fetchMe();
});
</script>

<style scoped>
.app-shell {
  display: flex;
  width: 100%;
  height: 100vh;
  overflow: hidden;
}
.app-sidebar {
  width: 232px;
  flex-shrink: 0;
  background: var(--drg-sidebar-bg);
  display: flex;
  flex-direction: column;
  transition: width 0.2s ease;
  box-shadow: 2px 0 8px rgba(0, 21, 41, 0.18);
  z-index: 20;
}
.app-sidebar.collapsed {
  width: 64px;
}
.sidebar-logo {
  height: 54px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 14px;
  background: #002140;
  cursor: pointer;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.logo-mark {
  width: 34px;
  height: 34px;
  border-radius: 6px;
  background: linear-gradient(135deg, #2684ff, #00c6ff);
  color: #ffffff;
  font-weight: 800;
  font-size: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.logo-main {
  font-size: 14px;
  font-weight: 700;
  color: #ffffff;
  white-space: nowrap;
}
.logo-sub {
  font-size: 11px;
  color: #8cb4e8;
  white-space: nowrap;
}
.sidebar-scroll {
  flex: 1;
}
:deep(.el-menu) {
  border-right: none;
}
:deep(.el-menu-item.is-active) {
  background-color: #2684ff !important;
}
.app-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.app-header {
  height: 50px;
  background: #ffffff;
  border-bottom: 1px solid #e8ecf1;
  padding: 0 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}
.header-left,
.header-right {
  display: flex;
  align-items: center;
  gap: 10px;
  white-space: nowrap;
}
.header-left {
  min-width: 0;
  overflow: hidden;
}
:deep(.el-breadcrumb) {
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  white-space: nowrap;
}
:deep(.el-breadcrumb__item) {
  white-space: nowrap;
  flex-shrink: 0;
}
.collapse-btn {
  padding: 4px;
  color: #303133;
}
.user-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 4px;
}
.user-trigger:hover {
  background: #f5f7fa;
}
.user-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #2f6bff;
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
}
.user-name {
  font-size: 13px;
  font-weight: 600;
  color: #303133;
}
.tags-view {
  height: 34px;
  background: #ffffff;
  border-bottom: 1px solid #e4e7ed;
  padding: 0 12px;
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  flex-shrink: 0;
}
.tag-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 10px;
  font-size: 12px;
  border-radius: 3px;
  border: 1px solid #dcdfe6;
  background: #ffffff;
  color: #606266;
  cursor: pointer;
  white-space: nowrap;
}
.tag-pill.active {
  background: var(--drg-tab-active);
  border-color: var(--drg-tab-active);
  color: #ffffff;
}
.tag-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #ffffff;
}
.tag-close {
  font-size: 11px;
  border-radius: 50%;
}
.tag-close:hover {
  background: rgba(0, 0, 0, 0.16);
}
.app-content {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  background: var(--drg-canvas-bg);
}
</style>
