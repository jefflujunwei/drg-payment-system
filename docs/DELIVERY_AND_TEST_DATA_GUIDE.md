# 疾病诊断相关分组（DRG）支付管理系统 V1.0 — 交付部署与模拟测试数据说明手册

> **适用对象**：医院现场实施与交付工程师、第三方软件功能性确认测试配合人员  
> **系统名称**：疾病诊断相关分组（DRG）支付管理系统 V1.0  
> **适用单位**：中国人民解放军海军军医大学第三附属医院（东方肝胆外科医院：杨浦院区 / 嘉定院区）  
> **文档版本**：V1.0（已通过全部 95 项功能性确认测试）  
> **在线演示环境（HTTPS 完整版）**：https://drg.daoyaotu.cn （独立 MySQL 8.4 + Redis 5.0.14，默认软测账号：`drg_test` / `WsWonders.300168`）  
> **公开源码仓库**：https://github.com/jefflujunwei/drg-payment-system

---

## 一、部署方案总览

本系统采用**前后端分离 + 独立数据库**架构，前端产物为 100% 纯内网离线包（零外网 CDN 引用），后端支持通过 `.env` 一键切换 **独立 MySQL 8.4.5**（正式/软测环境）或 **本地独立 SQLite 文件库**（单机免装库演示环境）。

| 部署模式 | 适用场景 | 外部组件依赖 | 默认访问地址 |
| :--- | :--- | :--- | :--- |
| **方案 A：Windows 单机一键演示** | 笔记本/演示机快速验证、预演讲解 | 仅需 Node.js ≥ 18（免装 MySQL/Redis） | `http://127.0.0.1:3081` |
| **方案 B：医院内网双机离线部署（推荐软测）** | 匹配软测拓扑图（应用机 `172.17.219.66` + 数据库机 `172.17.219.65`） | Node.js ≥ 18、MySQL 8.4.5、Nginx 1.31.9（可选 Redis 5.0.14） | `https://172.17.219.66:9081` |
| **方案 C：Linux / Docker 容器化部署** | Linux 测试服务器或容器环境快速拉起 | Linux + Node.js ≥ 18，或 Docker + Docker Compose | `http://<服务器IP>:3081` |

---

## 二、具体部署操作步骤

### 方案 A：Windows 单机一键演示部署（3 分钟完成）

1. **准备环境**：安装 Node.js 20 LTS 或 22 LTS（Windows 安装包默认包含 `npm`），命令行执行 `node -v` 确认版本 `>= 18`。
2. **获取代码**：从 GitHub 克隆或解压项目至本地目录（如 `D:\drg-system\`）。
3. **一键构建并启动**：
   - 直接双击运行 `deploy\start-windows.bat`。
   - 脚本会自动检测并构建 `frontend\dist` 离线包、从 `backend\.env.example` 生成 `backend\.env`、编译 TypeScript 后端、初始化本地演示数据库 `backend\data\drg_local.db`，并在端口 `3081` 启动服务。
4. **访问验证**：打开 Chrome / Edge 浏览器访问 `http://127.0.0.1:3081`，使用账号 `drg_test` / 密码 `WsWonders.300168` 登录。

---

### 方案 B：医院内网双机离线部署（匹配软测正式拓扑）

> [!IMPORTANT]
> 医院内网测试环境通常**无法访问外网**，因此请交付人员先在**有外网的个人电脑（同为 Windows x64）**上完成依赖安装与前端构建，再将整个目录拷贝至内网服务器，即可 100% 离线运行。

