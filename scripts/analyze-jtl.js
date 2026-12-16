'use strict';

/**
 * 解析 JMeter JTL（CSV）并按“稳定窗口”统计指标。
 *
 * 用法：
 *   node scripts/analyze-jtl.js perf/results/xxx/query-5.jtl --ramp 3 --scenario query
 *   node scripts/analyze-jtl.js ... --out metrics.json
 *
 * 口径（与报告一致）：
 * - 稳定窗口：从第一条样本时间 + Ramp-Up 秒开始，到最后一轮样本结束；
 * - P95：对窗口内“断言通过”的样本按最近秩法 ceil(0.95×n) 取第 n 个；
 * - 请求吞吐量：窗口内全部样本数 ÷ 窗口秒数；
 * - 成功报名 TPS：窗口内业务成功报名数 ÷ 窗口秒数（full 场景恒为 0）；
 * - 非预期错误率：断言失败样本数 ÷ 全部样本数。
 */

const fs = require('fs');

function parseCsvLine(line) {
  const cells = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { current += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else current += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { cells.push(current); current = ''; }
    else current += ch;
  }
  cells.push(current);
  return cells;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const rank = Math.max(1, Math.ceil(p * sorted.length));
  return sorted[Math.min(sorted.length - 1, rank - 1)];
}

