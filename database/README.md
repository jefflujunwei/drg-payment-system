# 独立 MySQL 8.4.5 数据库初始化说明

本目录用于将系统对接至独立的 **MySQL 8.4.5** 数据库服务器（对应测试拓扑图中的 `172.17.219.65`）。

## 1. 创建库与表结构

在 MySQL 8.4.5 服务器上执行：

```bash
mysql -u root -p < init-mysql.sql
```

或者在 MySQL 客户端中运行 `source init-mysql.sql;`。

## 2. 创建业务账号（示例）

```sql
CREATE USER IF NOT EXISTS 'drg_app'@'%' IDENTIFIED BY 'DrgMysql#2026';
GRANT ALL PRIVILEGES ON drg_payment_sys.* TO 'drg_app'@'%';
FLUSH PRIVILEGES;
```

## 3. 灌入仿真演示数据

修改 `backend/.env`：

```ini
DB_TYPE=mysql
MYSQL_HOST=172.17.219.65
MYSQL_PORT=3306
MYSQL_USER=drg_app
MYSQL_PASSWORD=DrgMysql#2026
MYSQL_DATABASE=drg_payment_sys
```

在 `backend/` 目录下运行：

```bash
npm run db:seed
```

即可把全量仿真数据（杨浦/嘉定双院区、10 科室、18 医疗组、36 医生、260+ 病例、2400+ 费用明细、60 项国标字典、全量质控/审核/飞检规则与 `drg_test` 测试账号）一次性写入独立 MySQL 8.4.5 数据库。