#### 步骤 1：外网办公机准备离线交付包
在有外网的 Windows 电脑上依次执行：
```powershell
# 1. 构建前端纯离线静态包（产出 frontend\dist，零外网 CDN）
cd drg-system\frontend
npm install
npm run build

# 2. 安装后端依赖并编译 TypeScript（产出 backend\node_modules 与 backend\dist）
cd ..\backend
npm install
npm run build
```
将包含 `frontend\dist`、`backend\dist`、`backend\node_modules`、`database\`、`deploy\` 的整个 `drg-system` 文件夹打包拷贝进医院内网。

#### 步骤 2：数据库服务器初始化（`172.17.219.65`，MySQL 8.4.5）
1. 登录 MySQL 8.4.5 导入建库与 46 张表结构脚本 `database\init-mysql.sql`：
   ```sql
   SOURCE D:/drg-system/database/init-mysql.sql;
   ```
2. 创建应用专用数据库账号并授权（如已有账号可按实际替换）：
   ```sql
   CREATE USER IF NOT EXISTS 'drg_app'@'%' IDENTIFIED BY 'DrgMysql#2026';
   GRANT ALL PRIVILEGES ON drg_payment_sys.* TO 'drg_app'@'%';
   FLUSH PRIVILEGES;
   ```
3. 确认数据库服务器 Windows 防火墙已放行 TCP `3306` 端口供应用服务器 `172.17.219.66` 访问。

#### 步骤 3：应用服务器配置与灌入仿真数据（`172.17.219.66`，Win Server 2019）
1. 将离线交付包解压至如 `D:\drg-system\`，确认已安装离线版 Node.js 20/22 LTS。
2. 复制 `backend\.env.example` 为 `backend\.env`，按内网实际信息修改如下核心项：
   ```ini
   PORT=3081
   NODE_ENV=production
   PUBLIC_BASE_URL=https://172.17.219.66:9081

   # 切换为独立 MySQL 8.4.5
   DB_TYPE=mysql
   MYSQL_HOST=172.17.219.65
   MYSQL_PORT=3306
   MYSQL_USER=drg_app
   MYSQL_PASSWORD=DrgMysql#2026
   MYSQL_DATABASE=drg_payment_sys

   # 如已启动本机 Redis 5.0.14.1，设为 true；未启动保持 false 自动使用本地内存缓存
   REDIS_ENABLED=true
   REDIS_HOST=127.0.0.1
   REDIS_PORT=6379
   ```
3. **一次性灌入全量仿真演示数据至独立 MySQL 8.4.5**：
   ```powershell
   cd D:\drg-system\backend
   node dist/db/runSeed.js --force
   ```
   终端输出 `[Seed] Seeded full EHBH dual-campus DRG simulation dataset successfully.` 即表示 46 张表数据灌库成功。
4. **启动后端服务**：
   ```powershell
   cd D:\drg-system\backend
   node dist/index.js
   ```
   *(建议在生产/软测期间使用 Windows 计划任务、NSSM 或 PM2 将 `node D:\drg-system\backend\dist\index.js` 注册为常驻后台服务。)*

#### 步骤 4：配置 Nginx 1.31.9（HTTPS `9081` 端口反代）
参考仓库内的 `deploy/nginx-drg-9081.conf`，将 `root` 改为 Windows 实际路径（如 `D:/drg-system/frontend/dist;`），放入自签证书 `ssl/drg_server.crt` 与 `ssl/drg_server.key`，重载 Nginx 并放行防火墙 TCP `9081` 端口：
- 浏览器访问：`https://172.17.219.66:9081`
- 万达 6001 实时接口地址：`https://172.17.219.66:9081/zfjg/prior/drgyjpt`

---

### 方案 C：Linux 服务器 / Docker Compose 部署

- **Linux 原生部署**：
  ```bash
  chmod +x deploy/deploy-linux.sh
  ./deploy/deploy-linux.sh
  ```
  > [!NOTE]
  > **Linux 导出中文 PDF 字体说明**：Windows 服务器会自动调用 `C:\Windows\Fonts\simhei.ttf` 渲染中文结算清单 PDF；Linux 服务器请确保已安装中文字体（如 `apt install fonts-noto-cjk` 或 `yum install wqy-zenhei-fonts`），或者将 `simhei.ttf` 复制到 `backend/assets/fonts/simhei.ttf`。
