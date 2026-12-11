import fs from 'fs';
import path from 'path';
import { CORE_TABLES_DDL, CORE_INDEXES_DDL } from './schema';

export function generateMysqlInitSql(): string {
  const header = `-- ============================================================================
-- 中国人民解放军海军军医大学第三附属医院
-- 疾病诊断相关分组（DRG）支付管理系统 V1.0 — 独立 MySQL 8.4.5 初始化建表脚本
-- 兼容万达信息医保支付方式改革与智能审核一体化接口规范 V3.0
-- ============================================================================

CREATE DATABASE IF NOT EXISTS drg_payment_sys
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE drg_payment_sys;

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

`;

  const tablesSql = CORE_TABLES_DDL.map(
    (ddl) => `${ddl.trim()} ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;`
  ).join('\n\n');

  const indexesSql = CORE_INDEXES_DDL.map((idx) => `${idx};`).join('\n');

  const footer = `\n\n-- 核心业务查询索引\n${indexesSql}\n\nSET FOREIGN_KEY_CHECKS = 1;\n`;
  return header + tablesSql + footer;
}

if (require.main === module) {
  const outPath = path.resolve(__dirname, '../../../database/init-mysql.sql');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, generateMysqlInitSql(), 'utf8');
  console.log(`[DDL] Exported MySQL 8.4.5 DDL to ${outPath}`);
}