function analyze(jtlPath, { rampSeconds = 0, scenario = 'query' } = {}) {
  const text = fs.readFileSync(jtlPath, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) throw new Error(`JTL 为空：${jtlPath}`);
  const header = parseCsvLine(lines[0]);
  const index = Object.fromEntries(header.map((name, i) => [name, i]));
  const required = ['timeStamp', 'elapsed', 'label', 'success'];
  for (const key of required) {
    if (index[key] === undefined) throw new Error(`JTL 缺少列 ${key}：${jtlPath}`);
  }

  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = parseCsvLine(lines[i]);
    const row = {
      ts: Number(cells[index.timeStamp]),
      elapsed: Number(cells[index.elapsed]),
      label: cells[index.label],
      responseCode: index.responseCode !== undefined ? cells[index.responseCode] : '',
      success: String(cells[index.success]).toLowerCase() === 'true',
      allThreads: index.allThreads !== undefined ? Number(cells[index.allThreads]) : 0,
      grpThreads: index.grpThreads !== undefined ? Number(cells[index.grpThreads]) : 0
    };
    if (Number.isFinite(row.ts) && Number.isFinite(row.elapsed)) rows.push(row);
  }
  if (!rows.length) throw new Error(`JTL 无有效样本：${jtlPath}`);

  rows.sort((a, b) => a.ts - b.ts);
  const firstTs = rows[0].ts;
  const lastTs = Math.max(...rows.map((row) => row.ts + row.elapsed));
  const windowStart = firstTs + Math.max(0, rampSeconds) * 1000;
  const inWindow = rows.filter((row) => row.ts >= windowStart);
  const windowSeconds = Math.max(0.001, (lastTs - windowStart) / 1000);
  const samples = inWindow.length;

  const passed = inWindow.filter((row) => row.success);
  const failed = inWindow.filter((row) => !row.success);
  const elapsedAllSamples = inWindow.map((row) => row.elapsed).sort((a, b) => a - b);

  // 业务分类：success.jmx 的断言通过=成功报名；full.jmx 的断言通过=预期拒绝；
  // lastseat.jmx（末位名额争抢）同一轮既有 201 成功，也有 409 预期拒绝。
  const responseCodes = {};
  for (const row of inWindow) {
    responseCodes[row.responseCode] = (responseCodes[row.responseCode] || 0) + 1;
  }
  let expectedRejects = 0;
  let successEnrollments = 0;
  if (scenario === 'full') {
    expectedRejects = passed.length;
  } else if (scenario === 'success') {
    successEnrollments = passed.length;
  } else if (scenario === 'lastseat') {
    successEnrollments = passed.filter((row) => row.responseCode === '201').length;
    expectedRejects = passed.filter((row) => row.responseCode === '409').length;
  } else if (scenario === 'mixed') {
    // 混合业务 50/20/30：成功报名只统计 MIX_enroll 的 201
    successEnrollments = passed.filter((row) =>
      row.label === 'MIX_enroll' && row.responseCode === '201').length;
  }

  const perLabel = {};
  for (const row of inWindow) {
    if (!perLabel[row.label]) {
      perLabel[row.label] = { label: row.label, samples: 0, passed: 0, failed: 0, elapsed: [] };
    }
    const item = perLabel[row.label];
    item.samples += 1;
    if (row.success) { item.passed += 1; item.elapsed.push(row.elapsed); } else item.failed += 1;
  }
  for (const item of Object.values(perLabel)) {
    item.elapsed.sort((a, b) => a - b);
    item.averageMs = item.elapsed.length
      ? Number((item.elapsed.reduce((sum, v) => sum + v, 0) / item.elapsed.length).toFixed(2))
      : 0;
    item.p95Ms = percentile(item.elapsed, 0.95);
    item.maxMs = item.elapsed[item.elapsed.length - 1] || 0;
    delete item.elapsed;
  }

  // 每秒时间桶，用于绘制时间线。
  const buckets = new Map();
  for (const row of inWindow) {
    const key = Math.floor((row.ts - windowStart) / 1000);
    if (!buckets.has(key)) buckets.set(key, { second: key, samples: 0, passed: 0, failed: 0, elapsed: [] });
    const bucket = buckets.get(key);
    bucket.samples += 1;
    if (row.success) { bucket.passed += 1; bucket.elapsed.push(row.elapsed); } else bucket.failed += 1;
  }
  const timeline = [...buckets.values()].sort((a, b) => a.second - b.second).map((bucket) => ({
    second: bucket.second,
    samples: bucket.samples,
    passed: bucket.passed,
    failed: bucket.failed,
    averageMs: bucket.elapsed.length
      ? Number((bucket.elapsed.reduce((sum, v) => sum + v, 0) / bucket.elapsed.length).toFixed(2))
      : 0,
    p95Ms: percentile(bucket.elapsed.sort((a, b) => a - b), 0.95)
  }));

  const avg = elapsedAllSamples.length
    ? elapsedAllSamples.reduce((sum, v) => sum + v, 0) / elapsedAllSamples.length
    : 0;
  const activeThreads = inWindow.map((row) => row.allThreads).filter((v) => v > 0);

  return {
    jtl: jtlPath,
    scenario,
    rampSeconds,
    firstSampleAt: new Date(firstTs).toISOString(),
    stableWindowStartAt: new Date(windowStart).toISOString(),
    lastSampleAt: new Date(lastTs).toISOString(),
    windowSeconds: Number(windowSeconds.toFixed(2)),
    samples,
    samplesBeforeWindow: rows.length - samples,
    passedSamples: passed.length,
    failedSamples: failed.length,
    expectedRejects,
    successEnrollments,
    responseCodes,
    successTps: Number((successEnrollments / windowSeconds).toFixed(2)),
    requestThroughput: Number((samples / windowSeconds).toFixed(2)),
    unexpectedErrorRate: samples ? Number((failed.length / samples * 100).toFixed(3)) : 0,
    averageMs: Number(avg.toFixed(2)),
    medianMs: percentile(elapsedAllSamples, 0.5),
    p90Ms: percentile(elapsedAllSamples, 0.9),
    p95Ms: percentile(elapsedAllSamples, 0.95),
    p99Ms: percentile(elapsedAllSamples, 0.99),
    maxMs: elapsedAllSamples[elapsedAllSamples.length - 1] || 0,
    minMs: elapsedAllSamples[0] || 0,
    activeThreads: {
      max: activeThreads.length ? Math.max(...activeThreads) : 0,
      average: activeThreads.length
        ? Number((activeThreads.reduce((sum, v) => sum + v, 0) / activeThreads.length).toFixed(1))
        : 0
    },
    perLabel,
    timeline
  };
}

function main() {
  const args = process.argv.slice(2);
  const jtl = args[0];
  if (!jtl) {
    console.error('用法：node scripts/analyze-jtl.js <jtl> [--ramp 3] [--scenario success|full|query] [--out metrics.json]');
    process.exit(1);
  }
  const get = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : fallback;
  };
  const result = analyze(jtl, {
    rampSeconds: Number(get('ramp', 0)),
    scenario: get('scenario', 'query')
  });
  const out = get('out', null);
  const text = JSON.stringify(result, null, 2);
  if (out) fs.writeFileSync(out, text, 'utf8');
  console.log(text);
}

if (require.main === module) main();

module.exports = { analyze, percentile, parseCsvLine };