- **Docker Compose 一键拉起（含 MySQL 8.4 + Redis 5.0.14 + Node 22）**：
  ```bash
  cd deploy
  docker compose up -d
  # 首次启动后向容器内 MySQL 灌入仿真数据：
  docker exec drg-backend node dist/db/runSeed.js --force
  ```

---

### 常用交付运维与排障命令

| 运维操作 | 执行命令（在 `drg-system/backend` 目录下） | 说明 |
| :--- | :--- | :--- |
| 重置全部演示数据（软测多轮演练后还原） | `node dist/db/runSeed.js --force`（或 `npm run db:seed:force`） | 清空演练修改，恢复 pristine 仿真数据 |
| 一键执行 95 项接口全量自检 | `node dist/scripts/verify-95-items.js`（或 `npm run verify:95`） | 预期输出 `32/32 PASS` |
| 排查 3081 端口占用（Windows） | `netstat -ano \| findstr :3081` | 查杀冲突进程或在 `.env` 修改 `PORT` |
| 检查后端健康状态 | 浏览器访问 `http://127.0.0.1:3081/api/health` | 返回 `{"status":"ok","version":"V1.0",...}` |

---

## 三、内置测试账号、角色与 RBAC 权限矩阵

系统已内置基于 RBAC 模型的 **6 套完整角色与测试账号**（均使用 `bcrypt` 加密存储，支持在「系统权限管理 → 用户管理 / 角色与菜单管理」在线增删改与实时切换权限）。

### 3.1 测试账号与密码清单

| 账号（Username） | 登录密码 | 显示姓名 | 绑定角色编码 | 角色名称 | 数据权限 | 绑定科室 / 医生 | 适用测试场景 |
| :--- | :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| **`drg_test`** | **`WsWonders.300168`** | 软测业务测试员 | `biz_role` | 业务角色（软测默认） | 全院 (`all`) | 肝外一科 (`D01`) | **软测主用账号**，开放全部 5 大模块与 RBAC 设置 |
| **`admin`** | **`Admin@2026`** | 信息科系统管理员 | `super_admin` | 系统超级管理员 | 全院 (`all`) | 全院 | 系统管理、新建用户/角色/菜单、审计日志核查 |
| **`ybb_auditor`** | **`Drg@2026`** | 医保办王主任 | `ybb_auditor` | 医保办审核员 | 全院 (`all`) | 医保办 | 结算对账申诉终审、清单复核、违规单分发/扣款、自查自纠 |
| **`coder_zhang`** | **`Drg@2026`** | 病案室张编码员 | `emr_coder` | 病案编码质控员 | 全院 (`all`) | 病案统计科 | 病案首页质控、风险病例、抽样互查、同屏质控、清单初审 |
| **`doctor_li`** | **`Drg@2026`** | 李明浩（肝外一科） | `clinician` | 临床医师 | 本科 (`dept`) | `D01` / `DR02` | 在院预分组、HIS/EMR 实时三色拦截、批注回复、临床申诉 |
| **`engineer_wang`** | **`Drg@2026`** | 万达驻场王工程师 | `upload_engineer` | 上报服务工程师 | 全院 (`all`) | 驻场运维 | 医保局 4 大接口联调、异常工单跟进、失败清单补传与跨月冲销 |

### 3.2 各角色可访问功能模块权限对照

| 功能模块（左侧一级菜单） | `drg_test` | `admin` | `ybb_auditor` | `coder_zhang` | `doctor_li` | `engineer_wang` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| 1. DRG 运营分析管理（9 个菜单） | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| 2. 病案首页质控系统（7 个菜单） | ✓ | ✓ | — | ✓ | ✓ | — |
| 3. 医保结算清单质控系统（5 个菜单） | ✓ | ✓ | ✓ | ✓ | — | ✓ |
| 4. 医保结算清单上报服务（3 个菜单） | ✓ | ✓ | ✓ | — | — | ✓ |
| 5. 医保智能审核管理（6 个菜单） | ✓ | ✓ | ✓ | — | ✓ | — |
| 6. 系统权限管理（用户管理、角色与菜单管理） | ✓ | ✓ | — | — | — | — |

