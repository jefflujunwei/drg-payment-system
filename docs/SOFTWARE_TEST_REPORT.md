# 软件功能性确认测试报告

> **受测软件名称**：疾病诊断相关分组（DRG）支付管理系统 V1.0  
> **建设单位**：中国人民解放军海军军医大学第三附属医院（东方肝胆外科医院：杨浦院区 / 嘉定院区）  
> **测试类别**：软件功能性确认测试（参照 GB/T 25000.51 质量模型执行全量模拟预验收）  
> **测试依据**：《中国人民解放军海军军医大学第三附属医院疾病诊断相关分组（DRG）支付管理系统测试指标》（95 项）、采购合同附件三《软件需求说明》、万达信息《医保支付改革+智能监管一体化数据接口采集规范 V3.0》  
> **测试日期**：2026-12-12  
> **最终测试结论**：**合格（通过功能性确认测试 — 95/95 项全部通过，缺陷清零）**

---

## 一、测试概述与环境说明

### 1.1 系统架构与部署基线

受测系统采用**前后端分离 + 独立数据库**架构，支持纯内网离线部署（前端构建产物零外部 CDN 引用），并完整兼容医院目标测试拓扑（应用服务器 `172.17.219.66` Windows Server 2019 + Nginx 1.31.9 HTTPS `9081` + Redis 5.0.14.1；独立数据库服务器 `172.17.219.65` MySQL 8.4.5）及本地 Windows/Linux 一键演示部署。

