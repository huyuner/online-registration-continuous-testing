'use strict';

/**
 * 单独导出并发测试学生数据集 CSV，不连接数据库、不修改现有数据。
 * 用法：
 *   npm run dataset            // 默认 100 条，写入 tests/datasets/并发测试账号数据.csv
 *   npm run dataset -- 200     // 200 条，可直接供“一键运行测试”动态读取
 *   node scripts/generate-dataset.js 50 D:\temp\students.csv
 */

const fs = require('fs');
const path = require('path');
const {
  normalizeCount,
  buildDatasetRows,
  buildDatasetCsv
} = require('../db/dataset');

const count = normalizeCount(process.argv[2] || 100);
const target = process.argv[3]
  ? path.resolve(process.argv[3])
  : path.join(__dirname, '..', 'tests', 'datasets', '并发测试账号数据.csv');

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, '\ufeff' + buildDatasetCsv(buildDatasetRows(count)), 'utf8');

console.log(`[dataset] 已生成 ${count} 条压测学生数据：${target}`);
console.log('[dataset] 统一演示密码：123456');
console.log('[dataset] 管理员端“并发测试”页也可以直接生成并下载同样的 CSV。');
