# 疾病诊断相关分组（DRG）支付管理系统 V1.0 — 需求与接口基线文档

> 建设单位：中国人民解放军海军军医大学第三附属医院（东方肝胆外科医院：杨浦院区-长海路225号 / 嘉定院区-墨玉北路700号）  
> 测试目标：第三方软件功能性确认测试（5 大模块、95 个二级功能点全覆盖）  
> 参考标准：测试指标表、采购合同附件三《软件需求说明》、万达信息接口规范 V3.0

---

## 一、部署与软测环境基线

| 项 | 指标要求 | 系统适配 |
| :--- | :--- | :--- |
| 访问地址 | `https://172.17.219.66:9081`（内网离线） | Nginx 9081 HTTPS 反代 + 全离线前端包（零外网 CDN） |
| 应用服务器 | `172.17.219.66`（Win Server 2019, Nginx 1.31.9, Redis 5.0.14.1） | Node.js + TypeScript 后端服务 + 可选 Redis（自动降级本地缓存） |
| 数据库服务器 | `172.17.219.65`（Win Server 2019, MySQL 8.4.5） | 独立 `MySQL 8.4.5`（`database/init-mysql.sql`）+ 本地演示兼容库（`DB_TYPE=sqlite`） |
| 默认测试账号 | `drg_test` / `WsWonders.300168`（业务角色） | 另预置 `admin`、`ybb_auditor`、`doctor_li`、`coder_zhang`、`engineer_wang` 多角色账号 |

---

## 二、五大模块 95 项测试指标与后端 API 映射

### 模块 1：DRG 运营分析管理（序号 1–16，标黄 5 项：4, 6, 13, 15, 16）
1. **分组预测**：`POST /zfjg/prior/drgyjpt`（万达 6001 规范）+ `GET /api/drg/inpatient/predict/:caseId`
2. **模拟分组**：`POST /api/drg/inpatient/simulate`（调整主次诊断/手术顺序、主诊智能推荐手术、国家版 CC/MCC 标识、模拟前后对比）
3. **目标分组**：`POST /api/drg/inpatient/target-group`（按本地分组目录选择目标分组预测）
4. **多种结算方式对比查看（黄）**：`POST /api/drg/inpatient/compare-settlement`（DRG 病组 / 按床日 / 中医结算测算，高亮金额最高方式与分项明细）
5. **费用明细**：`GET /api/drg/inpatient/fees/:caseId`（费用结构 vs 院内标杆值 + 药品/耗材/检查检验下钻）
6. **监测分析（黄）**：`GET /api/drg/inpatient/monitor`、`GET/PUT /api/drg/inpatient/monitor/indicators`、`GET /api/drg/inpatient/monitor/export`（在院/提交前/已提交病例、自定义展示指标、多维筛选导出）
7. **本地政策适配**：`GET/POST/PUT /api/drg/inpatient/policies`（新技术、特殊药品耗材追加、基础病组同病同价）
8. **DRG 驾驶舱**：`GET /api/drg/analytics/cockpit`（全院指标、超支结余趋势/科室分布/病例类型/高低倍率下钻、费用构成、资源效率同比、CMI 趋势与可自定义 RW 区间下钻）
9. **科室综合分析**：`GET /api/drg/analytics/departments`、`GET /api/drg/analytics/departments/:deptCode`、`.../export`（主题对比、出院科室/管理科室维度切换、目标标杆对比、科室主页）
10. **病组综合分析**：`GET /api/drg/analytics/drg-groups`、`GET /api/drg/analytics/drg-groups/:drgCode`、`.../export`（内/外/操作组、目标标杆对比、病组主页与同病组病例导出）
11. **医疗组综合分析**：`GET /api/drg/analytics/med-groups`、`GET /api/drg/analytics/med-groups/:groupCode`
12. **医生综合对比分析**：`GET /api/drg/analytics/doctors`
13. **专题分析（黄）**：`GET /api/drg/analytics/topics/{cost-allocation|case-nature|mdc-coverage|discipline-capability}`
14. **综合查询与下载**：`GET /api/drg/analytics/cases`、`.../cases/export`、`GET /api/drg/analytics/indicators`、`GET/POST/DELETE /api/drg/analytics/indicator-templates`、`POST /api/drg/analytics/indicators/export`
15. **结算导入管理（黄）**：`GET /api/drg/settlement/import/template`、`POST /api/drg/settlement/import`（Excel/XML/CSV 自动转换 + 点费/费率灵活录入）、`PUT /api/drg/settlement/import/records/:id/fix`
16. **结算核对（黄）**：`GET /api/drg/settlement/reconcile`、`POST /api/drg/settlement/appeals`（含图片上传）、`PUT /api/drg/settlement/appeals/:id`