> [!TIP]
> **软测演示 RBAC 权限隔离技巧**：先用 `drg_test` 或 `admin` 展示全部 6 大一级菜单，再切换登录 `doctor_li / Drg@2026`（仅显示 3 个临床相关模块）或 `engineer_wang / Drg@2026`（仅显示清单质控与上报服务），即可直观证明多角色菜单隔离与权限控制生效。

---

## 四、全量模拟测试数据清单与演示速查

系统初始化脚本采用**确定性伪随机种子**（`seed = 20261211`），在任何电脑或 MySQL 数据库上执行 `runSeed.js --force` 都会生成完全一致、跨模块勾稽严密（驾驶舱病例总数 = 各科室病例汇总 = 清单/费用明细可下钻溯源）的东方肝胆外科医院双院区仿真数据集。

### 4.1 院区与组织架构数据

- **双院区定点机构配置（匹配合同与模块 4 序号 64）**：
  - **杨浦院区**（`YANGPU`）：上海市杨浦区长海路 225 号，定点医疗机构编码 `H31011000018`，就医地医保区划 `310110`（上海市杨浦区）。
  - **嘉定院区**（`JIADING`）：上海市嘉定区墨玉北路 700 号，定点医疗机构编码 `H31011400026`，就医地医保区划 `310114`（上海市嘉定区）。
- **10 个临床出院科室 → 5 个管理科室片区（支持模块 1 序号 9 双维度切换）**：
  - `M01 肝胆外科中心`：`D01 肝外一科`、`D02 肝外二科`、`D03 胆道外科`
  - `M02 介入与微创中心`：`D04 微创介入科`
  - `M03 内科医学部`：`D05 消化内科`、`D06 肿瘤内科`、`D08 肾内科（血透中心）`、`D09 心血管内科`
  - `M04 综合外科部`：`D07 骨科`
  - `M05 急危重症部`：`D10 重症医学科（ICU）`
- **诊疗组与医生**：18 个临床医疗组（`G01A`–`G10A`）、36 名主诊医师（`DR01`–`DR36`）。

### 4.2 业务数据总量概览

| 数据类别 | 预置规模 | 覆盖功能点与数据特征 |
| :--- | :---: | :--- |
| 住院病例主表 (`case_record`) | **240 份** | **2026 年 180 份**（含在院 14 份、提交前 8 份、已提交 8 份、出院 150 份）+ **2025 年 60 份**（支撑驾驶舱同期同比趋势） |
| 病例费用明细 (`case_fee_item`) | **2,400+ 条** | 涵盖药品、耗材、检查检验、医疗服务、护理、中医饮片 6 大类，包含跨科室协诊开单记录（支撑专题分析「费用分摊」） |
| 国标字典与 DRG 目录 | **全套** | ICD-10 诊断（含国家版 `MCC`/`CC`/`NONE` 标识与互斥码）、ICD-9 手术操作（含主诊关联推荐）、CHS-DRG 2.0 病组目录、地方政策加成规则 |
| 医保结算清单 (`setl_list`) | **150 份** | 完整分布于待审核、审核通过、审核退回、超时未审核 4 大箱；涵盖血液透析清单、31 天再入院、与病案不一致、疑似漏手术及已上报/未上传/上传失败/已撤销状态 |
| 质控规则与批注/抽样 | **16 条规则** | 病案首页规则 8 条 + 结算清单规则 8 条；预置 14 条整改批注、1 个在查抽样任务 `CY20261201`（6 份病案）、3 条人工工作量记录 |
| 结算回盘与对账申诉 | **1 批次 / 10 条** | `SHYB-202611-01`（8 条成功 + 2 条异常 `SIR09`/`SIR10` 可演示在线修复 + 1 条已提交申诉 `SA01`） |
| 智能审核规则与预警 | **10 条规则 / 120 条预警** | 覆盖红/黄/绿三级提醒、门诊/住院/护士/预出院 4 场景、联合重复收费、自费知情同意单（`ZFZQ...`）与白名单 |
| 违规单与申诉/扣款 | **24 份违规单** | 批次 `VBBATCH202611`，覆盖省本级/省异地/市本级/纸质录入 4 来源，含 3 条导入异常单（`VB0022`–`VB0024`）及 5 条在审申诉 |
| 自查自纠与飞检共享库 | **1 方案 / 18 疑点 / 6 大领域** | 专项方案 `SCPL01`；飞检共享库完整覆盖 **骨科、血液净化、心血管内科、检查、检验、康复理疗** 六大重点领域 |

