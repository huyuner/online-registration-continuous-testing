'use strict';

/**
 * 性能实验接口回归（需以 PERF_MODE=1 启动服务）。
 * 覆盖：复位、查询、成功报名、重复报名、满员拒绝、一致性核查、资源指标。
 */

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const stamp = Date.now().toString().slice(-7);
let passed = 0;
let failed = 0;

function ok(condition, label, detail) {
  if (condition) {
    passed += 1;
    console.log(`  [PASS] ${label}`);
  } else {
    failed += 1;
    console.log(`  [FAIL] ${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
  }
}

async function request(method, path, body) {
  const response = await fetch(BASE + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* text */ }
  return { status: response.status, data };
}

function user(index) {
  return {
    studentNo: `perf${stamp}${index}`,
    name: `性能测试${index}`,
    phone: `13${stamp.slice(-6)}${String(index).padStart(3, '0')}`.slice(0, 11),
    age: 20 + index
  };
}

async function main() {
  console.log(`性能接口回归：${BASE}\n`);

  const health = await request('GET', '/api/health');
  ok(health.status === 200 && health.data.success === true, 'PERF-00 服务健康检查');

  const reset = await request('POST', '/api/perf/reset', { capacity: 50 });
  ok(reset.status === 200 && reset.data.reset === true && reset.data.capacity === 50,
    'PERF-01 复位性能班次容量为 50', reset.data);

  const empty = await request('GET', '/api/perf/check');
  ok(empty.status === 200 && empty.data.records === 0
    && empty.data.currentPeople === 0 && empty.data.consistent === true,
    'PERF-02 复位后 records/currentPeople 均为 0', empty.data);

  const query = await request('GET', '/api/perf/query/courses');
  ok(query.status === 200 && query.data.success === true && Array.isArray(query.data.courses)
    && query.data.courses.length >= 8, 'PERF-03 课程查询返回开放课程', query.data.courses?.length);

  const first = user(1);
  const created = await request('POST', '/api/perf/enroll', first);
  ok(created.status === 201 && created.data.success === true && created.data.message === '报名成功',
    'PERF-04 新性能账号报名成功并生成报名号', created.data);

  const afterOne = await request('GET', '/api/perf/check');
  ok(afterOne.data.records === 1 && afterOne.data.currentPeople === 1
    && afterOne.data.duplicates === 0 && afterOne.data.consistent === true,
    'PERF-05 报名后 records=currentPeople=1 且无重复', afterOne.data);

  const duplicate = await request('POST', '/api/perf/enroll', first);
  ok(duplicate.status === 409 && duplicate.data.code === 'DUPLICATE',
    'PERF-06 同一账号重复报名被拒绝', duplicate.data);

  const resetFull = await request('POST', '/api/perf/reset', { capacity: 0 });
  ok(resetFull.status === 200 && resetFull.data.capacity === 0, 'PERF-07 复位容量为 0');

  const full = await request('POST', '/api/perf/enroll', user(2));
  ok(full.status === 409 && full.data.code === 'CLASS_FULL'
    && String(full.data.message).includes('名额已满'),
    'PERF-08 名额已满返回 409 CLASS_FULL', full.data);

  const afterFull = await request('GET', '/api/perf/check');
  ok(afterFull.data.records === 0 && afterFull.data.currentPeople === 0
    && afterFull.data.consistent === true,
    'PERF-09 满员拒绝后不产生报名记录', afterFull.data);

  const metrics = await request('GET', '/api/perf/metrics');
  ok(metrics.status === 200 && metrics.data.success === true
    && typeof metrics.data.processCpuPercent === 'number'
    && typeof metrics.data.rssMb === 'number'
    && typeof metrics.data.eventLoopLagMs === 'number',
    'PERF-10 资源指标接口返回 CPU/内存/事件循环延迟', metrics.data);

  const cleanup = await request('POST', '/api/perf/reset', { capacity: 100000 });
  ok(cleanup.status === 200 && cleanup.data.capacity === 100000, 'PERF-11 恢复容量 100000');

  console.log(`\n结果：${passed} 通过，${failed} 失败`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error('[perf-test] 失败：', error.message);
  process.exitCode = 1;
});