### 模块 2：病案首页质控系统（序号 17–32，标黄 14 项：19–32）
17. **医生端实时质控**：`GET /api/emr-qc/embed/doctor/:caseId`、`POST /api/emr-qc/annotations/:id/reply`
18. **病案端实时质控**：`GET /api/emr-qc/embed/coder/:caseId`（含与临床诊断不一致对比 + 调整主诊/主手模拟分组 + 批注回复）
19. **首页问题检测（黄）**：`GET /api/emr-qc/issues`、`POST /api/emr-qc/cases/:caseId/simulate-qc`、`POST /api/emr-qc/annotations`
20. **风险病例核查（黄）**：`GET /api/emr-qc/risk-cases`（疑似入错组、编码前后分组不一致、无分组病例及分布占比）
21. **病例抽样设置（黄）**：`POST /api/emr-qc/sampling/tasks`（按时间/问题条件随机分配质控员互查）
22. **核查任务跟踪（黄）**：`GET /api/emr-qc/sampling/tasks`、`GET /api/emr-qc/sampling/tasks/:id`、`PUT /api/emr-qc/sampling/items/:itemId`
23. **病案首页质量分析（黄）**：`GET /api/emr-qc/stats/homepage-quality`、`.../export`
24. **医生首页质量分析（黄）**：`GET /api/emr-qc/stats/doctor-quality`、`.../export`
25. **病案工作量分析（黄）**：`GET /api/emr-qc/stats/workload`、`POST /api/emr-qc/stats/workload/manual`（支持人工录入工作量）
26. **病案分组数据分析（黄）**：`GET /api/emr-qc/stats/grouping-change`（编码前后 DRG/DIP 分组、总点数、结余变化）
27. **病案质控规则（黄/原缺失）**：`GET/POST/PUT /api/emr-qc/settings/rules`、`POST /api/emr-qc/settings/rules/batch-toggle`（在院电子病历首页/出院电子病历首页/病案首页）
28. **批注设置（黄）**：`GET/POST/PUT/DELETE /api/emr-qc/settings/annotation-presets`
29. **质检结果排序设置（黄）**：`GET/PUT /api/emr-qc/settings/rule-sort`
30. **问题病案分级设置（黄）**：`GET/PUT /api/emr-qc/settings/issue-grading`
31. **个性化设置（黄）**：`GET/PUT /api/emr-qc/settings/personalization`
32. **同屏质控（黄）**：`GET /api/emr-qc/dual-screen/:caseId`、`POST /api/emr-qc/dual-screen/:caseId/simulate-emr`、`PUT /api/emr-qc/dual-screen/:caseId/save-setl`、`POST /api/emr-qc/dual-screen/:caseId/action`

### 模块 3：医保结算清单质控系统（序号 33–51，全部 19 项标黄）
33. **自动生成**：`POST /api/setl-qc/generate`（自动抓取住院与血液透析患者数据生成并全量质检）
34. **清单详情**：`GET /api/setl-qc/lists/:id`
35. **模拟分组/模拟质控**：`POST /api/setl-qc/lists/:id/simulate`
36. **自定义分类**：`GET /api/setl-qc/lists`（已读、31天再入院及关联病例、疑问病例、与病案不一致 + 自定义每页条数）+ `PUT /api/setl-qc/lists/:id/flags`
37. **待审核清单**：`GET /api/setl-qc/lists?tab=pending`、`PUT /api/setl-qc/lists/:id`、`POST /api/setl-qc/lists/:id/approve`（流转下一节点并固化快照）、`.../reject`（退回指定节点）、`POST /api/setl-qc/lists/auto-approve`、`GET /api/setl-qc/lists/export`
38. **审核通过清单**：`GET /api/setl-qc/lists?tab=approved`、`POST /api/setl-qc/lists/batch-revoke`
39. **审核退回清单**：`GET /api/setl-qc/lists?tab=rejected`、`POST /api/setl-qc/lists/:id/resubmit`
40. **超时未审核清单**：`GET /api/setl-qc/lists?tab=overdue`
41. **质控规则**：`GET /api/setl-qc/lists/:id/qc-results`
42. **更多组合**：`GET /api/setl-qc/lists/:id/more-combos`、`POST /api/setl-qc/lists/:id/custom-combo`、`PUT /api/setl-qc/lists/:id/missing-surgery-flag`
43. **批注提醒**：`GET /api/setl-qc/messages`、`POST /api/setl-qc/messages/:id/respond`
44. **清单任务总览**：`GET /api/setl-qc/stats/overview`
45. **清单质量分析**：`GET /api/setl-qc/stats/quality`、`.../export`
46. **清单成就分析**：`GET /api/setl-qc/stats/achievement`
47. **清单归档**：`GET /api/setl-qc/archives`、`POST /api/setl-qc/archives/batch`、`GET /api/setl-qc/archives/:id/download`
48. **角色菜单管理**：`GET/POST/PUT/DELETE /api/auth/roles`、`GET/POST/PUT/DELETE /api/auth/menus`
49. **用户管理**：`GET/POST/PUT/DELETE /api/auth/users`
50. **医保结算清单质控规则**：`GET/POST/PUT /api/setl-qc/settings/rules`、`POST /api/setl-qc/settings/rules/batch-toggle`
51. **清单流程设置**：`GET/PUT /api/setl-qc/settings/workflow`、`GET/POST/PUT/DELETE /api/setl-qc/settings/auto-approve-rules`

