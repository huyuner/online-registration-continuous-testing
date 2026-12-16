'use strict';

/**
 * 一键执行性能实验套件（需服务以 PERF_MODE=1 启动）。
 *
 * 流程（每个场景、每一轮）：
 *   复位专用班次 → /api/perf/check 基线 → 启动资源采样 →
 *   JMeter 非 GUI 执行 → 停止采样 → 再次 check → 解析 JTL → 写 meta。
 *
 * 用法：
 *   node scripts/run-perf-suite.js --jmeter D:/.../jmeter.bat --label before --rounds 2
 *   node scripts/run-perf-suite.js --only query-5,success-20 --rounds 1
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { analyze } = require('./analyze-jtl');

const ROOT = path.resolve(__dirname, '..');
const BASE = process.env.PERF_BASE_URL || 'http://127.0.0.1:3000';
const RESULTS = path.join(ROOT, 'perf', 'results');

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const JMETER = arg('jmeter', process.env.JMETER_BIN || path.join(
  ROOT, 'perf', 'tools', 'apache-jmeter-5.6.3', 'bin', 'jmeter.bat'
));
const LABEL = arg('label', 'run');
const ROUNDS = Number(arg('rounds', 2));
const ONLY = arg('only', '');
const DATA = path.resolve(arg('data', path.join(ROOT, 'perf', 'jmeter', 'students.csv')));
const LOGIN_DATA = path.resolve(arg('logindata', path.join(ROOT, 'perf', 'jmeter', 'login.csv')));

const SCENARIOS = [
  { key: 'query-baseline', file: 'query.jmx', threads: 1, ramp: 2, duration: 20, think: 1000, capacity: 100000, scenario: 'query', desc: '基准查询：1 用户' },
  { key: 'query-5', file: 'query.jmx', threads: 5, ramp: 3, duration: 30, think: 100, capacity: 100000, scenario: 'query', desc: '阶梯查询：5 用户' },
  { key: 'query-10', file: 'query.jmx', threads: 10, ramp: 3, duration: 30, think: 100, capacity: 100000, scenario: 'query', desc: '阶梯查询：10 用户' },
  { key: 'query-20', file: 'query.jmx', threads: 20, ramp: 3, duration: 30, think: 100, capacity: 100000, scenario: 'query', desc: '阶梯查询：20 用户' },
  { key: 'success-1', file: 'success.jmx', threads: 1, ramp: 2, duration: 20, think: 1000, capacity: 100000, scenario: 'success', desc: '基准报名：1 用户' },
  { key: 'success-10', file: 'success.jmx', threads: 10, ramp: 3, duration: 30, think: 100, capacity: 100000, scenario: 'success', desc: '正常报名：10 用户' },
  { key: 'success-20', file: 'success.jmx', threads: 20, ramp: 3, duration: 30, think: 100, capacity: 100000, scenario: 'success', desc: '正常报名：20 用户' },
  { key: 'success-50', file: 'success.jmx', threads: 50, ramp: 5, duration: 30, think: 100, capacity: 100000, scenario: 'success', desc: '正常报名：50 用户' },
  { key: 'full-5', file: 'full.jmx', threads: 5, ramp: 2, duration: 15, think: 100, capacity: 0, scenario: 'full', desc: '名额已满：5 用户' },
  { key: 'full-10', file: 'full.jmx', threads: 10, ramp: 3, duration: 15, think: 100, capacity: 0, scenario: 'full', desc: '名额已满：10 用户' },
  { key: 'peak-100', file: 'success.jmx', threads: 100, ramp: 1, duration: 20, think: 50, capacity: 100000, scenario: 'success', desc: '突发峰值：1 s 爬坡到 100 用户' },
  { key: 'lastseat-50', file: 'lastseat.jmx', threads: 50, ramp: 0, duration: 1, think: 0, capacity: 1, scenario: 'lastseat', desc: '末位名额争抢：50 人抢 1 个名额' },
  { key: 'soak-10', file: 'success.jmx', threads: 10, ramp: 5, duration: 600, think: 100, capacity: 100000, scenario: 'success', desc: '长稳：10 用户持续 10 分钟' },
  { key: 'mixed-20', file: 'mixed.jmx', threads: 20, ramp: 3, duration: 60, think: 100, capacity: 100000, scenario: 'mixed', desc: '混合业务：50% 查询 / 20% 登录 / 30% 报名' },
  { key: 'auth-10', file: 'auth.jmx', threads: 10, ramp: 2, duration: 30, think: 100, capacity: 100000, scenario: 'auth', desc: '登录 + 鉴权查询：10 用户' },
  { key: 'stress-200', file: 'success.jmx', threads: 200, ramp: 2, duration: 20, think: 50, capacity: 100000, scenario: 'success', desc: '压力：2 s 爬坡到 200 用户' }
];

async function http(method, urlPath, body) {
  const response = await fetch(BASE + urlPath, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* keep text */ }
  if (!response.ok) throw new Error(`${method} ${urlPath} -> ${response.status} ${text.slice(0, 300)}`);
  return data;
}

