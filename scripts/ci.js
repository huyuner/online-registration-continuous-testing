'use strict';

/**
 * 持续集成质量门禁。
 *
 * 阶段：语法检查 → 静态分析 → 单元测试与覆盖率 → 接口回归 → 数据驱动测试 → 集成测试。
 * 任一门禁不通过即以非零状态退出，模拟 CI 流水线的"禁止合并"。
 *
 * 用法：
 *   npm run ci                 完整执行
 *   SKIP_API=1 npm run ci      跳过需要启动服务的接口与集成测试
 */

const { spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const COVERAGE_THRESHOLD = 85;
const SKIP_API = process.env.SKIP_API === '1';

const gates = [];

function run(label, command, args, options = {}) {
  const startedAt = Date.now();
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    shell: false,
    ...options
  });
  result.duration = Date.now() - startedAt;
  return result;
}

function section(title) {
  console.log(`\n=== ${title} ===`);
}

function reportGate(label, pass, detail) {
  gates.push({ label, pass, detail, duration: 0 });
  console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${label}${detail ? ` :: ${detail}` : ''}`);
}

// 1. 构建：所有源代码可解析
section('1. 构建检查');
const fs = require('fs');
const sources = ['server.js', 'config.js'];
for (const dir of ['lib', 'db', 'scripts', 'tests']) {
  const walk = (current) => {
    for (const entry of fs.readdirSync(path.join(ROOT, current), { withFileTypes: true })) {
      const relative = path.join(current, entry.name).replace(/\\/g, '/');
      if (entry.isDirectory()) walk(relative);
      else if (entry.name.endsWith('.js')) sources.push(relative);
    }
  };
  walk(dir);
}
const buildFailures = [];
for (const file of sources) {
  const check = spawnSync(process.execPath, ['--check', file], { cwd: ROOT, encoding: 'utf8' });
  if (check.status !== 0) buildFailures.push(file);
}
reportGate('全部源文件语法检查', buildFailures.length === 0,
  buildFailures.length === 0 ? `${sources.length} 个文件` : `失败：${buildFailures.join(', ')}`);

// 2. 静态分析：阻断级问题必须为 0
section('2. 静态分析（ESLint）');
const eslintBin = path.join('node_modules', 'eslint', 'bin', 'eslint.js');
const lint = run('eslint', process.execPath, [eslintBin, '.', '--format', 'stylish']);
reportGate('ESLint 无 error', lint.status === 0, lint.status === 0 ? '0 error' : '存在 error');

// 3. 单元测试与覆盖率
section('3. 单元测试与覆盖率');
const unit = run('unit', process.execPath, [
  '--test', '--experimental-test-coverage', 'tests/unit/*.test.js'
]);
const unitOutput = unit.stdout + unit.stderr;
// node:test 有两种 reporter：TTY 用 spec（ℹ pass N），管道/子进程用 TAP（# pass N）。
// CI 通过 spawnSync 捕获输出，拿到的是 TAP，必须同时兼容，否则会误判为「通过 0，失败 -1」。
const passMatch = unitOutput.match(/(?:ℹ pass|# pass)\s+(\d+)/);
const failMatch = unitOutput.match(/(?:ℹ fail|# fail)\s+(\d+)/);
const coverageMatch = unitOutput.match(/all files\s*\|\s*([\d.]+)/);
const unitPass = Number(passMatch ? passMatch[1] : 0);
const unitFail = Number(failMatch ? failMatch[1] : -1);
const coverage = coverageMatch ? Number(coverageMatch[1]) : 0;

reportGate('单元测试全部通过', unitFail === 0 && unitPass > 0, `通过 ${unitPass}，失败 ${unitFail}`);
reportGate(`行覆盖率 ≥ ${COVERAGE_THRESHOLD}%`, coverage >= COVERAGE_THRESHOLD, `实际 ${coverage}%`);

// 4. 接口回归（需要服务已启动）
section('4. 接口回归测试');
if (SKIP_API) {
  reportGate('接口回归测试', true, 'SKIP_API=1，跳过');
} else {
  const api = run('api', process.execPath, ['tests/api-test.js']);
  const apiOutput = api.stdout + api.stderr;
  const apiMatch = apiOutput.match(/通过 (\d+) 项，失败 (\d+) 项/);
  reportGate(
    '接口回归测试全部通过',
    api.status === 0,
    apiMatch ? `通过 ${apiMatch[1]}，失败 ${apiMatch[2]}` : '未获取到统计'
  );
}

// 5. 数据驱动测试（读取 CSV 用例表）
section('5. 数据驱动测试');
if (SKIP_API) {
  reportGate('数据驱动测试', true, 'SKIP_API=1，跳过');
} else {
  const data = run('data', process.execPath, ['tests/data-driven/run-cases.js']);
  const dataOutput = data.stdout + data.stderr;
  const dataMatch = dataOutput.match(/通过 (\d+) 项，失败 (\d+) 项/);
  reportGate(
    '数据驱动测试全部通过',
    data.status === 0,
    dataMatch ? `通过 ${dataMatch[1]}，失败 ${dataMatch[2]}` : '未获取到统计'
  );
}

// 6. 集成测试
section('6. 集成测试');
if (SKIP_API) {
  reportGate('集成测试', true, 'SKIP_API=1，跳过');
} else {
  const it = run('it', process.execPath, ['tests/integration/it-cases.js']);
  const itOutput = it.stdout + it.stderr;
  const itMatch = itOutput.match(/通过 (\d+) 项，失败 (\d+) 项/);
  reportGate(
    '集成测试全部通过',
    it.status === 0,
    itMatch ? `通过 ${itMatch[1]}，失败 ${itMatch[2]}` : '未获取到统计'
  );
}

// 汇总
const failed = gates.filter((gate) => !gate.pass);
console.log('\n========================================');
console.log('质量门禁汇总');
console.log('========================================');
for (const gate of gates) {
  console.log(`  ${gate.pass ? 'PASS' : 'FAIL'}  ${gate.label}${gate.detail ? `（${gate.detail}）` : ''}`);
}
console.log(`\n结果：${gates.length - failed.length}/${gates.length} 项通过`);
process.exit(failed.length === 0 ? 0 : 1);
