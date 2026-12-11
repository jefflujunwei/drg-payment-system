@echo off
chcp 65001 >nul
echo ===============================================================
echo   疾病诊断相关分组（DRG）支付管理系统 V1.0 — Windows 启动脚本
echo ===============================================================

cd /d %~dp0\..\frontend
if not exist dist\index.html (
    echo [前端] 检测到尚未构建离线前端包，正在安装并构建 frontend...
    if not exist node_modules call npm install
    call npm run build
    if errorlevel 1 (
        echo [错误] 前端构建失败，请检查 Node.js 版本（要求 >= 18）或网络环境。
        pause
        exit /b 1
    )
)

cd /d %~dp0\..\backend
if not exist .env (
    copy .env.example .env >nul
    echo [提示] 已自动从 .env.example 生成 .env（默认本地演示模式，如需对接独立MySQL请修改 DB_TYPE=mysql）
)

if not exist node_modules (
    echo [安装] 正在安装后端依赖...
    call npm install
)

echo [构建] 正在编译 TypeScript...
call npm run build
if errorlevel 1 (
    echo [错误] 编译失败，请检查错误信息。
    pause
    exit /b 1
)

echo [启动] 正在启动 DRG 支付管理系统（前后端一体化单端口服务）...
echo [访问] 浏览器访问 http://127.0.0.1:3081  测试账号: drg_test / WsWonders.300168
call npm start
pause
