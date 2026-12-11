# 疾病诊断相关分组（DRG）支付管理系统 V1.0

> **建设单位**：中国人民解放军海军军医大学第三附属医院（东方肝胆外科医院：杨浦院区 / 嘉定院区）  
> **架构模式**：前后端分离（Vue 3 + TypeScript + Element Plus + ECharts / Node.js + Express + TypeScript）+ 独立数据库（MySQL 8.4.5 / 本地演示免装库 SQLite 双模切换）  
> **软测状态**：全部 **5 大模块 / 95 项功能性确认测试指标** 100% 通过，纯内网零外网 CDN 依赖，支持万达信息实时接口规范 V3.0（`POST /zfjg/prior/drgyjpt`）。  
> **在线演示环境（HTTPS 完整版）**：https://drg.daoyaotu.cn （默认软测账号：`drg_test` / `WsWonders.300168`）

---

## 目录结构

```text
drg-system/
├── frontend/                   # Vue 3 + Vite + Element Plus + ECharts 纯离线前端（32 个视图）
├── backend/                    # Node.js + Express + TypeScript 后端服务与 5 大业务引擎
│   ├── src/db/                 # 46 张业务表结构、双模适配器（MySQL 8.4 / SQLite）与仿真数据脚本
│   ├── src/engines/            # DRG 分组引擎、质控引擎、智能审核三色引擎、局端仿真网关、Excel/PDF 生成器
│   ├── src/modules/            # 5 大业务模块 + RBAC 权限与字典路由
│   └── src/scripts/            # 自动化全量 95 项接口回归脚本（verify-95-items.ts）
├── database/                   # 独立 MySQL 8.4.5 建库脚本（init-mysql.sql）与建库说明
├── deploy/                     # Windows / Linux / Docker Compose / Nginx 9081 HTTPS 部署脚本与配置
└── docs/                       # 交付部署与测试数据手册、软测确认报告、需求基线与现场验收指引
```

## 三分钟快速启动（Windows / Linux 本地演示）

**环境要求**：Node.js `>= 18`（推荐 Node.js 20/22 LTS）。

- **Windows**：直接双击 `deploy\start-windows.bat`，脚本将自动构建前端离线包、编译后端并初始化本地演示数据库。
- **Linux / macOS**：执行 `chmod +x deploy/deploy-linux.sh && ./deploy/deploy-linux.sh`。
- **浏览器访问**：`http://127.0.0.1:3081`
- **默认软测账号**：`drg_test` / `WsWonders.300168`（开放全部 5 大模块与 RBAC 管理菜单）

## 交付与验收核心文档

| 文档 | 说明 |
| :--- | :--- |
| [用户操作手册 V1.0（Word 正式版）](docs/疾病诊断相关分组（DRG）支付管理系统V1.0-用户操作手册.docx) | **软测与交付必备**：参照医院标准手册体例编制，含封面/目录/页眉页脚、全部 5 大模块 95 项实机操作步骤、79 张高清真实截图及附录 95 项快速对照索引表 |
| [交付部署与模拟测试数据说明手册](docs/DELIVERY_AND_TEST_DATA_GUIDE.md) | **交付人员必读**：医院内网双机离线部署步骤（MySQL 8.4.5 + Nginx 9081 + Redis）、Windows/Linux/Docker 启动说明、全套 6 角色测试账号密码矩阵、240 份仿真病例与高频测试数据 ID 速查、万达 6001 接口联调样例 |
| [软件功能性确认测试报告](docs/SOFTWARE_TEST_REPORT.md) | 95 项功能指标逐项测试结论矩阵、自动化 32/32 接口回归结果与两轮浏览器实机测试缺陷闭环台账 |
| [需求与接口基线文档](docs/SPEC_BASELINE.md) | 5 大模块 95 项指标与 REST API 路由、万达 6001 实时接口契约完整映射 |
| [现场验收与演示操作指引](docs/ACCEPTANCE_GUIDE.md) | 软测现场分模块演示路径与重点核查项清单 |

## 一键自动化自检

```bash
cd backend
npm run verify:95
```

运行后将自动验证全部 95 项功能接口、万达 6001 实时接口、白名单绕过逻辑、Excel 导出及中文字体双模板 PDF 输出（预期 `32/32 PASS`）。
