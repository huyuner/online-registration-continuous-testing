'use strict';

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../config');
const { seedAll } = require('./seed');

async function main() {
  const seedOnly = process.argv.includes('--seed-only');
  // 连接池专用参数对单连接无效，显式剔除。
  const connectionConfig = { ...config.db };
  delete connectionConfig.waitForConnections;
  delete connectionConfig.connectionLimit;
  delete connectionConfig.queueLimit;
  const conn = await mysql.createConnection({ ...connectionConfig, multipleStatements: true });

  try {
    if (!seedOnly) {
      console.log('[init] 正在重建数据库结构…');
      const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
      await conn.query(schema);
    } else {
      console.log('[init] 仅重置数据，保留现有表结构…');
    }

    console.log('[init] 正在写入初始数据…');
    const summary = await seedAll(conn);

    const [[count]] = await conn.query(
      `SELECT
         (SELECT COUNT(*) FROM users) AS users,
         (SELECT COUNT(*) FROM courses) AS courses,
         (SELECT COUNT(*) FROM class_sessions) AS classes,
         (SELECT COUNT(*) FROM enrollments) AS enrollments`
    );

    console.log('[init] 完成：', JSON.stringify({ ...summary, ...count }));
    console.log('[init] 演示账号：student001 / 123456；教师：teacher001 / 123456；管理员：admin / admin123');
  } finally {
    await conn.end();
  }
}

main().catch((error) => {
  console.error('[init] 失败：', error.message);
  process.exitCode = 1;
});
