'use strict';
/**
 * 一键运行实验里的命令行测试，核对结果是否与报告一致。
 *
 * 依次执行 ESLint、单元测试、集成测试、数据驱动测试和持续集成，
 * 每一步打印命令、数据来源和原始输出，最后用表格汇总结果。
 *
 * 用法：双击项目目录下的“一键运行测试.bat”，或在项目目录执行
 *   node 一键运行测试.js
 */

const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.PROJECT_DIR ? path.resolve(process.env.PROJECT_DIR) : __dirname;
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const WIDTH = 64;
const TOTAL_STEPS = 7;
const DEFAULT_BATCH_COUNT = 100;
const DATASET_FILE = path.join(ROOT, 'tests', 'datasets', '并发测试账号数据.csv');
const DATASET_LABEL = path.relative(ROOT, DATASET_FILE).split(path.sep).join('/');
const ANSI_PATTERN = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

const checks = [];
let serverChild = null;

function line(text = '') {
  console.log(text);
}

function rule(char = '─') {
  line(char.repeat(WIDTH));
}

function banner(title) {
  line();
  rule('═');
  line(`  ${title}`);
  rule('═');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function healthy() {
  try {
    const res = await fetch(`${BASE}/api/health`, { signal: globalThis.AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (!fs.existsSync(path.join(ROOT, 'server.js'))) {
    throw new Error(`找不到项目目录：${ROOT}\n可用 PROJECT_DIR 环境变量指定`);
  }
  if (await healthy()) {
    line(`  [准备] 服务已在运行：${BASE}`);
    return;
  }
  line(`  [准备] ${BASE} 无响应，正在自动启动服务…`);
  serverChild = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 30; i += 1) {
    await sleep(500);
    if (await healthy()) {
      line('  [准备] 服务启动成功');
      return;
    }
  }
  throw new Error('服务启动失败，请先手动执行 npm start 并检查数据库');
}

async function adminSession() {
  const response = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ studentNo: 'admin', password: 'admin123' })
  });
  if (response.status !== 200) throw new Error(`管理员登录失败：HTTP ${response.status}`);
  const cookies = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie')].filter(Boolean);
  const session = cookies.map((item) => item.split(';')[0]).find((item) => item.startsWith('reg_session='));
  if (!session) throw new Error('管理员登录成功但未取得会话 Cookie');
  return session;
}

function readDataset(file) {
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter((row) => row.trim());
  if (lines.length <= 1) return [];
  return lines.slice(1).map((row) => {
    const cells = row.split(',');
    return {
      studentNo: String(cells[0] || '').replace(/^"|"$/g, ''),
      name: String(cells[1] || '').replace(/^"|"$/g, '')
    };
  });
}

function datasetProblem(rows) {
  if (rows === null) return '未找到数据文件';
  if (rows.length < 2) return '数据文件少于 2 行账号';
  if (rows.length > 500) return `数据文件有 ${rows.length} 行，超过 500 上限`;
  const badIndex = rows.findIndex((row, index) => row.studentNo !== `load${String(index + 1).padStart(3, '0')}`);
  if (badIndex !== -1) return `第 ${badIndex + 2} 行学号不是 load${String(badIndex + 1).padStart(3, '0')}`;
  return '';
}

function batchNote(useEnv, problem, count) {
  if (useEnv) return `环境变量 LOAD_COUNT=${count}，本轮不读取数据文件`;
  if (problem) return `${DATASET_LABEL}：${problem}`;
  return `实时读取 ${DATASET_LABEL}：${count} 行账号，并与接口返回逐条核对`;
}

function batchMismatch(rows, results, useEnv) {
  if (useEnv) return -1;
  return rows.findIndex((row, i) => {
    const item = results[i];
    return !item || item.studentNo !== row.studentNo || item.name !== row.name;
  });
}

/** 计算终端显示宽度：中文等全角字符按 2 列计算。 */
function textWidth(text) {
  let width = 0;
  for (const char of String(text)) {
    const code = char.codePointAt(0);
    const wide = (code >= 0x1100 && code <= 0x115f)
      || (code >= 0x2e80 && code <= 0xa4cf)
      || (code >= 0xac00 && code <= 0xd7a3)
      || (code >= 0xf900 && code <= 0xfaff)
      || (code >= 0xfe30 && code <= 0xfe6f)
      || (code >= 0xff00 && code <= 0xff60)
      || (code >= 0xffe0 && code <= 0xffe6);
    width += wide ? 2 : 1;
  }
  return width;
}

function pad(text, width) {
  const value = String(text);
  return value + ' '.repeat(Math.max(0, width - textWidth(value)));
}

function stripAnsi(text) {
  return String(text || '').replace(ANSI_PATTERN, '');
}

function stepHeader(index, title, command, dataNote) {
  line();
  rule();
  line(`  [${index}/${TOTAL_STEPS}] ${title}`);
  line(`  命令：${command}`);
  if (dataNote) line(`  数据：${dataNote}`);
  rule();
}

function runNpm(script, expect, label, dataNote) {
  const index = checks.length + 1;
  stepHeader(index, label, `npm run --silent ${script}`, dataNote);
  const startedAt = Date.now();
  const result = spawnSync(`npm run --silent ${script}`, {
    cwd: ROOT, shell: true, encoding: 'utf8'
  });
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  const stdout = stripAnsi(result.stdout);
  const stderr = stripAnsi(result.stderr);
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  const ok = result.status === 0 && expect.test(stdout);
  checks.push({ label, ok, seconds });
  line();
  line(`  结果：${ok ? '通过' : '未通过'}    退出码 ${result.status}    用时 ${seconds}s`);
}

