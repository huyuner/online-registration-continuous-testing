'use strict';

/**
 * 启动前环境自检：
 *   1. Node.js 版本；
 *   2. mysql2 依赖；
 *   3. MySQL 连接；
 *   4. 业务表是否已初始化。
 *
 * 退出码：0 正常；1 依赖/连接失败；2 表未初始化。
 */

const REQUIRED_TABLES = 6;

async function main() {
  const major = Number(process.versions.node.split('.')[0]);
  console.log(`[check] Node.js ${process.version}`);
  if (major < 18) {
    console.error('[check] Node.js 版本过低，需要 18 或更高版本。');
    process.exit(1);
  }

  let mysql;
  try {
    mysql = require('mysql2/promise');
  } catch {
    console.error('[check] 缺少依赖 mysql2。');
    console.error('        请在项目目录执行：npm install');
    process.exit(1);
  }

  const config = require('../config');
  const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(config.db.host);
  console.log(`[check] 数据库连接目标：${config.db.host}:${config.db.port} / ${config.db.database}（账号 ${config.db.user}）`);
  if (!isLocal) {
    console.warn('[check] 注意：当前连接的不是本机数据库。');
    console.warn('        如果你在自己的电脑上运行，请保持 DB_HOST=127.0.0.1，连接自己的 MySQL。');
  }

  let conn;
  try {
    conn = await mysql.createConnection({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
      database: config.db.database,
      charset: config.db.charset
    });
  } catch (error) {
    console.error(`[check] 无法连接 MySQL：${error.code || error.message}`);
    if (error.code === 'ECONNREFUSED') {
      console.error('        请先启动 MySQL 服务，并确认端口与 config.js 一致。');
    } else if (error.code === 'ER_ACCESS_DENIED_ERROR') {
      console.error('        请用 root 执行一次：mysql -u root -p < db/setup.sql');
      console.error('        或通过 DB_USER / DB_PASSWORD 环境变量指定账号。');
    } else if (error.code === 'ER_BAD_DB_ERROR') {
      console.error('        数据库尚未创建，请执行：mysql -u root -p < db/setup.sql');
    }
    process.exit(1);
  }

  try {
    const [rows] = await conn.query(
      `SELECT COUNT(*) AS total
       FROM information_schema.tables
       WHERE table_schema = ?
         AND table_name IN ('users','courses','class_sessions','enrollments','notifications','audit_logs')`,
      [config.db.database]
    );
    const total = Number(rows[0].total);
    if (total < REQUIRED_TABLES) {
      console.error(`[check] 数据库 ${config.db.database} 尚未初始化（已找到 ${total}/${REQUIRED_TABLES} 张表）。`);
      console.error('        请执行：npm run init-db');
      process.exit(2);
    }
    console.log(`[check] MySQL 连接正常，数据库 ${config.db.database} 已就绪。`);
  } finally {
    await conn.end();
  }
}

main().catch((error) => {
  console.error('[check] 自检失败：', error.message);
  process.exit(1);
});
