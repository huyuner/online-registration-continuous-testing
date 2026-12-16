'use strict';

/**
 * CSV 数据驱动测试。
 *
 * 数据文件：tests/datasets/数据驱动报名用例.csv
 * 每条用例自带前置报名人数、输入和预期结果；执行前先恢复演示学员与班次状态，
 * 因此用例之间互不影响，可以单独重跑，也可以整表重跑。
 *
 * 执行方式：
 *   npm run test:data
 *   node tests/data-driven/run-cases.js tests/datasets/数据驱动报名用例.csv
 */

const fs = require('fs');
const path = require('path');
const pool = require('../../lib/db');
const { resetClass } = require('../../db/seed');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const DEFAULT_CSV = path.join(__dirname, '..', 'datasets', '数据驱动报名用例.csv');
const TEST_ACTORS = ['student001', 'student002', 'student003'];
const PASSWORDS = { admin: 'admin123' };

const results = [];
const touched = new Set();

/* ------------------------------------------------------------------ CSV */

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const header = rows.shift().map((name) => name.trim());
  return rows
    .filter((cells) => cells.some((cell) => cell !== ''))
    .map((cells) => {
      const record = {};
      header.forEach((name, index) => {
        record[name] = cells[index] === undefined ? '' : cells[index];
      });
      return record;
    });
}

function loadCases(file) {
  const text = fs.readFileSync(file, 'utf8');
  return parseCsv(text);
}

/* --------------------------------------------------------------- HTTP */