async function runBatchLoad() {
  const rows = readDataset(DATASET_FILE);
  const problem = datasetProblem(rows);
  const envCount = Number(process.env.LOAD_COUNT);
  const useEnv = Number.isInteger(envCount) && envCount >= 2 && envCount <= 500;
  const count = useEnv ? envCount : (problem ? DEFAULT_BATCH_COUNT : rows.length);
  const index = checks.length + 1;
  const label = `批量并发测试（${count} 人）`;
  const dataNote = batchNote(useEnv, problem, count);
  stepHeader(index, label, `POST ${BASE}/api/admin/concurrency/load-test`, dataNote);
  const startedAt = Date.now();
  let ok = false;
  try {
    if (!useEnv && problem) throw new Error(`数据文件不可用：${problem}`);
    const cookie = await adminSession();
    const response = await fetch(`${BASE}/api/admin/concurrency/load-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ count, delayMs: 100, shuffle: true })
    });
    const data = await response.json();
    if (response.status !== 200 || !data.verdict) {
      throw new Error(`接口返回异常：HTTP ${response.status}`);
    }
    const stats = data.summary;
    const finalState = data.finalState;
    const duplicates = finalState.duplicateUsers + finalState.duplicatePhones;
    const mismatchIndex = batchMismatch(rows, data.results, useEnv);
    ok = data.verdict.pass === true
      && stats.successCount === 1
      && stats.fullCount === count - 1
      && finalState.booked === finalState.capacity
      && finalState.records === finalState.capacity
      && duplicates === 0
      && mismatchIndex === -1;
    line(`  成功人数：${stats.successCount}    CLASS_FULL：${stats.fullCount}    其他失败：${stats.otherFailures}`);
    line(`  最终报名：${finalState.booked}/${finalState.capacity}    记录数：${finalState.records}    重复记录：${duplicates}`);
    line(`  并发耗时：${stats.durationMs} ms    P95：${stats.p95Ms} ms    吞吐：${stats.throughput} 请求/秒`);
    if (!useEnv) {
      line(mismatchIndex === -1
        ? `  数据核对：${count} 条请求的学号/姓名与 CSV 全部一致`
        : `  数据核对：第 ${mismatchIndex + 1} 条请求与 CSV 不一致`);
    }
    line(`  判定：${data.verdict.message}`);
  } catch (error) {
    line(`  执行失败：${error.message}`);
  }
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  checks.push({ label, ok, seconds });
  line();
  line(`  结果：${ok ? '通过' : '未通过'}    用时 ${seconds}s`);
}

function summary() {
  const passed = checks.filter((item) => item.ok).length;
  banner('核对结果');
  line(`  ${pad('序号', 4)}  ${pad('检查项', 24)}  ${pad('结果', 6)}  ${pad('用时', 6)}`);
  line(`  ${'─'.repeat(4)}  ${'─'.repeat(24)}  ${'─'.repeat(6)}  ${'─'.repeat(6)}`);
  checks.forEach((item, index) => {
    line(`  ${pad(String(index + 1), 4)}  ${pad(item.label, 24)}  ${pad(item.ok ? '通过' : '未通过', 6)}  ${pad(`${item.seconds}s`, 6)}`);
  });
  line(`  ${'─'.repeat(4)}  ${'─'.repeat(24)}  ${'─'.repeat(6)}  ${'─'.repeat(6)}`);
  line();
  line(`  合计：${passed}/${checks.length} 项与报告一致`);
  line(`  结论：${passed === checks.length ? '全部通过，可以用于演示' : '存在未通过项，请查看上方“未通过”段落'}`);
}

async function main() {
  banner('在线报名系统 · 实验测试一键运行');
  line(`  项目目录：${ROOT}`);
  line(`  服务地址：${BASE}`);
  line(`  开始时间：${new Date().toLocaleString('zh-CN')}`);
  line('  数据清单：tests/datasets/测试数据来源总表.csv');
  line('  并发人数：读取 tests/datasets/并发测试账号数据.csv 的行数，替换该文件即可改变 N');
  await ensureServer();

  runNpm('lint', /0 errors, 8 warnings/, 'ESLint 静态检查',
    '检查全部源码与测试文件，不涉及测试数据');
  runNpm('test:coverage', /pass 37/, '单元测试与覆盖率',
    'tests/datasets/单元测试用例清单.csv（37 条用例清单，输入在代码内联 + Fake 仓储）');
  runNpm('test:it', /通过 6 项/, '集成测试',
    'tests/datasets/集成测试输入数据.csv（驱动数据：S202、student001/002、手机号、年龄）');
  runNpm('test:data', /通过 32 项/, 'CSV 数据驱动测试',
    'tests/datasets/数据驱动报名用例.csv（驱动数据：TC-001～TC-032）');
  runNpm('concurrency', /全部断言通过/, '并发报名测试（双人）',
    'tests/concurrency-cli/并发报名测试.js（两人抢 S202 最后 1 个名额，真实 HTTP + MySQL 行锁）');
  await runBatchLoad();
  runNpm('ci', /7\/7 项通过/, '持续集成质量门禁',
    '调度单元 37 + 接口回归 62 + 数据驱动 32 + 集成 6，清单见测试数据来源总表.csv');

  summary();

  if (serverChild) {
    serverChild.kill();
    line();
    line('  [清理] 已关闭脚本启动的服务进程');
  }
  process.exit(checks.every((item) => item.ok) ? 0 : 1);
}

main().catch((err) => {
  console.error('[错误]', err.message);
  if (serverChild) serverChild.kill();
  process.exit(1);
});