---

### 4.3 软测高频重点验证用例与专用数据 ID 速查表

交付人员在陪同软测专家逐项演示时，可直接选用以下预置 ID 和输入词，**一次命中、稳定复现**：

| 序号 / 测试场景 | 推荐操作页面 | 专用演示数据 ID / 输入参数 | 预期可见效果 |
| :--- | :--- | :--- | :--- |
| **模拟分组 + CC/MCC + 本地政策加成**（序号 2, 7） | `/drg-ops/inpatient` | 选用病例 `CASE20260001`；主诊 `C22.000`（肝细胞癌），添加次诊 `K72.900`（`MCC` 肝功能衰竭），选择手术 `50.2200` + `00.3901` | 展示国家版 `MCC` 徽标与主诊推荐手术，入组升级为 `HB11`，触发新技术政策加成并展示“模拟相近入组参考” |
| **多种结算方式对比**（序号 4） | `/drg-ops/inpatient` 抽屉 Tab 3 | 任选 `CASE20260001` 或消化内科中医病例 | 同屏对比 DRG/按床日/中医优势病种 3 种金额，金额最高项带绿色「金额最高·优先推荐」标签，展开行显示分项额度与占比 |
| **医保结算导入异常修正与对账**（序号 15–16） | `/drg-ops/settlement` | 批次 `SHYB-202611-01` 中异常行 `SIR09`/`SIR10`；新增导入测试可用正常单号 `SETL20260031` / `BA202600031` | 异常行标红显示原因，点击手动修正后即刻转正常并参与差额对账 |
| **同屏质控（病案 vs 清单不一致）**（序号 32） | `/emr-qc/dual-screen` | 默认自动加载病例 **`CASE20260033`** | 左右 50%/50% 并排对比病案首页与结算清单、主次诊断及两套质控结果，支持一键套用推荐组合并保存/审核 |
| **编码前后分组不一致 / 风险病例**（序号 18, 20, 26） | `/emr-qc/embed`（病案端）、`/emr-qc/risk-cases` | 病例 **`CASE20260036`**、**`CASE20260045`**（编码前后变化）；**`CASE20260165`**–**`CASE20260170`**（未入组） | 清晰展示临床诊断 vs 编目诊断差异、编码前后总点数与结余变化 |
| **血液透析自动生成 & 31天再入院**（序号 33, 36） | `/setl-qc/audit` | 点击「自动生成清单（含血透）」，勾选筛选「血液透析清单」（对应 `D08 肾内科`）或「31天再入院」 | 筛选出对应血透清单；31 天再入院病例详情顶部自动显示关联上次住院病案号与原分组 |
| **双院区加密签到 & 上传失败自动生单 & 跨月冲销**（序号 60–68） | `/setl-upload/gateway`、`/setl-upload/service` | 分别点击杨浦/嘉定「加密签到验证」；点击「模拟上传失败触发工单」；重生成选择 `自费转医保 / 医保反交易 / 跨月冲销` | 签到返回国密令牌；模拟失败自动生成运维工单分派至王工程师；补传与重生成闭环变绿 |
| **默认 / 紧凑双模板中文 PDF 预览下载**（序号 59） | `/setl-upload/manage` | 任选一行点击「PDF默认」或「PDF紧凑」 | 弹窗支持「结构化清单预览」与「PDF 嵌入预览」切换，下载 PDF 为清晰中文无乱码文档 |
| **红灯强制拦截（前置拦截）**（序号 69–70） | `/smart-audit/realtime` | 选择「红灯强制拦截场景」或输入：性别 `男(1)` + 项目 `妇科子宫彩超检查`（规则 `YB-RED-001`） | 返回 `canProceed=false`，红色拦截告警阻断医嘱保存提交 |
| **黄灯备案放行 + 绿灯提示 + DRG 一体化**（序号 71, 74） | `/smart-audit/realtime` | 同单输入 `生化全套` + `肝功能常规`（联合重复收费 `YB-YEL-003`）+ `复方甘草酸苷注射液`（绿灯 `YB-GRN-007`） | 弹出黄灯理由填报框，填写说明提交备案后放行，同时右侧展示 DRG 分组预测 |
| **限定项目自费知情同意单**（序号 75） | `/smart-audit/warnings` | 任选在院预警行点击「转自费」 | 自动切换为自费结算并生成知情同意单号 `ZFZQ...` |
| **白名单生效验证**（序号 89） | `/smart-audit/rules` | 编辑规则 `YB-RED-001` 白名单加入科室 `D09` 或医生 `DR02`，再去实时审核以该科室/医生测试 | 该科室/医生触发豁免不再拦截，且「操作留痕日志」自动记录此次白名单变更 |
| **违规单导入异常修正 & 申诉材料生成**（序号 78–82） | `/smart-audit/appeals` | 预置异常单 `VB0022`–`VB0024` 可直接手动修正；新导入正常单可用病案号 `BA202600035` / `BA202600036` | 点击申诉自动生成重点/建议/文书草稿，支持上传图片/Word 附件并由医保办审核下载 |

