#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND_DIR="$SCRIPT_DIR/../frontend"
BACKEND_DIR="$SCRIPT_DIR/../backend"

echo "==============================================================="
echo "  疾病诊断相关分组（DRG）支付管理系统 V1.0 — Linux 部署脚本"
echo "==============================================================="

if [ ! -f "$FRONTEND_DIR/dist/index.html" ]; then
  echo "[INFO] 检测到前端尚未构建，正在构建纯离线前端包..."
  cd "$FRONTEND_DIR"
  npm install
  npm run build
fi

cd "$BACKEND_DIR"
if [ ! -f .env ]; then
  cp .env.example .env
  echo "[INFO] 已生成默认 .env，请按实际环境配置 DB_TYPE=mysql 与 MySQL 8.4 连接信息"
fi

npm install
npm run build

echo "[INFO] 如需灌入仿真数据到独立 MySQL，请先导入 database/init-mysql.sql 再执行: npm run db:seed"
echo "[INFO] 启动服务中（默认监听 http://0.0.0.0:3081）..."
exec node dist/index.js
