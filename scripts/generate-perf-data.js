'use strict';

/**
 * 生成 JMeter 参数化数据：perf/jmeter/students.csv
 *
 * 字段：studentNo,name,phone,age
 * - 学号 perf000001… 唯一，4–20 位字母数字；
 * - 姓名按序号确定性生成中文姓名，不使用真实个人信息；
 * - 手机号 13 + 9 位序号，保证 11 位且全局唯一（满足 phone+class 唯一索引）；
 * - 年龄 18–35。
 *
 * 用法：
 *   node scripts/generate-perf-data.js            # 默认 100000 条
 *   node scripts/generate-perf-data.js 2000       # 2000 条
 *   node scripts/generate-perf-data.js 2000 out.csv
 */

const fs = require('fs');
const path = require('path');
const { loadName } = require('../db/dataset');

function buildRow(index) {
  const studentNo = `perf${String(index).padStart(6, '0')}`;
  const name = loadName(index);
  const phone = `13${String(index).padStart(9, '0')}`;
  const age = 18 + (index * 7) % 18;
  return [studentNo, name, phone, age];
}

function main() {
  const count = Math.max(1, Math.min(1000000, Number(process.argv[2] || 100000)));
  const out = process.argv[3]
    ? path.resolve(process.argv[3])
    : path.join(__dirname, '..', 'perf', 'jmeter', 'students.csv');

  fs.mkdirSync(path.dirname(out), { recursive: true });
  const stream = fs.createWriteStream(out, { encoding: 'utf8' });
  stream.write('studentNo,name,phone,age\r\n');
  for (let index = 1; index <= count; index += 1) {
    stream.write(`${buildRow(index).join(',')}\r\n`);
  }
  stream.end(() => {
    const size = fs.statSync(out).size;
    console.log(`[perf-data] 已生成 ${count} 条：${out}（${(size / 1024 / 1024).toFixed(2)} MB）`);
  });
}

if (require.main === module) {
  main();
}

module.exports = { buildRow };