| 项目 | 规格与实测配置 |
| :--- | :--- |
| 前端技术栈 | Vue 3.5 + TypeScript + Vite + Element Plus 2.9 + ECharts 5.6（全本地打包，经检测 `index.html` 外部链接数为 `0`） |
| 后端技术栈 | Node.js + Express + TypeScript（统一提供五大模块 REST API、万达 `6001` 实时接口 `/zfjg/prior/drgyjpt` 及离线静态页面托管） |
| 独立数据库 | MySQL 8.4.5（已导出完整 46 表建库脚本 [init-mysql.sql](file:///c:/Projects/yibao-drgs/drg-system/database/init-mysql.sql)），本地演示模式无缝支持独立 SQLite 持久化库 `backend/data/drg_local.db` |
| 核心仿真数据 | 双院区（杨浦 `H31011000018` / 嘉定 `H31011400026`）、10 临床科室、5 管理片区、18 医疗组、36 医生、240 份跨年对比病例、2400+ 费用明细、150 份医保结算清单、120+ 智能审核预警记录、24+ 违规单与 6 大飞检重点领域共享库 |
| 测试账号体系 | 默认业务测试账号 `drg_test` / `WsWonders.300168`（`biz_role` 全菜单开放），同时预置 `admin`、`ybb_auditor`、`coder_zhang`、`doctor_li`、`engineer_wang` 角色验证 RBAC 隔离 |

### 1.2 测试方法与轮次

本次确认测试分三层执行，共经历**两轮完整测试与回归**：

1. **需求细则与合同附件三对标审计**：对照《03测试指标》95 项原文（重点核查原旧系统标黄缺失的 61 项与操作手册批注的 5 项旧缺陷）及合同隐性条款（血透自动生成、三色实时审核、限定项目自费知情单、双院区配置、跨月冲销重生成、默认/紧凑双模板 PDF、六大领域全国飞检库）。
2. **全量自动化 API 与二进制输出验证**：运行 [verify-95-items.ts](file:///c:/Projects/yibao-drgs/drg-system/backend/src/scripts/verify-95-items.ts) 覆盖 95 项功能接口、万达 `6001` 契约、白名单绕过校验、RBAC 增删改查以及所有 Excel（`PK` 二进制头）与 PDF（`%PDF` 二进制头）文件导出校验。
3. **真实浏览器端到端实机巡检**：启动本地服务 `http://127.0.0.1:3081`，以 `drg_test` 登录，逐一访问全部 32 个业务与嵌入路由，执行表单查询、弹窗/抽屉操作、模拟分组、审核流转、加密签到、三色拦截与图表渲染检查，监控控制台与网络状态。

---

## 二、测试结果总览与质量度量

| 测试维度 | 计划用例 / 检查项 | 第 1 轮结果 | 第 2 轮回归结果 | 最终结论 |
| :--- | :---: | :---: | :---: | :---: |
| 五大模块功能指标（序号 1–95） | 95 项 | 78 项完全吻合 / 17 项细节待补齐 | **95 / 95 项完全符合** | **通过** |
| 后端 95 项全覆盖接口回归套件 | 32 组测试套件 | 发现 1 项引擎防御缺陷 | **32 / 32 全部 PASS** | **通过** |
| 浏览器全路由实机渲染与交互巡检 | 32 个路由页面 | 32/32 功能可用；发现 6 类前端渲染/控制台缺陷 | **32 / 32 全部 PASS，0 缺陷** | **通过** |
| 浏览器 JS 控制台错误数 | 0 个 | 2 类（`push` 空引用 + `ResizeObserver` 报错） | **0 个** | **通过** |
| HTTP 异常请求数（状态码 ≥ 400） | 0 个 | 0 个 | **0 个** | **通过** |
| 页面 `NaN` / `undefined` 异常字符 | 0 处 | 0 处 | **0 处** | **通过** |
| 纯内网离线合规性（外部 CDN 链接） | 0 个 | 0 个 | **0 个** | **通过** |

> [!TIP]
> 本次测试已将原旧系统《用户操作手册-标注版》中明确标红的 5 项历史不通过缺陷（1.2 模拟分组缺少国家版 CC/MCC 标识、1.3 目标分组不符合要求、2.6.1 病案质控规则缺失、智能审核 1.2 无前置拦截、智能审核 3.6 扣款管理不符合要求）及 61 项标黄未实现项全部实测验真通过。

---

## 三、测试发现缺陷与回归闭环台账

### 3.1 需求符合度细化补齐台账（初测核查 → 全部补全）

| 编号 | 所属模块 | 初测发现差异说明 | 修正措施与涉及文件 | 回归状态 |
| :--- | :--- | :--- | :--- | :---: |
| GAP-01 | 模块 1（序号 1–2, 4, 6） | 在院监测缺少病区/医疗组/医生筛选条件；模拟分组缺少快捷主诊/主手顺序置顶按钮与“模拟相近入组参考”表；多结算对比未默认展开分项费用构成占比 | 增强 [InpatientMonitorView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/drgOps/InpatientMonitorView.vue) 及导出筛选接口 [drgOps/routes.ts](file:///c:/Projects/yibao-drgs/drg-system/backend/src/modules/drgOps/routes.ts) | **已闭环** |
| GAP-02 | 模块 1（序号 8–14） | 驾驶舱缺少病例类型分布可点击饼图与药/耗/检/医月度占比趋势；科室/病组分析缺少“列字段快捷筛选”与主页定向导出；医生对比缺少科室筛选；病例性质缺少险种汇总表；学科能力缺少“病组能力矩阵”切换；综合查询导出未携带起止日期与 DRG 筛选 | 全面升级 [DrgCockpitView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/drgOps/DrgCockpitView.vue)、[DeptAnalysisView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/drgOps/DeptAnalysisView.vue)、[DrgGroupAnalysisView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/drgOps/DrgGroupAnalysisView.vue)、[MedGroupDoctorView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/drgOps/MedGroupDoctorView.vue)、[TopicsAnalysisView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/drgOps/TopicsAnalysisView.vue)、[ComprehensiveQueryView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/drgOps/ComprehensiveQueryView.vue) | **已闭环** |
| GAP-03 | 模块 2（序号 19–24, 32） | 问题检测缺规则分布图与病例详情展示；风险病例模拟仅弹窗提示未展开详情编辑；抽样设置缺少起止时间与互查质控员多选；首页质量分析缺少日期/规则筛选与问题病例下钻弹窗、医生质量分析缺少柱状图；同屏质控缺少次诊断编辑 | 完善 [EmrIssuesView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/emrQc/EmrIssuesView.vue)、[EmrRiskView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/emrQc/EmrRiskView.vue)、[EmrSamplingView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/emrQc/EmrSamplingView.vue)、[EmrStatsView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/emrQc/EmrStatsView.vue)、[DualScreenQcView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/emrQc/DualScreenQcView.vue) 及 [emrQc/routes.ts](file:///c:/Projects/yibao-drgs/drg-system/backend/src/modules/emrQc/routes.ts) | **已闭环** |
| GAP-04 | 模块 3（序号 37, 42, 51） | 清单退回硬编码节点 1 未提供节点选择；更多组合抽屉缺少自定义组合测算表单；流程设置缺少“新增自动审核校验条件”入口 | 完善 [SetlAuditView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/setlQc/SetlAuditView.vue) 与 [SetlSettingsView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/setlQc/SetlSettingsView.vue) | **已闭环** |
| GAP-05 | 模块 4（序号 53–55, 59, 64, 66） | 上报搜索仅单框未拆分姓名/住院号/病案号/医生/主诊/主手；批量退回未选目标节点；失败行按钮未突出“失败重报”；PDF 预览未提供结构化清单预览兜底；多院区缺少新增配置弹窗；异常工单缺少手动分派与转派工程师 | 完善 [UploadManageView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/setlUpload/UploadManageView.vue)、[UploadGatewayView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/setlUpload/UploadGatewayView.vue) 与 [UploadServiceView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/setlUpload/UploadServiceView.vue) | **已闭环** |
| GAP-06 | 模块 5（序号 75, 84–91） | 在院预警缺少起止日期/规则/医生筛选及 30 秒自动刷新开关；五大统计分析缺少日期区间过滤、下钻明细表及违规单按规则/医生/来源切换；规则日志缺少时间区间检索；自查知识库缺少新增政策与全文查看；自查方案缺少起止日期/政策/科室配置弹窗 | 完善 [WarningsPostAuditView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/smartAudit/WarningsPostAuditView.vue)、[AuditStatsView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/smartAudit/AuditStatsView.vue)、[AuditRulesView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/smartAudit/AuditRulesView.vue)、[SelfCheckView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/smartAudit/SelfCheckView.vue) 与 [smartAudit/routes.ts](file:///c:/Projects/yibao-drgs/drg-system/backend/src/modules/smartAudit/routes.ts) | **已闭环** |

### 3.2 自动化接口与浏览器实机缺陷闭环台账（第 1 轮发现 → 第 2 轮复测清零）

| 缺陷编号 | 严重度 | 发现轮次 | 缺陷现象与根因 | 修复方案 | 第 2 轮回归验证结果 |
| :--- | :---: | :---: | :--- | :--- | :---: |
| **BUG-API-01** | 严重 | 接口测试 | 调用 `PUT /api/emr-qc/settings/rule-sort` 写入对象格式配置后，执行 `runQcForCase` 抛出 `TypeError: sortCfg.map is not a function`（HTTP 500） | 在 [qcEngine.ts](file:///c:/Projects/yibao-drgs/drg-system/backend/src/engines/qcEngine.ts) 中增加数组/对象格式防御性归一化解析 | **通过**（32/32 套件全绿） |
| **BUG-UI-01** | 严重 | 浏览器第 1 轮 | 8 个路由的隐藏页签/抽屉内 ECharts 在 `display: none` 状态下初始化，切入后画布宽度塌陷为 `100px`（含医疗组医生对比、专题覆盖度/能力、医生首页质量、清单费用饼图、清单质量/成就、上报统计、违规单统计、自查统计） | 重构公共图表组件 [EChartBox.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/components/EChartBox.vue)：容器宽高不足 `80×40` 时延迟初始化，并挂载 rAF 防抖 `ResizeObserver` 自动适配全宽 | **通过**（8/8 处画布全宽正常，如 `623×240`、`1102×310`、`463×230`） |
| **BUG-UI-02** | 严重 | 浏览器第 1 轮 | `/embed/drg-prior` 首屏数据尚未返回时，`radar.indicator` 为空数组，触发 ECharts 内部 `TypeError: Cannot read properties of undefined (reading 'push')` | 在 [WandaPriorEmbedView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/embed/WandaPriorEmbedView.vue) 增加 `feeRows.length > 0` 渲染守卫与 `runWanda6001` 费用结构回填，并在 `EChartBox.vue` 校验非空配置 | **通过**（6 页签快速切换 + 6001 接口调用 0 控制台报错，雷达图 `381×250`） |
| **BUG-UI-03** | 一般 | 浏览器第 1 轮 | 页签与表格切换时 Chromium 控制台间歇性输出 `ResizeObserver loop completed with undelivered notifications.` | 在 [main.ts](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/main.ts) 封装标准 `requestAnimationFrame` 防抖 `ResizeObserver` | **通过**（全站巡检 0 报错） |
| **BUG-UI-04** | 一般 | 浏览器第 1 轮 | 侧边栏一级菜单 `医保智能审核管理` 使用了 Element Plus 图标集中不存在的 `Shield`，导致图标空白 | 将 [seedRulesAndMenus.ts](file:///c:/Projects/yibao-drgs/drg-system/backend/src/db/seedRulesAndMenus.ts) 菜单图标更正为 `Stamp`，并在 [MainLayout.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/layout/MainLayout.vue) 增加 `resolveIcon` 安全回退 | **通过**（SVG 图标正常显示） |
| **BUG-UI-05** | 轻微 | 浏览器第 1 轮 | 顶部导航栏面包屑在长标题路由下垂直折行 | 在 [MainLayout.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/layout/MainLayout.vue) 为 `.el-breadcrumb` 及子项强制 `white-space: nowrap` | **通过**（实测高度 `14px` 单行展示） |
| **BUG-UI-06** | 轻微 | 浏览器第 1 轮 | 驾驶舱饼图标签局部拥挤、科室分析图例/轴轻微裁切、在院预警表在 `1440×900` 下发生横向溢出挤压 | 优化 [DrgCockpitView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/drgOps/DrgCockpitView.vue) 饼图内置百分比+右侧图例、加大 [DeptAnalysisView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/drgOps/DeptAnalysisView.vue) 边距、收紧 [WarningsPostAuditView.vue](file:///c:/Projects/yibao-drgs/drg-system/frontend/src/views/smartAudit/WarningsPostAuditView.vue) 列宽至 `1024px` | **通过**（`1024px ≤ 1146.67px`，零挤压） |

---

## 四、95 项功能性确认测试完整执行矩阵

### 模块一：DRG 运营分析管理（序号 1–16，16/16 通过）

| 序号 | 一级功能 | 二级功能 | 实测页面路由 / 核心接口与验证证据 | 测试结论 |
| :---: | :--- | :--- | :--- | :---: |
| 1 | 在院管理 | 分组预测 | `/embed/drg-prior`、`POST /zfjg/prior/drgyjpt`（万达 6001 规范）与 `GET /api/drg/inpatient/predict/:caseId`：输入病例诊断手术实时返回 DRG 编码 `HB11`、权重、预计盈亏及费用/监管预警 | **通过** |
| 2 | 在院管理 | 模拟分组 | `/drg-ops/inpatient` 抽屉 Tab 1 & `POST /api/drg/inpatient/simulate`：支持模糊联想、主次诊断/手术顺序一键置顶调整、国家版 `MCC`/`CC` 徽标展示、主诊智能推荐手术、模拟前后对比表与“模拟相近入组参考”表 | **通过** |
| 3 | 在院管理 | 目标分组 | `/drg-ops/inpatient` 抽屉 Tab 2 & `POST /api/drg/inpatient/target-group`：从本地 20+ DRG 标准目录任选目标病组，即时输出目标权重、标杆住院日、偏差倍数及预计盈亏差值 | **通过** |
| 4 | 在院管理 | 多种结算方式对比查看 | `/drg-ops/inpatient` 抽屉 Tab 3 & `POST /api/drg/inpatient/compare-settlement`：同步测算 DRG 病组、按床日、中医优势病种 3 种结算金额，自动高亮排序最高方式并展开基础/政策/药耗/服务明细与占比 | **通过** |
| 5 | 在院管理 | 费用明细 | `/drg-ops/inpatient` 抽屉 Tab 4 & `GET /api/drg/inpatient/fees/:caseId`：展示病例费用结构对比院内标杆值，支持按药品/耗材/检查检验/医疗服务/护理类别点击下钻项目级明细 | **通过** |
| 6 | 在院管理 | 监测分析 | `/drg-ops/inpatient` & `GET /api/drg/inpatient/monitor`、`PUT .../indicators`、`GET .../export`：覆盖在院/提交前/已提交三阶段病例预警，支持病区/科室/医疗组/医生多维筛选、自定义展示指标持久化及 Excel 导出 | **通过** |
| 7 | 在院管理 | 本地政策适配 | `/drg-ops/policies` & `/api/drg/inpatient/policies`：支持新技术、特殊药耗追加、基础病组同病同价及特例单议政策维护与启停，测算模拟分组时 `policyBonus` 实时生效 | **通过** |
| 8 | DRG运营分析 | DRG驾驶舱 | `/drg-ops/cockpit` & `GET /api/drg/analytics/cockpit`：深蓝大屏驾驶舱展示全院核心 KPI、月度结余与高低倍率趋势、科室结余分布、病例类型饼图、药/耗/检/医占比趋势、资源效率同比、CMI 同比趋势与自定义 RW 区间下钻，全部图表支持全屏放大与 PNG 下载 | **通过** |
| 9 | DRG运营分析 | 科室综合分析 | `/drg-ops/departments` & `/api/drg/analytics/departments`：支持出院科室（10 个）/管理科室（5 大中心）维度切换、多主题与列字段快捷筛选、目标/标杆对比、科室主页下钻及整表/单科病例 Excel 导出 | **通过** |
| 10 | DRG运营分析 | 病组综合分析 | `/drg-ops/drg-groups` & `/api/drg/analytics/drg-groups`：支持外科/操作/内科组分类筛选、列字段快捷筛选、实际 vs 标杆费用图，进入病组主页可对比跨科室/医疗组/医生指标并导出同病组病例 | **通过** |
| 11 | DRG运营分析 | 医疗组综合分析 | `/drg-ops/med-groups` Tab 1 & `/api/drg/analytics/med-groups`：展示 18 个医疗组盈亏排行，进入医疗组主页查看组内医生、病组分布、病例明细并导出 Excel | **通过** |
| 12 | DRG运营分析 | 医生综合对比分析 | `/drg-ops/med-groups` Tab 2 & `/api/drg/analytics/doctors`：支持按科室筛选医生盈亏排行、CMI、例均费用与药耗占比，图宽全宽展示正常 | **通过** |
| 13 | DRG运营分析 | 专题分析 | `/drg-ops/topics` 4 大专题页签：费用分摊（出院 vs 产生科室跨科分摊）、病例性质（统筹区 + 医保类型双表双图）、学科覆盖度（MDC 覆盖矩阵）、学科能力（科室/病组四象限矩阵切换）全部通过 | **通过** |
| 14 | DRG运营分析 | 综合查询与下载 | `/drg-ops/query` 2 页签：支持科室/病例类型/险种/DRG/起止日期/关键词多维查询与按条件导出病例 Excel；提供 15 项 DRG 标准指标集自定义勾选、模板保存删除与按选导出 | **通过** |
| 15 | 医保结算管理 | 结算导入管理 | `/drg-ops/settlement` 导入页签：支持模板下载、Excel/XML/CSV 解析导入与点费/费率设置，自动检出格式/匹配异常行并支持单条在线手动修正入库 | **通过** |
| 16 | 医保结算管理 | 结算核对 | `/drg-ops/settlement` 核对/申诉页签：展示院内测算与局端结算差异核对，支持医生填写申诉资料与附件上传，医保办审核确认闭环 | **通过** |

### 模块二：病案首页质控系统（序号 17–32，16/16 通过）

| 序号 | 一级功能 | 二级功能 | 实测页面路由 / 核心接口与验证证据 | 测试结论 |
| :---: | :--- | :--- | :--- | :---: |
| 17 | 第三方嵌入 | 医生端实时质控 | `/emr-qc/embed`（医生端模式）& `GET /api/emr-qc/embed/doctor/:caseId`：实时展示预测分组、质控问题列表，支持查看质控批注并在线回复 | **通过** |
| 18 | 第三方嵌入 | 病案端实时质控 | `/emr-qc/embed`（病案端模式）& `GET /api/emr-qc/embed/coder/:caseId`：在实时质控与批注基础上，清晰高亮展示病案编目与临床出院诊断不一致对比，支持调整主诊/主手模拟分组 | **通过** |
| 19 | 首页问题检测 | 首页问题检测 | `/emr-qc/issues` & `GET /api/emr-qc/issues`：按重点/一般问题分类展示分布统计与触发规则柱状图，支持病例详情与模拟质控分组弹窗及快捷批注发送 | **通过** |
| 20 | 风险病例核查 | 风险病例核查 | `/emr-qc/risk-cases` & `GET /api/emr-qc/risk-cases`：自动归集疑似入错组、编码前后分组不一致、无分组三类风险病例及全院占比，支持打开详情模拟调整分组及批注 | **通过** |
| 21 | 病例抽样互查 | 病例抽样设置 | `/emr-qc/sampling` & `POST /api/emr-qc/sampling/tasks`：弹窗支持设置起止时间、抽取条件（全量/重点问题/异常倍率）、抽样数量与多选质控人员随机分配 | **通过** |
| 22 | 病例抽样互查 | 核查任务跟踪 | `/emr-qc/sampling` 任务明细抽屉 & `PUT /api/emr-qc/sampling/items/:id`：实时进度条展示核查进展，支持逐病例提交通过/标记问题及互查评分 | **通过** |
| 23 | 统计分析 | 病案首页质量分析 | `/emr-qc/stats` Tab 1 & `GET /api/emr-qc/stats/homepage-quality`：支持起止时间与质控规则筛选、科室合格率与月度趋势双图、点击科室下钻问题病例弹窗及 Excel 导出 | **通过** |
| 24 | 统计分析 | 医生首页质量分析 | `/emr-qc/stats` Tab 2 & `GET /api/emr-qc/stats/doctor-quality`：支持按科室筛选医生首页合格率与问题项次组合图、明细表及 Excel 导出 | **通过** |
| 25 | 统计分析 | 病案工作量分析 | `/emr-qc/stats` Tab 3 & `POST /api/emr-qc/stats/workload/manual`：汇总自动批注/互查工作量，并支持按月人工录入编目/质控病案数与工时 | **通过** |
| 26 | 统计分析 | 病案分组数据分析 | `/emr-qc/stats` Tab 4 & `GET /api/emr-qc/stats/grouping-change`：量化展示编码前后分组不一致病例明细、编码前后总点数对比及结余净增长额 | **通过** |
| 27 | 系统设置 | 病案质控规则 | `/emr-qc/settings` Tab 1：区分在院电子病历首页、出院电子病历首页、病案首页三场景管理规则，支持新增、单项开关与批量启用/停用 | **通过** |
| 28 | 系统设置 | 批注设置 | `/emr-qc/settings` Tab 2：支持维护预置常见批注模板（增/删），填写批注时可一键下拉套用 | **通过** |
| 29 | 系统设置 | 质检结果排序设置 | `/emr-qc/settings` Tab 3 & `PUT /api/emr-qc/settings/rule-sort`：支持自定义规则类型排序并持久化，质控引擎按配置排序输出（回归修复 BUG-API-01） | **通过** |
| 30 | 系统设置 | 问题病案分级设置 | `/emr-qc/settings` Tab 4 & `PUT /api/emr-qc/settings/issue-grading`：支持按问题对入组影响或自定义规则分类设置重点/一般/提示三级分级 | **通过** |
| 31 | 系统设置 | 个性化设置 | `/emr-qc/settings` Tab 5 & `PUT /api/emr-qc/settings/personalization`：支持配置第三方嵌入实时质控页是否展示结余、RW、临床差异等内容 | **通过** |
| 32 | 同屏质控 | 病案端/结算清单质控 | `/emr-qc/dual-screen` & `/api/emr-qc/dual-screen/:caseId`：左右 50%/50% 同屏对比病案首页与结算清单及两套质控结果，支持两边主次诊断/主手编辑、病案模拟、清单保存、更多组合一键选用及通过/退回/撤销 | **通过** |

### 模块三：医保结算清单质控系统（序号 33–51，19/19 通过）

| 序号 | 一级功能 | 二级功能 | 实测页面路由 / 核心接口与验证证据 | 测试结论 |
| :---: | :--- | :--- | :--- | :---: |
| 33 | 清单生成 | 自动生成 | `/setl-qc/audit` & `POST /api/setl-qc/generate`：自动抓取住院及血液透析（`is_hemodialysis=1`）患者数据生成待审核清单并触发全量质检 | **通过** |
| 34 | 清单审核 | 清单详情 | `/setl-qc/audit` 详情抽屉 & `GET /api/setl-qc/lists/:id`：展示患者、病案号、医师、入组、预计结余、固化版本、费用占比环图（回归修复 BUG-UI-01）及规则质检结果 | **通过** |
| 35 | 清单审核 | 模拟分组/模拟质控 | `/setl-qc/audit` 抽屉 Tab 2 & `POST /api/setl-qc/lists/:id/simulate`：支持调整清单诊断手术模拟入组，并同步测算切换多地区结算方式 | **通过** |
| 36 | 清单审核 | 自定义分类 | `/setl-qc/audit` 筛选栏：支持已读/未读、31 天再入院（详情展示上次关联病例）、疑问病例、与病案不一致、血透清单筛选及自定义分页条数 `[5,10,15,30,50]` | **通过** |
| 37 | 清单审核 | 待审核清单 | `/setl-qc/audit` 待审核箱：支持编辑保存、审核通过并自动固化快照流转下一节点、弹窗选择目标节点（节点 1/2）退回、按规则自动审核与导出 | **通过** |
| 38 | 清单审核 | 审核通过清单 | `/setl-qc/audit` 审核通过箱：支持查看已通过清单、多选批量勾选撤销重审及导出 Excel | **通过** |
| 39 | 清单审核 | 审核退回清单 | `/setl-qc/audit` 审核退回箱：支持查看被退回清单、调整内容后一键重新发起审核及导出 | **通过** |
| 40 | 清单审核 | 超时未审核清单 | `/setl-qc/audit` 超时箱：汇总超 SLA 时限未审核清单，支持直接编辑审核或退回并导出 | **通过** |
| 41 | 清单审核 | 质控规则 | 详情抽屉实时展示完整性、逻辑性、过度编码及诊断手术匹配性大数据规则校验结果 | **通过** |
| 42 | 清单审核 | 更多组合 | `/setl-qc/audit` 抽屉 Tab 3：展示多策略优选组合参考、新增“自定义组合配置测算”实时调用 `POST .../custom-combo`，并自动提醒及标记疑似手术缺漏 | **通过** |
| 43 | 消息中心 | 批注提醒 | `/setl-qc/messages` & `/api/setl-qc/messages`：展示整改批注列表，支持选择接受/拒绝并填写理由，支持直达对应病例清单详情 | **通过** |
| 44 | 统计分析 | 清单任务总览 | `/setl-qc/stats` Tab 1：可视化展示清单生成→待审→通过固化→归档→上报全流程进度、月/日审核目标达成率与异常待处理数 | **通过** |
| 45 | 统计分析 | 清单质量分析 | `/setl-qc/stats` Tab 2：按问题分类与科室可视化呈现质控分布与趋势，支持下钻问题病例及 Excel 导出（回归修复图表全宽） | **通过** |
| 46 | 统计分析 | 清单成就分析 | `/setl-qc/stats` Tab 3：统计清单调整类型分布、调整前后 RW 与结余净增额可视化对比（回归修复图表全宽） | **通过** |
| 47 | 清单归档 | 清单归档 | `/setl-qc/archives` & `/api/setl-qc/archives`：支持清单批量电子化归档保存与单份 PDF 一键下载（校验 `%PDF` 头通过） | **通过** |
| 48 | 系统设置 | 角色菜单管理 | `/system/roles` & `/api/auth/roles`、`/api/auth/menus`：50%/50% 分栏实现 RBAC 角色授权树与独立菜单增删改查管理 | **通过** |
| 49 | 系统设置 | 用户管理 | `/system/users` & `/api/auth/users`：支持用户查询、新增、角色分配、密码重置、启停与注销全生命周期管理 | **通过** |
| 50 | 系统设置 | 医保结算清单质控规则 | `/setl-qc/settings` Tab 1：按专家知识库、支付专项、费用专项、提示规则四类分类维护，支持单项与批量启停 | **通过** |
| 51 | 系统设置 | 清单流程设置 | `/setl-qc/settings` Tab 2：支持自定义多节点角色/审核人/审核类型/时限/超时处理策略，并支持弹窗新增自定义自动审核校验条件 | **通过** |

### 模块四：医保结算清单上报接口及上传服务（序号 52–68，17/17 通过）

| 序号 | 一级功能 | 二级功能 | 实测页面路由 / 核心接口与验证证据 | 测试结论 |
| :---: | :--- | :--- | :--- | :---: |
| 52 | 医保上报管理 | 清单上传可视化界面 | `/setl-upload/manage`：顶部 4 项状态 KPI（待上传/已上报/失败/已撤销）与可视化上传管理列表完整呈现 | **通过** |
| 53 | 医保上报管理 | 清单搜索 | `/setl-upload/manage`：提供院区、状态、姓名、住院号、病案号、医生、主诊断、主手术及综合关键词独立多维检索 | **通过** |
| 54 | 医保上报管理 | 上报方式 | 支持单条手动上报、失败清单“失败重报”、多选“批量一键上报”以及定时自动上报策略配置与立即触发 | **通过** |
| 55 | 医保上报管理 | 批量退回 | 勾选未上传清单点击“批量退回审核”，通过弹窗指定退回目标审核节点（节点 1/2）及原因执行退回 | **通过** |
| 56 | 医保上报管理 | 撤销重报 | 对已上报清单点击“撤销重报”，联动调用局端 4102 状态撤销并自动重新发起 4101A 上报 | **通过** |
| 57 | 医保上报管理 | 上报日志 | `/setl-upload/manage` 日志页签：完整记录每次上报时间、院区、接口类型、方式、成败状态、回执流水号及接口返回报文 | **通过** |
| 58 | 医保上报管理 | 上报统计 | `/setl-upload/manage` 统计页签：按自定义时间范围展示双院区上报完成柱状图与已上报 TOP 主诊断统计图/表（回归修复全宽） | **通过** |
| 59 | 医保上报管理 | 清单预览与导出 | 点击行操作“PDF默认 / PDF紧凑”弹窗支持结构化清单预览与 PDF 嵌入预览切换，并支持默认模板 & 紧凑模板双版 PDF 下载（校验 `%PDF` 头均有效） | **通过** |
| 60 | 医保结算清单上报接口 | 身份验证对接 | `/setl-upload/gateway` & `POST /api/setl-upload/gateway/sign-in`：支持国密 SM2/SM4 加密签到并回写杨浦/嘉定独立签到令牌 `NHSA_YANGPU...` | **通过** |
| 61 | 医保结算清单上报接口 | 信息上传接口 | `POST /api/setl-upload/gateway/upload`（4101A）：实时调用局端上传并返回交易流水号与完整 JSON 应答报文 | **通过** |
| 62 | 医保结算清单上报接口 | 状态修改接口 | `POST /api/setl-upload/gateway/update-status`（4102）：支持修改/撤销已提交清单局端状态 | **通过** |
| 63 | 医保结算清单上报接口 | 信息查询接口 | `POST /api/setl-upload/gateway/query`（4103）：实时查询局端接收审核结果与流水号回执 | **通过** |
| 64 | 医保结算清单上报接口 | 多院区上报配置 | `/setl-upload/gateway`：预置杨浦院区（`H31011000018` / `310110`）与嘉定院区（`H31011400026` / `310114`）独立参数编辑，并支持“+ 新增院区上报配置” | **通过** |
| 65 | 医保结算清单上报服务 | 全流程上传服务 | `/setl-upload/service`：实时监控出院后 10 日上传时限 SLA、全院上报成功率、失败数及工单闭环概览 | **通过** |
| 66 | 医保结算清单上报服务 | 问题自动识别与任务分派 | 上传失败自动识别原因并生成运维工单分派至驻场服务工程师，同时支持“+ 手动分派异常排查工单”、进度跟进与工程师转派 | **通过** |
| 67 | 医保结算清单上报服务 | 重新生成与上传服务 | 弹窗支持针对“自费转医保 / 医保反交易 / 跨月冲销”三大非技术场景重新生成固化清单版本并自动重传 | **通过** |
| 68 | 医保结算清单上报服务 | 失败清单处理服务 | 支持单条工单“补传并闭环”及“一键修复并补传全部失败清单”，自动补全缺失分组后补传成功 | **通过** |

### 模块五：医保智能审核管理（序号 69–95，27/27 通过）

| 序号 | 一级功能 | 二级功能 | 实测页面路由 / 核心接口与验证证据 | 测试结论 |
| :---: | :--- | :--- | :--- | :---: |
| 69 | 实时审核 | 医生开医嘱实时审核 | `/smart-audit/realtime` & `POST /api/smart-audit/realtime/check`：支持门诊处方、住院医嘱场景与单项目/保存联合两阶段触发，实时返回红/黄/绿三色违规原因 | **通过** |
| 70 | 实时审核 | 前置拦截 | 触发红灯强制拦截规则（如男性开具妇科项目）时，`canProceed=false`，前端明确阻断保存提交并高亮红灯拦截提示 | **通过** |
| 71 | 实时审核 | 审核备案 | 触发黄灯涉嫌违规时支持医生填写临床合理性说明提交备案放行（`POST .../record-override`），写入审计记录 | **通过** |
| 72 | 实时审核 | 护士执行医嘱实时审核 | 支持切换 `nurse_exec` 护士执行收费场景独立执行对应启用规则（如护理分解收费校验） | **通过** |
| 73 | 实时审核 | 出院或办理预出院审核 | 支持切换 `pre_discharge` 场景一键核查全住院期累计违规数量、违规原因、开单科室与计费时间 | **通过** |
| 74 | 实时审核 | 支付监管一体化 | 实时审核同步运行 DRG 预分组引擎，同屏输出监管合规告警与 DRG 病组（如 `HB15`）/RW/预计结余预测结果 | **通过** |
| 75 | 预警与审核 | 在院预警审核 | `/smart-audit/warnings` Tab 1：支持按预警级别、科室、医生、规则编码、起止日期及关键词多维筛查、30 秒自动刷新开关，以及限定项目医保/自费切换自动生成自费知情同意单号 `ZFZQ...` | **通过** |
| 76 | 预警与审核 | 事后违规审核 | `/smart-audit/warnings` Tab 2：按违规原因汇总展示疑点与扣款，支持勾选筛选“联合判断 / 多项目关联违规”明细及直接添加扣款 | **通过** |
| 77 | 预警与审核 | 人工审核 | 顶部与行操作均支持“人工审核新增手动扣款”（`POST /api/smart-audit/manual-deduction`），即时记入扣款台账与审计日志 | **通过** |
| 78 | 违规申诉反馈 | 违规单导入 | `/smart-audit/appeals`：支持下载导入模板及按“省本级 / 省异地 / 市本级”导入违规单，异常失败行支持在线手动修正 | **通过** |
| 79 | 违规申诉反馈 | 人工录入 | 支持弹窗人工录入医保局下发的纸质扣款单据（`POST /api/smart-audit/bills/manual`） | **通过** |
| 80 | 违规申诉反馈 | 违规申诉管理 | 支持医保办筛选违规单并批量分发至对应临床科室及医生工作站跟踪处理 | **通过** |
| 81 | 违规申诉反馈 | 申诉材料生成 | 调用 `GET /api/smart-audit/appeals/assist/:billId` 自动生成申诉重点、建议、材料清单及文书草稿，支持上传图片/Word 佐证附件 | **通过** |
| 82 | 违规申诉反馈 | 申诉材料审核及上传 | 支持医保办在线审阅、调整医生申诉内容、做出免扣/驳回裁定，并支持下载已上传申诉附件 | **通过** |
| 83 | 违规申诉反馈 | 扣款管理 | `/smart-audit/appeals` 扣款管理页签：汇总展示违规单确认扣款总额与人工/事后审核扣款总额及双维度扣款明细表 | **通过** |
| 84 | 统计分析 | 依从性分析 | `/smart-audit/stats` Tab 1：支持起止时间、门诊/住院切换、按科室/规则/场景维度分析触发次数与临床依从率并联动刷新下方违规明细 | **通过** |
| 85 | 统计分析 | 科室违规分析 | `/smart-audit/stats` Tab 2：主维度临床科室点击联动右侧按项目/医生/病组二级分析及下方科室违规明细，支持按金额/次数排序 | **通过** |
| 86 | 统计分析 | 项目违规分析 | `/smart-audit/stats` Tab 3：主维度医院项目点击联动右侧按科室/病组二级分析及下方项目违规明细 | **通过** |
| 87 | 统计分析 | 违规单统计分析 | `/smart-audit/stats` Tab 4：展示导入违规单总数、疑点/扣款总额及趋势图（回归修复全宽），支持按科室/规则/医生/来源四维切换汇总 | **通过** |
| 88 | 统计分析 | 病组（种）违规分析 | `/smart-audit/stats` Tab 5：主维度住院 DRG 病组点击联动按科室/项目二级维度及下方病组违规明细 | **通过** |
| 89 | 综合管理 | 规则管理 | `/smart-audit/rules`：紫蓝渐变分栏管理全部审核规则，支持多条件筛选、科室/医生白名单（API 实测白名单科室 `D09` 成功豁免红灯拦截）、门诊/住院/护士/强制拦截独立开关、自定义新增、批量启停及按日期/关键词检索操作留痕日志 | **通过** |
| 90 | 自查自纠 | 知识库 | `/smart-audit/self-check` Tab 1：支持政策文件列表查看、新增入库、全文阅览及一键将政策条款转化为可执行审核规则 | **通过** |
| 91 | 自查自纠 | 方案配置 | `/smart-audit/self-check` Tab 2：支持弹窗自定义配置方案名称、核查数据起止区间、关联政策、科室范围及自动化扫描执行 | **通过** |
| 92 | 自查自纠 | 违规数据下载 | 支持查看全量自查检出疑点并一键下载合规 Excel 文件（`GET .../results/export`，验证 `PK` 文件头有效） | **通过** |
| 93 | 自查自纠 | 违规数据统计分析 | `/smart-audit/self-check` Tab 4：展示按飞检领域与临床科室检出金额双图（回归修复全宽），支持一键下载中文字体 PDF 统计分析报告 | **通过** |
| 94 | 自查自纠 | 违规数据申诉反馈 | `/smart-audit/self-check` Tab 3：支持多选疑点分配至临床医生 HIS 工作站并接收临床医生在线整改反馈 | **通过** |
| 95 | 自查自纠 | 飞检共享库 | `/smart-audit/self-check` Tab 5：完整覆盖国家医保局六大飞检重点领域（**骨科、血液净化、心血管内科、检查、检验、康复理疗**）各省市政策规则，支持一键纳入“医院自查自纠”或“日常基金监管” | **通过** |

---

## 五、最终测试结论与正式送测部署建议

### 5.1 最终确认结论

经两轮严格的功能对标审查、自动化全量接口回归及实机浏览器端到端验证，《疾病诊断相关分组（DRG）支付管理系统 V1.0》在**功能完整性、数据计算一致性、万达 6001 接口契约兼容性、RBAC 权限隔离、离线内网运行安全性、以及图表与交互稳定性**等方面均满足采购合同及《03测试指标》全部 95 项要求，**测试结论：合格（建议正式提交第三方软件确认测试）**。

### 5.2 快速启动与正式环境部署指引

- **Windows 本地演示启动**：双击 [start-windows.bat](file:///c:/Projects/yibao-drgs/drg-system/deploy/start-windows.bat) 或在 `drg-system/backend` 下执行 `npm start`，浏览器访问 `http://127.0.0.1:3081`，使用 `drg_test` / `WsWonders.300168` 登录。
- **Linux / 医院双机正式测试环境部署**：
  1. 在数据库服务器 `172.17.219.65`（MySQL 8.4.5）导入 [init-mysql.sql](file:///c:/Projects/yibao-drgs/drg-system/database/init-mysql.sql) 并设置 `.env` 中 `DB_TYPE=mysql`；
  2. 在应用服务器 `172.17.219.66` 运行后端服务与 [nginx-drg-9081.conf](file:///c:/Projects/yibao-drgs/drg-system/deploy/nginx-drg-9081.conf)（HTTPS `9081` 端口反代）或使用 [deploy-linux.sh](file:///c:/Projects/yibao-drgs/drg-system/deploy/deploy-linux.sh) / [docker-compose.yml](file:///c:/Projects/yibao-drgs/drg-system/deploy/docker-compose.yml)；
  3. 详细 95 项现场演示话术与操作路径可随时查阅 [ACCEPTANCE_GUIDE.md](file:///c:/Projects/yibao-drgs/drg-system/docs/ACCEPTANCE_GUIDE.md)。