function writeCsv(file, header, rows) {
  const lines = [header.join(',')];
  for (const row of rows) {
    lines.push(row.map((value) => {
      const text = value === null || value === undefined ? '' : String(value);
      return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }).join(','));
  }
  fs.writeFileSync(file, lines.join('\r\n'), 'utf8');
}

function runJmeter(runDir, scenario, jtl) {
  const reportDir = path.join(runDir, 'html-report');
  const args = [
    '-n', '-t', path.join(ROOT, 'perf', 'jmeter', scenario.file),
    `-Jhost=127.0.0.1`,
    `-Jport=${new URL(BASE).port || 3000}`,
    `-Jthreads=${scenario.threads}`,
    `-Jramp=${scenario.ramp}`,
    `-Jduration=${scenario.duration}`,
    `-Jthink_ms=${scenario.think}`,
    `-Jdata=${DATA}`,
    `-Jlogindata=${LOGIN_DATA}`,
    `-l`, jtl,
    '-j', path.join(runDir, 'jmeter.log'),
    '-e', '-o', reportDir
  ];
  console.log(`  [jmeter] ${scenario.key}: threads=${scenario.threads} ramp=${scenario.ramp}s duration=${scenario.duration}s`);
  return new Promise((resolve, reject) => {
    const child = spawn(JMETER, args, { cwd: runDir, shell: true, windowsHide: true });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; process.stdout.write(chunk); });
    child.stderr.on('data', (chunk) => { output += chunk; process.stderr.write(chunk); });
    child.on('error', reject);
    child.on('close', (code) => {
      fs.writeFileSync(path.join(runDir, 'jmeter-stdout.log'), output, 'utf8');
      if (code === 0) resolve();
      else reject(new Error(`JMeter 退出码 ${code}，见 ${runDir}/jmeter.log`));
    });
  });
}

function startMonitor(runDir) {
  const file = path.join(runDir, 'monitor.csv');
  const rows = [];
  let stopped = false;
  const startedAt = Date.now();
  writeCsv(file, ['ts', 'elapsedSec', 'processCpuPercent', 'systemCpuPercent', 'rssMb',
    'heapUsedMb', 'eventLoopLagMs', 'netRxKbps', 'netTxKbps', 'diskReadKbps', 'diskWriteKbps', 'poolAll', 'poolFree', 'poolQueued',
    'threadsConnected', 'threadsRunning', 'rowLockWaits', 'rowLockTimeAvg',
    'records', 'currentPeople', 'capacity', 'duplicates', 'consistent'], []);

  const timer = setInterval(async () => {
    if (stopped) return;
    try {
      const [metrics, check] = await Promise.all([
        http('GET', '/api/perf/metrics'),
        http('GET', '/api/perf/check')
      ]);
      rows.push([
        metrics.ts, ((Date.now() - startedAt) / 1000).toFixed(1),
        metrics.processCpuPercent, metrics.systemCpuPercent, metrics.rssMb,
        metrics.heapUsedMb, metrics.eventLoopLagMs,
        ((metrics.appIo?.rates?.netRx || 0) / 1024).toFixed(2),
        ((metrics.appIo?.rates?.netTx || 0) / 1024).toFixed(2),
        ((metrics.appIo?.rates?.diskRead || 0) / 1024).toFixed(2),
        ((metrics.appIo?.rates?.diskWrite || 0) / 1024).toFixed(2),
        metrics.pool.all, metrics.pool.free, metrics.pool.queued,
        metrics.db.Threads_connected, metrics.db.Threads_running,
        metrics.db.Innodb_row_lock_waits, metrics.db.Innodb_row_lock_time_avg,
        check.records, check.currentPeople, check.capacity, check.duplicates, check.consistent
      ]);
      writeCsv(file, ['ts', 'elapsedSec', 'processCpuPercent', 'systemCpuPercent', 'rssMb',
        'heapUsedMb', 'eventLoopLagMs', 'netRxKbps', 'netTxKbps', 'diskReadKbps', 'diskWriteKbps', 'poolAll', 'poolFree', 'poolQueued',
        'threadsConnected', 'threadsRunning', 'rowLockWaits', 'rowLockTimeAvg',
        'records', 'currentPeople', 'capacity', 'duplicates', 'consistent'], rows);
    } catch (error) {
      rows.push([new Date().toISOString(), ((Date.now() - startedAt) / 1000).toFixed(1),
        '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', `ERROR:${error.message}`]);
    }
  }, 2000);
  timer.unref?.();

  return async () => {
    stopped = true;
    clearInterval(timer);
    writeCsv(file, ['ts', 'elapsedSec', 'processCpuPercent', 'systemCpuPercent', 'rssMb',
      'heapUsedMb', 'eventLoopLagMs', 'netRxKbps', 'netTxKbps', 'diskReadKbps', 'diskWriteKbps', 'poolAll', 'poolFree', 'poolQueued',
      'threadsConnected', 'threadsRunning', 'rowLockWaits', 'rowLockTimeAvg',
      'records', 'currentPeople', 'capacity', 'duplicates', 'consistent'], rows);
  };
}

