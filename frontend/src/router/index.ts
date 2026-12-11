import { createRouter, createWebHistory, RouteRecordRaw } from 'vue-router';
import MainLayout from '../layout/MainLayout.vue';

const routes: RouteRecordRaw[] = [
  { path: '/login', name: 'Login', component: () => import('../views/LoginView.vue'), meta: { public: true, title: '系统登录' } },
  { path: '/embed/drg-prior', name: 'WandaPriorEmbed', component: () => import('../views/embed/WandaPriorEmbedView.vue'), meta: { public: true, title: 'DRG事前预警与质控嵌入页' } },
  {
    path: '/',
    component: MainLayout,
    redirect: '/drg-ops/cockpit',
    children: [
      // Module 1: DRG运营分析管理
      { path: 'drg-ops/inpatient', name: 'DrgInpatient', component: () => import('../views/drgOps/InpatientMonitorView.vue'), meta: { title: '在院管理与监测', module: 'DRG运营分析管理' } },
      { path: 'drg-ops/cockpit', name: 'DrgCockpit', component: () => import('../views/drgOps/DrgCockpitView.vue'), meta: { title: 'DRG驾驶舱', module: 'DRG运营分析管理' } },
      { path: 'drg-ops/departments', name: 'DrgDepartments', component: () => import('../views/drgOps/DeptAnalysisView.vue'), meta: { title: '科室综合分析', module: 'DRG运营分析管理' } },
      { path: 'drg-ops/drg-groups', name: 'DrgGroups', component: () => import('../views/drgOps/DrgGroupAnalysisView.vue'), meta: { title: '病组综合分析', module: 'DRG运营分析管理' } },
      { path: 'drg-ops/med-groups', name: 'DrgMedGroups', component: () => import('../views/drgOps/MedGroupDoctorView.vue'), meta: { title: '医疗组与医生分析', module: 'DRG运营分析管理' } },
      { path: 'drg-ops/topics', name: 'DrgTopics', component: () => import('../views/drgOps/TopicsAnalysisView.vue'), meta: { title: '专题分析', module: 'DRG运营分析管理' } },
      { path: 'drg-ops/query', name: 'DrgQuery', component: () => import('../views/drgOps/ComprehensiveQueryView.vue'), meta: { title: '综合查询与下载', module: 'DRG运营分析管理' } },
      { path: 'drg-ops/settlement', name: 'DrgSettlement', component: () => import('../views/drgOps/SettlementManageView.vue'), meta: { title: '医保结算导入与核对', module: 'DRG运营分析管理' } },
      { path: 'drg-ops/policies', name: 'DrgPolicies', component: () => import('../views/drgOps/LocalPolicyView.vue'), meta: { title: '本地政策适配', module: 'DRG运营分析管理' } },

      // Module 2: 病案首页质控系统
      { path: 'emr-qc/embed', name: 'EmrEmbed', component: () => import('../views/emrQc/EmrEmbedView.vue'), meta: { title: '第三方嵌入实时质控', module: '病案首页质控系统' } },
      { path: 'emr-qc/issues', name: 'EmrIssues', component: () => import('../views/emrQc/EmrIssuesView.vue'), meta: { title: '首页问题检测', module: '病案首页质控系统' } },
      { path: 'emr-qc/risk-cases', name: 'EmrRisk', component: () => import('../views/emrQc/EmrRiskView.vue'), meta: { title: '风险病例核查', module: '病案首页质控系统' } },
      { path: 'emr-qc/sampling', name: 'EmrSampling', component: () => import('../views/emrQc/EmrSamplingView.vue'), meta: { title: '病例抽样互查', module: '病案首页质控系统' } },
      { path: 'emr-qc/dual-screen', name: 'EmrDualScreen', component: () => import('../views/emrQc/DualScreenQcView.vue'), meta: { title: '同屏质控（病案/清单）', module: '病案首页质控系统' } },
      { path: 'emr-qc/stats', name: 'EmrStats', component: () => import('../views/emrQc/EmrStatsView.vue'), meta: { title: '质控统计分析', module: '病案首页质控系统' } },
      { path: 'emr-qc/settings', name: 'EmrSettings', component: () => import('../views/emrQc/EmrSettingsView.vue'), meta: { title: '病案质控系统设置', module: '病案首页质控系统' } },

      // Module 3: 医保结算清单质控系统
      { path: 'setl-qc/audit', name: 'SetlAudit', component: () => import('../views/setlQc/SetlAuditView.vue'), meta: { title: '清单生成与审核', module: '医保结算清单质控系统' } },
      { path: 'setl-qc/messages', name: 'SetlMessages', component: () => import('../views/setlQc/SetlMessagesView.vue'), meta: { title: '消息中心（批注提醒）', module: '医保结算清单质控系统' } },
      { path: 'setl-qc/stats', name: 'SetlStats', component: () => import('../views/setlQc/SetlStatsView.vue'), meta: { title: '清单统计分析', module: '医保结算清单质控系统' } },
      { path: 'setl-qc/archives', name: 'SetlArchives', component: () => import('../views/setlQc/SetlArchiveView.vue'), meta: { title: '清单归档管理', module: '医保结算清单质控系统' } },
      { path: 'setl-qc/settings', name: 'SetlSettings', component: () => import('../views/setlQc/SetlSettingsView.vue'), meta: { title: '质控规则与流程设置', module: '医保结算清单质控系统' } },

      // Module 4: 医保结算清单上报接口及上传服务
      { path: 'setl-upload/manage', name: 'UploadManage', component: () => import('../views/setlUpload/UploadManageView.vue'), meta: { title: '医保上报管理', module: '医保结算清单上报服务' } },
      { path: 'setl-upload/gateway', name: 'UploadGateway', component: () => import('../views/setlUpload/UploadGatewayView.vue'), meta: { title: '医保局接口与多院区配置', module: '医保结算清单上报服务' } },
      { path: 'setl-upload/service', name: 'UploadService', component: () => import('../views/setlUpload/UploadServiceView.vue'), meta: { title: '全流程上传与异常工单', module: '医保结算清单上报服务' } },

      // Module 5: 医保智能审核管理
      { path: 'smart-audit/realtime', name: 'AuditRealtime', component: () => import('../views/smartAudit/RealtimeAuditView.vue'), meta: { title: 'HIS/EMR实时审核仿真', module: '医保智能审核管理' } },
      { path: 'smart-audit/warnings', name: 'AuditWarnings', component: () => import('../views/smartAudit/WarningsPostAuditView.vue'), meta: { title: '在院预警与事后扣款审核', module: '医保智能审核管理' } },
      { path: 'smart-audit/appeals', name: 'AuditAppeals', component: () => import('../views/smartAudit/ViolationAppealsView.vue'), meta: { title: '违规单导入与申诉反馈', module: '医保智能审核管理' } },
      { path: 'smart-audit/stats', name: 'AuditStats', component: () => import('../views/smartAudit/AuditStatsView.vue'), meta: { title: '违规统计分析', module: '医保智能审核管理' } },
      { path: 'smart-audit/rules', name: 'AuditRules', component: () => import('../views/smartAudit/AuditRulesView.vue'), meta: { title: '审核规则与白名单管理', module: '医保智能审核管理' } },
      { path: 'smart-audit/self-check', name: 'AuditSelfCheck', component: () => import('../views/smartAudit/SelfCheckView.vue'), meta: { title: '自查自纠与飞检共享库', module: '医保智能审核管理' } },

      // System RBAC (Items 48, 49)
      { path: 'system/users', name: 'SysUsers', component: () => import('../views/system/UserManageView.vue'), meta: { title: '用户管理', module: '系统权限管理' } },
      { path: 'system/roles', name: 'SysRoles', component: () => import('../views/system/RoleMenuManageView.vue'), meta: { title: '角色与菜单管理', module: '系统权限管理' } },
    ],
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

router.beforeEach((to) => {
  const token = localStorage.getItem('drg_token');
  if (!to.meta.public && !token) {
    return { path: '/login', query: { redirect: to.fullPath } };
  }
  if (to.path === '/login' && token) {
    return { path: '/drg-ops/cockpit' };
  }
  return true;
});

export default router;
