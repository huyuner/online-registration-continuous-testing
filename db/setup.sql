-- ============================================================
-- 在线培训报名系统 V2.0 · 数据库与专用账号初始化
--
-- 用 MySQL 管理员账号执行一次即可：
--   mysql -u root -p < db/setup.sql
--
-- 说明：
--   1. 本脚本只创建数据库和应用账号，不创建业务表；
--      业务表由 `npm run init-db` 读取 db/schema.sql 创建并写入演示数据。
--   2. 应用账号 reg_app 的密码与 config.js 默认值一致；
--      如需修改，请同时修改 config.js 或设置环境变量 DB_PASSWORD。
-- ============================================================

CREATE DATABASE IF NOT EXISTS online_registration
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'reg_app'@'localhost' IDENTIFIED BY 'RegApp_2026';
CREATE USER IF NOT EXISTS 'reg_app'@'127.0.0.1' IDENTIFIED BY 'RegApp_2026';

ALTER USER 'reg_app'@'localhost' IDENTIFIED BY 'RegApp_2026';
ALTER USER 'reg_app'@'127.0.0.1' IDENTIFIED BY 'RegApp_2026';

GRANT ALL PRIVILEGES ON online_registration.* TO 'reg_app'@'localhost';
GRANT ALL PRIVILEGES ON online_registration.* TO 'reg_app'@'127.0.0.1';

FLUSH PRIVILEGES;