async function runOne(scenario, round, runRoot) {
  const runId = `${scenario.key}-r${round}`;
  const runDir = path.join(runRoot, runId);
  fs.mkdirSync(runDir, { recursive: true });
  const jtl = path.join(runDir, `${runId}.jtl`);

  const reset = await http('POST', '/api/perf/reset', { capacity: scenario.capacity });
  const before = await http('GET', '/api/perf/check');
  const stopMonitor = startMonitor(runDir);
  let jmeterError = null;
  try {
    await runJmeter(runDir, scenario, jtl);
  } catch (error) {
    jmeterError = error.message;
    console.error(`  [error] ${runId}: ${error.message}`);
  }
  await stopMonitor();
  const after = await http('GET', '/api/perf/check');

  let metrics = null;
  if (fs.existsSync(jtl)) {
    metrics = analyze(jtl, { rampSeconds: scenario.ramp, scenario: scenario.scenario });
    fs.writeFileSync(path.join(runDir, 'metrics.json'), JSON.stringify(metrics, null, 2), 'utf8');
  }

  const meta = {
    runId,
    scenario: scenario.key,
    desc: scenario.desc,
    round,
    config: {
      threads: scenario.threads,
      rampSeconds: scenario.ramp,
      durationSeconds: scenario.duration,
      thinkMs: scenario.think,
      capacity: scenario.capacity,
      data: DATA,
      baseUrl: BASE
    },
    reset,
    before,
    after,
    jmeterError,
    metrics
  };
  fs.writeFileSync(path.join(runDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
  console.log(`  [done] ${runId}  样本=${metrics?.samples ?? '-'}  P95=${metrics?.p95Ms ?? '-'}ms  成功TPS=${metrics?.successTps ?? '-'}  错误率=${metrics?.unexpectedErrorRate ?? '-'}%`);
  return meta;
}

async function main() {
  const health = await http('GET', '/api/health');
  const probe = await http('GET', '/api/perf/check').catch((error) => {
    throw new Error(`性能接口不可用（请用 PERF_MODE=1 启动服务）：${error.message}`);
  });
  console.log(`[perf] 服务 ${BASE} 版本 ${health.version}；性能班次 ${probe.classCode || '(尚未创建)'}`);

  const selected = ONLY
    ? SCENARIOS.filter((item) => ONLY.split(',').map((x) => x.trim()).includes(item.key))
    : SCENARIOS;
  if (!selected.length) throw new Error(`未找到场景：${ONLY}`);

  const runRoot = path.join(RESULTS, `${LABEL}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.mkdirSync(runRoot, { recursive: true });
  console.log(`[perf] 结果目录：${runRoot}`);

  const all = [];
  for (const scenario of selected) {
    for (let round = 1; round <= ROUNDS; round += 1) {
      try {
        all.push(await runOne(scenario, round, runRoot));
      } catch (error) {
        console.error(`[perf] ${scenario.key} r${round} 失败：${error.message}`);
        all.push({ scenario: scenario.key, round, error: error.message });
      }
    }
  }

  fs.writeFileSync(path.join(runRoot, 'summary.json'), JSON.stringify(all, null, 2), 'utf8');
  writeCsv(path.join(runRoot, 'summary.csv'),
    ['runId', 'scenario', 'threads', 'windowSeconds', 'samples', 'successEnrollments',
      'expectedRejects', 'unexpectedFailures', 'requestThroughput', 'successTps',
      'p95Ms', 'averageMs', 'maxMs', 'unexpectedErrorRate', 'records', 'currentPeople',
      'capacity', 'duplicates', 'consistent'],
    all.map((item) => {
      const m = item.metrics || {};
      const after = item.after || {};
      return [item.runId, item.scenario, item.config?.threads, m.windowSeconds, m.samples,
        m.successEnrollments, m.expectedRejects, m.failedSamples, m.requestThroughput,
        m.successTps, m.p95Ms, m.averageMs, m.maxMs, m.unexpectedErrorRate,
        after.records, after.currentPeople, after.capacity, after.duplicates, after.consistent];
    }));
  console.log(`[perf] 完成：${path.join(runRoot, 'summary.csv')}`);
}

main().catch((error) => {
  console.error('[perf] 失败：', error.message);
  process.exitCode = 1;
});