---

### 4.4 万达 6001 实时接口联调测试样例（供 HIS/EMR 对接验证）

- **独立第三方嵌入页面 URL**：  
  `http://127.0.0.1:3081/embed/drg-prior?caseId=CASE20260001&apinode=3`
- **实时接口地址**：  
  `POST http://127.0.0.1:3081/zfjg/prior/drgyjpt`（同时兼容 `/zfjg/prior/dipyjpt`）
- **请求体示例（JSON）**：
  ```json
  {
    "apinode": "3",
    "mdtrt": {
      "mdtrt_id": "MDT_TEST_01",
      "psn_name": "张三",
      "gend": "1",
      "age": 58,
      "act_ipt_days": 10,
      "adm_caty": "D01",
      "adm_caty_name": "肝外一科"
    },
    "diaglist": [
      { "maindiag_flag": "1", "diag_code": "C22.000", "diag_name": "肝细胞癌" },
      { "maindiag_flag": "0", "diag_code": "K72.900", "diag_name": "肝功能衰竭" }
    ],
    "operlist": [
      { "mainoper_flag": "1", "oper_code": "50.2200", "oper_name": "肝部分切除术" }
    ],
    "paylist": {
      "zfy": 52000, "ypf": 12000, "hcf": 14000,
      "ylf": 14000, "yjf": 8000, "hlf": 3000, "qtf": 1000
    },
    "feelist": [
      { "hilist_code": "JY001", "hilist_name": "生化全套", "cnt": 1, "pric": 240, "det_item_fee_sumamt": 240 },
      { "hilist_code": "JY002", "hilist_name": "肝功能常规", "cnt": 1, "pric": 85, "det_item_fee_sumamt": 85 }
    ]
  }
  ```
- **预期返回**：HTTP `200`，同时返回 `preGroup`（入组 `HB11`、权重、标准费用、盈亏）、`supervision`（联合重复收费预警）及 `expenseStructure`（本病例 vs 院内标杆费用结构）。