async function call(method, pathname, { body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;

  const response = await fetch(BASE + pathname, {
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

async function login(studentNo) {
  const response = await call('POST', '/api/auth/login', {
    body: { studentNo, password: PASSWORDS[studentNo] || '123456' }
  });
  if (response.status !== 200) {
    throw new Error(`登录失败：${studentNo}（${response.status}）`);
  }
  return response.cookie;
}

/* ---------------------------------------------------------------- DB */

async function classIdOf(classCode) {
  const [rows] = await pool.query(
    'SELECT id FROM class_sessions WHERE class_code = ?',
    [classCode]
  );
  return rows.length ? rows[0].id : null;
}

async function stateOf(classCode) {
  const [rows] = await pool.query(
    `SELECT cs.booked,
            (SELECT COUNT(*) FROM enrollments e
             WHERE e.class_id = cs.id AND e.status = 'confirmed') AS records
     FROM class_sessions cs WHERE cs.class_code = ?`,
    [classCode]
  );
  if (rows.length === 0) return { booked: null, records: null };
  return { booked: Number(rows[0].booked), records: Number(rows[0].records) };
}

async function notificationOf(enrollmentId) {
  const [rows] = await pool.query(
    'SELECT status FROM notifications WHERE enrollment_id = ? ORDER BY id DESC LIMIT 1',
    [enrollmentId]
  );
  return rows.length ? rows[0].status : null;
}

/** 清掉演示学员的报名并校正 booked，避免上一条用例影响时间冲突等判断。 */
async function resetActors() {
  await pool.query(
    `DELETE e FROM enrollments e JOIN users u ON u.id = e.user_id
     WHERE u.student_no IN (?, ?, ?)`,
    TEST_ACTORS
  );
  await pool.query(
    `UPDATE class_sessions cs
     SET booked = (SELECT COUNT(*) FROM enrollments e
                   WHERE e.class_id = cs.id AND e.status = 'confirmed')`
  );
}

async function restoreStatuses() {
  await pool.query("UPDATE courses SET status = 'open'");
  await pool.query("UPDATE class_sessions SET status = 'open'");
}

/** 记录执行前的报名人数，跑完整表后按原值还原，避免污染后续测试。 */
async function snapshotBooked() {
  const [rows] = await pool.query('SELECT class_code, booked FROM class_sessions');
  return Object.fromEntries(rows.map((row) => [row.class_code, Number(row.booked)]));
}

async function restoreBooked(baseline) {
  for (const classCode of touched) {
    const target = baseline[classCode];
    if (target === undefined) continue;
    await resetClass(pool, classCode, target);
  }
}

/* ------------------------------------------------------------ actions */

async function runAction(row, cookies) {
  const classId = await classIdOf(row.class_code);
  if (classId === null && row.action !== 'cancel_missing') {
    return { response: { status: 404, data: { code: 'CLASS_NOT_FOUND' } }, enrollmentId: null };
  }
  const phone = row.phone;
  const age = row.age === '' ? '' : Number(row.age);
  const payload = { classId, phone, age };

  switch (row.action) {
    case 'enroll':
      return { response: await call('POST', '/api/enrollments', { cookie: cookies[row.student_no], body: payload }) };

    case 'enroll_admin':
      return { response: await call('POST', '/api/enrollments', { cookie: cookies.admin, body: payload }) };

    case 'cancel_self': {
      const created = await call('POST', '/api/enrollments', { cookie: cookies[row.student_no], body: payload });
      if (created.status !== 201) return { response: created, enrollmentId: null };
      const cancelled = await call('DELETE', `/api/enrollments/${created.data.enrollmentId}`, {
        cookie: cookies[row.student_no]
      });
      return { response: cancelled, enrollmentId: null };
    }

    case 'cancel_other': {
      const cancelled = await call('DELETE', `/api/enrollments/${row.preEnrollmentId}`, {
        cookie: cookies[row.student_no]
      });
      return { response: cancelled, enrollmentId: null };
    }

    case 'cancel_missing':
      return {
        response: await call('DELETE', '/api/enrollments/99999999', { cookie: cookies[row.student_no] })
      };

    case 'enroll_after_cancel': {
      const first = await call('POST', '/api/enrollments', { cookie: cookies[row.student_no], body: payload });
      if (first.status !== 201) return { response: first };
      await call('DELETE', `/api/enrollments/${first.data.enrollmentId}`, { cookie: cookies[row.student_no] });
      const second = await call('POST', '/api/enrollments', { cookie: cookies[row.student_no], body: payload });
      return { response: second };
    }

    default:
      throw new Error(`未知 action：${row.action}`);
  }
}

/* --------------------------------------------------------------- main */

async function prepare(row) {
  await restoreStatuses();
  await resetActors();

  const bookedBefore = Number(row.booked_before);
  touched.add(row.class_code);
  await resetClass(pool, row.class_code, bookedBefore);

  const preClass = row.pre_class || row.class_code;
  if (row.pre_enroll && preClass !== row.class_code && row.pre_booked !== '') {
    touched.add(preClass);
    await resetClass(pool, preClass, Number(row.pre_booked));
  }

  let preEnrollmentId = null;
  if (row.pre_enroll) {
    const preClassId = await classIdOf(preClass);
    const created = await call('POST', '/api/enrollments', {
      cookie: await login(row.pre_enroll),
      body: { classId: preClassId, phone: row.pre_phone, age: 20 }
    });
    if (created.status !== 201) {
      throw new Error(`前置报名失败：${created.status} ${created.data.code || ''}`);
    }
    preEnrollmentId = created.data.enrollmentId;
  }

  if (row.setup === 'close_course') {
    await pool.query(
      `UPDATE courses SET status = 'closed'
       WHERE id = (SELECT course_id FROM class_sessions WHERE class_code = ?)`,
      [row.class_code]
    );
  } else if (row.setup === 'close_class') {
    await pool.query("UPDATE class_sessions SET status = 'closed' WHERE class_code = ?", [row.class_code]);
  }

  return { preEnrollmentId };
}

async function main() {
  const file = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_CSV;
  const cases = loadCases(file);

  console.log('在线培训报名系统 · CSV 数据驱动测试');
  console.log(`数据文件：${file}`);
  console.log(`用例总数：${cases.length}`);

  const cookies = {
    student001: await login('student001'),
    student002: await login('student002'),
    student003: await login('student003'),
    admin: await login('admin')
  };
  const baseline = await snapshotBooked();

  for (const row of cases) {
    const detail = [];
    let pass = false;

    try {
      const setup = await prepare(row);
      row.preEnrollmentId = setup.preEnrollmentId;

      const { response } = await runAction(row, cookies);
      const state = await stateOf(row.class_code);
      const code = response.data && response.data.code ? response.data.code : '';
      const notify = response.data && response.data.enrollmentId
        ? await notificationOf(response.data.enrollmentId)
        : null;

      const checks = [
        ['status', response.status, Number(row.expected_status)],
        ['code', code, row.expected_code],
        ['booked', state.booked, Number(row.expected_booked)],
        ['records=booked', state.records, state.booked]
      ];
      if (row.expected_notify) checks.push(['notification', notify, row.expected_notify]);
      if (row.expected_reg) checks.push(['regNo', response.data && response.data.regNo, row.expected_reg]);

      pass = checks.every(([, actual, expected]) => actual === expected);
      for (const [name, actual, expected] of checks) {
        if (actual !== expected) detail.push(`${name}: 期望 ${expected}，实际 ${actual}`);
      }
    } catch (error) {
      detail.push(error.message);
    } finally {
      try { await restoreStatuses(); } catch { /* ignore */ }
    }

    results.push({ id: row.case_id, req: row.req_id, category: row.category, pass });
    console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${row.case_id} ${row.req_id} ${row.category} ${row.action}`
      + `${detail.length ? ` :: ${detail.join('；')}` : ''}`);
  }

  await resetActors();
  await restoreStatuses();
  await restoreBooked(baseline);

  const passed = results.filter((item) => item.pass).length;
  console.log(`\n数据驱动测试完成：通过 ${passed} 项，失败 ${results.length - passed} 项`);
  await pool.end();
  process.exit(passed === results.length ? 0 : 1);
}

main().catch(async (error) => {
  console.error('[FATAL]', error);
  try { await pool.end(); } catch { /* ignore */ }
  process.exit(1);
});
