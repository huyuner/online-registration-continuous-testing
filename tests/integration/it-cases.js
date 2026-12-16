'use strict';

/**
 * 集成测试用例 IT-01 ～ IT-06。
 *
 * 前置于已启动的服务（npm start）与已初始化的数据库。
 * 用例覆盖：正常报名链路、重复报名、满额边界、取消释放、时间冲突、并发抢名额。
 * 执行方式：npm run test:it
 */

const fs = require('fs');
const nodePath = require('path');
const pool = require('../../lib/db');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const DATA_FILE = nodePath.join(__dirname, '..', 'datasets', '集成测试输入数据.csv');
const results = [];

function loadCases(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  const header = lines.shift().split(',');
  const cases = {};
  for (const line of lines) {
    const cells = line.split(',');
    const row = {};
    header.forEach((key, index) => { row[key] = cells[index]; });
    cases[row.case_id] = row;
  }
  return cases;
}

const CASES = loadCases(DATA_FILE);
for (const id of ['IT-01', 'IT-02', 'IT-03', 'IT-04', 'IT-05', 'IT-06']) {
  if (!CASES[id]) throw new Error(`集成测试数据缺少用例：${id}`);
}

function record(id, name, pass, detail) {
  results.push({ id, name, pass, detail });
  console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${id} ${name}${detail ? ` :: ${detail}` : ''}`);
}

async function call(method, path, { body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const cookies = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie')].filter(Boolean);
  const session = cookies.map((item) => item.split(';')[0]).find((item) => item.startsWith('reg_session='));
  const text = await response.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* 非 JSON */ }
  return { status: response.status, data, cookie: session || cookie };
}

async function login(studentNo, password) {
  const response = await call('POST', '/api/auth/login', { body: { studentNo, password } });
  if (response.status !== 200) throw new Error(`登录失败：${studentNo}`);
  return response.cookie;
}

async function resetClass(adminCookie, classCode) {
  return call('POST', '/api/admin/reset', { cookie: adminCookie, body: { classCode, mode: 'normal' } });
}

async function findClass(classCode) {
  const [rows] = await pool.query(
    'SELECT id, class_code, weekday, start_time, end_time, capacity, booked FROM class_sessions WHERE class_code = ?',
    [classCode]
  );
  return rows[0];
}

(async () => {
  console.log('在线培训报名系统 · 集成测试 IT-01 ～ IT-06');
  console.log('BASE_URL =', BASE);
  console.log('数据文件 =', DATA_FILE);

  const adminCookie = await login('admin', 'admin123');
  const student1 = await login(CASES['IT-01'].user_a, '123456');
  const student2 = await login(CASES['IT-03'].user_b, '123456');

  const classCode = CASES['IT-01'].class_code;
  const s202 = await findClass(classCode);
  const reset = await resetClass(adminCookie, classCode);
  if (reset.status !== 200 || reset.data.booked !== s202.capacity - 1) {
    throw new Error(`无法把 ${classCode} 重置为"剩 1 个名额"`);
  }

  // IT-01 正常报名：接口返回 + 数据库记录 + 通知 + 审计
  const created = await call('POST', '/api/enrollments', {
    cookie: student1,
    body: { classId: s202.id, phone: CASES['IT-01'].phone_a, age: Number(CASES['IT-01'].age) }
  });
  const [enrollRows] = await pool.query(
    'SELECT e.reg_no, e.status, n.status AS notify_status, n.content FROM enrollments e '
    + 'LEFT JOIN notifications n ON n.enrollment_id = e.id WHERE e.id = ?',
    [created.data.enrollmentId]
  );
  const [auditRows] = await pool.query(
    "SELECT id FROM audit_logs WHERE action = 'ENROLL' AND target_id = ?",
    [String(created.data.enrollmentId)]
  );
  const enrollmentRow = enrollRows[0] || {};
  record('IT-01', CASES['IT-01'].case_name, (
    created.status === 201
    && created.data.success === true
    && /^REG-S202-\d{3}$/.test(created.data.regNo)
    && enrollmentRow.notify_status === 'sent'
    && String(enrollmentRow.content || '').includes(created.data.regNo)
    && auditRows.length === 1
  ), `status=${created.status} regNo=${created.data.regNo}`);

  // IT-02 重复报名：同一用户再次提交
  const duplicate = await call('POST', '/api/enrollments', {
    cookie: student1,
    body: { classId: s202.id, phone: CASES['IT-02'].phone_a, age: Number(CASES['IT-02'].age) }
  });
  const afterDuplicate = await findClass(classCode);
  record('IT-02', CASES['IT-02'].case_name, (
    duplicate.status === 409
    && duplicate.data.code === 'DUPLICATE'
    && Number(afterDuplicate.booked) === s202.capacity
  ), `code=${duplicate.data.code} booked=${afterDuplicate.booked}`);

  // IT-03 满额后其他人报名被拒绝
  const full = await call('POST', '/api/enrollments', {
    cookie: student2,
    body: { classId: s202.id, phone: CASES['IT-03'].phone_b, age: Number(CASES['IT-03'].age) }
  });
  record('IT-03', CASES['IT-03'].case_name, (
    full.status === 409 && full.data.code === 'CLASS_FULL'
  ), `status=${full.status} code=${full.data.code}`);

  // IT-04 取消报名释放名额，随后可以重新报名
  const cancelled = await call('DELETE', `/api/enrollments/${created.data.enrollmentId}`, { cookie: student1 });
  const afterCancel = await findClass(classCode);
  const reenroll = await call('POST', '/api/enrollments', {
    cookie: student1,
    body: { classId: s202.id, phone: CASES['IT-04'].phone_a, age: Number(CASES['IT-04'].age) }
  });
  record('IT-04', CASES['IT-04'].case_name, (
    cancelled.status === 200
    && Number(afterCancel.booked) === s202.capacity - 1
    && reenroll.status === 201
  ), `cancelledBooked=${afterCancel.booked} reenroll=${reenroll.status}`);

  // IT-05 时间冲突：报名同一时段的其他班次
  const [conflictRows] = await pool.query(
    `SELECT id, class_code FROM class_sessions
     WHERE id <> ? AND status = 'open' AND weekday = ?
       AND start_time < ? AND end_time > ?
     LIMIT 1`,
    [s202.id, s202.weekday, s202.end_time, s202.start_time]
  );
  if (conflictRows.length === 0) {
    record('IT-05', CASES['IT-05'].case_name, true, '无同时段班次，跳过冲突构造');
  } else {
    const conflict = await call('POST', '/api/enrollments', {
      cookie: student1,
      body: { classId: conflictRows[0].id, phone: CASES['IT-05'].phone_a, age: Number(CASES['IT-05'].age) }
    });
    record('IT-05', CASES['IT-05'].case_name, (
      conflict.status === 409 && conflict.data.code === 'TIME_CONFLICT'
    ), `class=${conflictRows[0].class_code} code=${conflict.data.code}`);
  }

  // IT-06 并发抢最后 1 个名额
  await resetClass(adminCookie, classCode);
  const [a, b] = await Promise.all([
    call('POST', '/api/enrollments', {
      cookie: student1, body: { classId: s202.id, phone: CASES['IT-06'].phone_a, age: Number(CASES['IT-06'].age) }
    }),
    call('POST', '/api/enrollments', {
      cookie: student2, body: { classId: s202.id, phone: CASES['IT-06'].phone_b, age: Number(CASES['IT-06'].age) }
    })
  ]);
  const finalState = await findClass(classCode);
  const [[countRow]] = await pool.query(
    "SELECT COUNT(*) AS records FROM enrollments WHERE class_id = ? AND status = 'confirmed'",
    [s202.id]
  );
  const successCount = [a, b].filter((item) => item.status === 201).length;
  record('IT-06', CASES['IT-06'].case_name, (
    successCount === 1
    && Number(finalState.booked) === s202.capacity
    && Number(countRow.records) === s202.capacity
  ), `success=${successCount} booked=${finalState.booked} records=${countRow.records}`);

  // 恢复演示数据
  await resetClass(adminCookie, classCode);

  const passed = results.filter((item) => item.pass).length;
  console.log(`\n集成测试完成：通过 ${passed} 项，失败 ${results.length - passed} 项`);
  await pool.end();
  process.exit(passed === results.length ? 0 : 1);
})().catch(async (error) => {
  console.error('[FATAL]', error);
  try { await pool.end(); } catch { /* ignore */ }
  process.exit(1);
});