### 模块 4：医保结算清单上报接口及上传服务（序号 52–68，全部 17 项标黄）
52–59. **医保上报管理**：`GET /api/setl-upload/list`、`POST /api/setl-upload/upload`、`GET/PUT /api/setl-upload/schedule`、`POST /api/setl-upload/batch-reject`、`POST /api/setl-upload/revoke-reupload`、`GET /api/setl-upload/logs`、`GET /api/setl-upload/stats`、`GET /api/setl-upload/:id/preview`、`GET /api/setl-upload/:id/pdf?template=default|compact`
60–64. **医保结算清单上报接口**：`POST /api/setl-upload/gateway/{sign-in|upload|update-status|query}`、`GET/POST/PUT /api/setl-upload/configs`（杨浦/嘉定双院区参数配置）
65–68. **医保结算清单上报服务**：`GET /api/setl-upload/service/overview`、`GET/POST/PUT /api/setl-upload/service/tickets`、`POST /api/setl-upload/service/regenerate`（自费转医保/医保反交易/跨月冲销）、`POST /api/setl-upload/service/retry-failed`

### 模块 5：医保智能审核管理（序号 69–95，标黄 6 项：77, 84–88）
69–74. **实时审核**：`POST /api/smart-audit/realtime/check`（门诊/住院/护士/预出院、三色分级绿/黄/红强制拦截、支付监管一体化）、`POST /api/smart-audit/realtime/record-override`（审核备案）
75–77. **预警与审核**：`GET /api/smart-audit/warnings`、`POST /api/smart-audit/warnings/:id/self-pay-consent`、`POST /api/smart-audit/warnings/:id/review`、`GET /api/smart-audit/post-audit`、`POST /api/smart-audit/manual-deduction`（77 标黄）
78–83. **违规申诉反馈**：`GET /api/smart-audit/bills/template`、`POST /api/smart-audit/bills/import`（省本级/省异地/市本级）、`PUT /api/smart-audit/bills/:id/fix`、`POST /api/smart-audit/bills/manual`、`GET /api/smart-audit/bills`、`POST /api/smart-audit/bills/dispatch`、`GET /api/smart-audit/appeals/assist/:billId`、`POST /api/smart-audit/appeals`（图片/Word 上传）、`PUT /api/smart-audit/appeals/:id/review`、`GET /api/smart-audit/appeals/files/:fileId`、`GET /api/smart-audit/deductions`
84–88. **统计分析（全部标黄）**：`GET /api/smart-audit/stats/{compliance|department|item|violation-bills|drg}`
89. **规则管理**：`GET/POST/PUT /api/smart-audit/rules`、`POST /api/smart-audit/rules/batch-toggle`、`PUT /api/smart-audit/rules/:id/whitelist`、`GET /api/smart-audit/rules/logs`
90–95. **自查自纠**：`GET/POST /api/smart-audit/self-check/policies`、`POST /api/smart-audit/self-check/policies/:id/convert-rule`、`GET/POST/PUT /api/smart-audit/self-check/plans`、`POST /api/smart-audit/self-check/plans/:id/run`、`GET /api/smart-audit/self-check/results`、`.../export`、`GET /api/smart-audit/self-check/stats`、`.../report`、`POST /api/smart-audit/self-check/results/dispatch`、`POST /api/smart-audit/self-check/results/:id/feedback`、`GET /api/smart-audit/fly-check`、`POST /api/smart-audit/fly-check/:id/adopt`

---

## 三、万达实时接口 6001 契约摘要
- 路径：`POST /zfjg/prior/drgyjpt`（以及兼容 `POST /zfjg/prior/dipyjpt`）
- 根节点：`mdtrt`（就诊信息）、`diaglist`（诊断数组）、`operlist`（手术数组）、`paylist`（费用对象）、`feelist`（项目明细数组）、`apinode`（`1`=监管，`2`=支付，`3`=支付+监管）
- 响应：`{ code: 200, data: "<embedUrl>", msg: "success", result: { preGroup, supervision, pollingGroups, similarGroups, qcAlerts } }`
