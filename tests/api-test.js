'use strict';

/**
 * 在线培训报名系统 V2.0 · 接口回归测试
 *
 * 前置条件：
 *   1. MySQL 已初始化（npm run init-db）；
 *   2. 服务已启动（npm start）；
 *   3. 执行 npm test。
 *
 * 测试会重置 S202 为 29/30，并在结束后恢复该状态；
 * 过程中创建的测试账号、测试课程会被清理。
 */

const pool = require('../lib/db');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const stamp = Date.now().toString().slice(-8);
const TEST_STUDENT_NO = `tapi_${stamp}`;
const TEST_PHONE = '13700000099';
const TEST_COURSE_CODE = `T${stamp}`;
const TEST_CLASS_CODE = `TC${stamp}`;

let passed = 0;
let failed = 0;
const failures = [];

function ok(condition, label, detail) {
  if (condition) {
    passed += 1;
    console.log(`  [PASS] ${label}`);
  } else {
    failed += 1;
    const message = detail === undefined ? label : `${label} :: ${JSON.stringify(detail)}`;
    failures.push(message);
    console.log(`  [FAIL] ${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
  }
}

function section(title) {
  console.log(`\n=== ${title} ===`);
}

async function request(method, path, { body, cookie, binary = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;

  const response = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  const setCookies = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie')].filter(Boolean);
  const session = setCookies
    .map((item) => item.split(';')[0])
    .find((item) => item.startsWith('reg_session='));

  let data;
  if (binary) {
    data = Buffer.from(await response.arrayBuffer());
  } else {
    const text = await response.text();
    data = text;
    try { data = JSON.parse(text); } catch { /* CSV / HTML */ }
  }

  return {
    status: response.status,
    data,
    cookie: session || cookie,
    headers: response.headers
  };
}

async function login(studentNo, password) {
  return request('POST', '/api/auth/login', { body: { studentNo, password } });
}

async function findClass(cookie, courseCode, classCode) {
  const list = await request('GET', '/api/courses', { cookie });
  const course = list.data.courses.find((item) => item.course_code === courseCode);
  if (!course) throw new Error(`课程 ${courseCode} 不存在`);
  const detail = await request('GET', `/api/courses/${course.id}`, { cookie });
  const cls = detail.data.classes.find((item) => item.class_code === classCode);
  if (!cls) throw new Error(`班次 ${classCode} 不存在`);
  return { course, detail: detail.data, cls };
}

async function cleanup() {
  const [users] = await pool.query('SELECT id FROM users WHERE student_no = ?', [TEST_STUDENT_NO]);
  for (const user of users) {
    await pool.query('DELETE FROM audit_logs WHERE actor_id = ?', [user.id]);
    await pool.query('DELETE FROM users WHERE id = ?', [user.id]);
  }

  const [courses] = await pool.query('SELECT id FROM courses WHERE course_code = ?', [TEST_COURSE_CODE]);
  for (const course of courses) {
    const [classes] = await pool.query('SELECT id FROM class_sessions WHERE course_id = ?', [course.id]);
    for (const cls of classes) {
      await pool.query('DELETE FROM audit_logs WHERE target_type = ? AND target_id = ?', ['class', cls.id]);
      await pool.query('DELETE FROM class_sessions WHERE id = ?', [cls.id]);
    }
    await pool.query('DELETE FROM audit_logs WHERE target_type = ? AND target_id = ?', ['course', course.id]);
    await pool.query('DELETE FROM courses WHERE id = ?', [course.id]);
  }
}

(async () => {
  console.log('在线培训报名系统 V2.0 · 接口回归测试');
  console.log('BASE_URL =', BASE);
  console.log('测试账号 =', TEST_STUDENT_NO, '/ 测试课程 =', TEST_COURSE_CODE);

  let adminCookie = '';
  let studentCookie = '';
  let student2Cookie = '';
  let s202 = null;
  let s204 = null;
  let s205 = null;

  try {
    section('1. 健康检查');
    const health = await request('GET', '/api/health');
    ok(health.status === 200, '健康检查返回 200', health.data);
    ok(health.data.database === 'connected', '数据库连接正常', health.data);

    section('2. 注册与登录');
    const registered = await request('POST', '/api/auth/register', {
      body: {
        studentNo: TEST_STUDENT_NO,
        name: '接口测试',
        phone: TEST_PHONE,
        age: 21,
        password: 'test123456'
      }
    });
    ok(registered.status === 201, '新用户注册成功', registered.data);
    ok(registered.data.user && registered.data.user.studentNo === TEST_STUDENT_NO, '注册后返回用户信息', registered.data);

    const duplicateRegister = await request('POST', '/api/auth/register', {
      body: {
        studentNo: TEST_STUDENT_NO,
        name: '接口测试',
        phone: TEST_PHONE,
        age: 21,
        password: 'test123456'
      }
    });
    ok(duplicateRegister.status === 409 && duplicateRegister.data.code === 'DUPLICATE_STUDENT_NO', '重复学号注册被拒绝', duplicateRegister.data);

    const badLogin = await login(TEST_STUDENT_NO, 'wrong-password');
    ok(badLogin.status === 401 && badLogin.data.code === 'INVALID_CREDENTIALS', '错误密码登录被拒绝', badLogin.data);

    const adminLogin = await login('admin', 'admin123');
    ok(adminLogin.status === 200 && adminLogin.data.user.role === 'admin', '管理员登录成功', adminLogin.data);
    adminCookie = adminLogin.cookie;

    const studentLogin = await login('student001', '123456');
    ok(studentLogin.status === 200 && studentLogin.data.user.role === 'student', '学生 student001 登录成功', studentLogin.data);
    studentCookie = studentLogin.cookie;

    const student2Login = await login('student002', '123456');
    ok(student2Login.status === 200, '学生 student002 登录成功', student2Login.data);
    student2Cookie = student2Login.cookie;

    const me = await request('GET', '/api/auth/me', { cookie: studentCookie });
    ok(me.status === 200 && me.data.user.studentNo === 'student001', '会话 Cookie 可读取当前用户', me.data);

    section('3. 课程与班次浏览');
    const courseList = await request('GET', '/api/courses', { cookie: studentCookie });
    ok(courseList.status === 200 && courseList.data.courses.length >= 4, '课程列表返回至少 4 门课程', courseList.data);
    ok(Array.isArray(courseList.data.categories) && courseList.data.categories.length >= 1, '课程类别列表非空', courseList.data.categories);

    const target = await findClass(studentCookie, 'C101', 'S202');
    s202 = target.cls;
    const s204Target = await findClass(studentCookie, 'C102', 'S204');
    s204 = s204Target.cls;
    const s205Target = await findClass(studentCookie, 'C103', 'S205');
    s205 = s205Target.cls;
    ok(s202.capacity === 30, 'S202 容量为 30', s202);
    ok(s204.capacity === 20, 'S204 容量为 20', s204);

    const reset = await request('POST', '/api/admin/reset', {
      cookie: adminCookie,
      body: { classCode: 'S202', mode: 'normal' }
    });
    ok(reset.status === 200 && reset.data.booked === 29 && reset.data.remaining === 1, '重置 S202 为 29/30', reset.data);

    const eligibility = await request('GET', `/api/classes/${s202.id}/eligibility`, { cookie: studentCookie });
    ok(eligibility.status === 200 && eligibility.data.eligibility.eligible === true, 'S202 当前可报名', eligibility.data);

    section('4. 正常报名与约束');
    const enrolled = await request('POST', '/api/enrollments', {
      cookie: studentCookie,
      body: { classId: s202.id, phone: '13800000001', age: 20 }
    });
    ok(enrolled.status === 201, 'student001 抢到最后 1 个名额', enrolled.data);
    ok(/^REG-S202-\d{3}$/.test(enrolled.data.regNo || ''), '生成唯一报名号', enrolled.data.regNo);
    ok(enrolled.data.booked === 30 && enrolled.data.remaining === 0, '报名后容量变为 30/30', enrolled.data);
    const enrollmentId = enrolled.data.enrollmentId;

    const duplicate = await request('POST', '/api/enrollments', {
      cookie: studentCookie,
      body: { classId: s202.id, phone: '13800000001', age: 20 }
    });
    ok(duplicate.status === 409 && duplicate.data.code === 'DUPLICATE', '重复报名同一班次被拒绝', duplicate.data);

    const full = await request('POST', '/api/enrollments', {
      cookie: student2Cookie,
      body: { classId: s202.id, phone: '13800000002', age: 22 }
    });
    ok(full.status === 409 && full.data.code === 'CLASS_FULL', '满员后报名被拒绝', full.data);

    const conflict = await request('POST', '/api/enrollments', {
      cookie: studentCookie,
      body: { classId: s205.id, phone: '13800000001', age: 20 }
    });
    ok(conflict.status === 409 && conflict.data.code === 'TIME_CONFLICT', '同一时段班次冲突被拒绝', conflict.data);

    const invalidPhone = await request('POST', '/api/enrollments', {
      cookie: studentCookie,
      body: { classId: s204.id, phone: '12345', age: 20 }
    });
    ok(invalidPhone.status === 400 && invalidPhone.data.code === 'VALIDATION_ERROR', '非法手机号被拒绝', invalidPhone.data);

    const invalidAge = await request('POST', '/api/enrollments', {
      cookie: studentCookie,
      body: { classId: s204.id, phone: '13800000001', age: 15 }
    });
    ok(invalidAge.status === 400 && invalidAge.data.code === 'VALIDATION_ERROR', '年龄边界外被拒绝', invalidAge.data);

    const notifications = await request('GET', '/api/notifications/my', { cookie: studentCookie });
    ok(notifications.status === 200 && notifications.data.notifications.some((item) => item.reg_no === enrolled.data.regNo), '报名成功后生成通知', notifications.data);

    section('5. 取消报名与权限');
    const secondEnroll = await request('POST', '/api/enrollments', {
      cookie: studentCookie,
      body: { classId: s204.id, phone: '13800000001', age: 20 }
    });
    ok(secondEnroll.status === 201, '同一学生可报名不冲突的 S204', secondEnroll.data);

    const cancelOther = await request('DELETE', `/api/enrollments/${secondEnroll.data.enrollmentId}`, { cookie: student2Cookie });
    ok(cancelOther.status === 403 && cancelOther.data.code === 'FORBIDDEN', '不能取消他人的报名', cancelOther.data);

    const canceled = await request('DELETE', `/api/enrollments/${secondEnroll.data.enrollmentId}`, { cookie: studentCookie });
    ok(canceled.status === 200 && canceled.data.booked === 3, '取消报名后名额立即释放', canceled.data);

    const otherCancel = await request('DELETE', `/api/enrollments/${enrollmentId}`, { cookie: student2Cookie });
    ok(otherCancel.status === 403, '报名归属校验仍然生效', otherCancel.data);

    const studentAdmin = await request('GET', '/api/admin/stats', { cookie: studentCookie });
    ok(studentAdmin.status === 403, '学生访问管理接口被拒绝', studentAdmin.data);

    const adminEnroll = await request('POST', '/api/enrollments', {
      cookie: adminCookie,
      body: { classId: s204.id, phone: '13800000000', age: 30 }
    });
    ok(adminEnroll.status === 403, '管理员不能代替学生报名', adminEnroll.data);

    section('6. 管理端课程与班次');
    const stats = await request('GET', '/api/admin/stats', { cookie: adminCookie });
    ok(stats.status === 200 && stats.data.stats.courses >= 4, '管理仪表盘统计可读取', stats.data);

    const duplicateCourse = await request('POST', '/api/admin/courses', {
      cookie: adminCookie,
      body: { courseCode: 'C101', title: '重复课程', teacher: '测试', credits: 2, category: '测试' }
    });
    ok(duplicateCourse.status === 409 && duplicateCourse.data.code === 'DUPLICATE_COURSE_CODE', '重复课程编号被拒绝', duplicateCourse.data);

    const createdCourse = await request('POST', '/api/admin/courses', {
      cookie: adminCookie,
      body: {
        courseCode: TEST_COURSE_CODE,
        title: '接口测试课程',
        teacher: '测试教师',
        credits: 1.5,
        category: '接口测试',
        description: '由 tests/api-test.js 自动创建，测试结束后删除'
      }
    });
    ok(createdCourse.status === 201 && createdCourse.data.courseId, '管理员可新增课程', createdCourse.data);

    const createdClass = await request('POST', '/api/admin/classes', {
      cookie: adminCookie,
      body: {
        courseId: createdCourse.data.courseId,
        classCode: TEST_CLASS_CODE,
        name: '接口测试班',
        weekday: 3,
        startTime: '10:00',
        endTime: '11:00',
        location: '测试楼-101',
        capacity: 5,
        semester: '2026秋'
      }
    });
    ok(createdClass.status === 201 && createdClass.data.classId, '管理员可新增班次', createdClass.data);

    const shrink = await request('PUT', `/api/admin/classes/${s202.id}`, {
      cookie: adminCookie,
      body: { capacity: 10 }
    });
    ok(shrink.status === 409 && shrink.data.code === 'CAPACITY_TOO_SMALL', '容量不能小于已报名人数', shrink.data);

    const classList = await request('GET', '/api/admin/classes', { cookie: adminCookie });
    ok(classList.status === 200 && classList.data.classes.length >= 7, '管理端班次列表可读取', classList.data.classes.length);

    const enrollList = await request('GET', '/api/admin/enrollments', { cookie: adminCookie });
    ok(enrollList.status === 200 && enrollList.data.total >= 30, '管理端报名记录可查询', enrollList.data.total);

    const csv = await request('GET', '/api/admin/enrollments.csv', { cookie: adminCookie, binary: true });
    const hasBom = Buffer.isBuffer(csv.data)
      && csv.data[0] === 0xef && csv.data[1] === 0xbb && csv.data[2] === 0xbf;
    ok(csv.status === 200 && hasBom, '报名记录 CSV 带 UTF-8 BOM', csv.data && csv.data.slice(0, 6));
    ok(String(csv.headers.get('content-type')).includes('text/csv'), 'CSV 响应类型正确', csv.headers.get('content-type'));

    const deleteClass = await request('DELETE', `/api/admin/classes/${createdClass.data.classId}`, { cookie: adminCookie });
    ok(deleteClass.status === 200, '无报名的班次可删除', deleteClass.data);

    const deleteCourse = await request('DELETE', `/api/admin/courses/${createdCourse.data.courseId}`, { cookie: adminCookie });
    ok(deleteCourse.status === 200, '课程可停用', deleteCourse.data);

    section('7. 并发抢名额');
    const concurrent = await request('POST', '/api/admin/concurrent-test', {
      cookie: adminCookie,
      body: { classCode: 'S202', userA: 'student001', userB: 'student002', delayMs: 80, reset: true }
    });
    ok(concurrent.status === 200, '并发测试接口返回 200', concurrent.data);
    ok(concurrent.data.verdict && concurrent.data.verdict.pass === true, '并发测试判定通过', concurrent.data.verdict);
    ok(concurrent.data.verdict.successCount === 1, '两人同时提交仅一人成功', concurrent.data.results);
    ok(concurrent.data.finalState.booked === 30, '最终已报名人数等于容量 30', concurrent.data.finalState);
    ok(concurrent.data.finalState.records === 30, '报名记录数与容量一致', concurrent.data.finalState);
    ok(concurrent.data.finalState.duplicateUsers === 0 && concurrent.data.finalState.duplicatePhones === 0, '无重复用户与重复手机号', concurrent.data.finalState);

    section('7.1 批量并发与数据集');
    const dataset = await request('POST', '/api/admin/concurrency/dataset', {
      cookie: adminCookie,
      body: { count: 20 }
    });
    ok(dataset.status === 200 && dataset.data.count === 20, '生成 20 个压测学生账号', dataset.data);
    ok(typeof dataset.data.csv === 'string' && dataset.data.csv.includes('load001'), '数据集 CSV 包含 load001', dataset.data.csv && dataset.data.csv.slice(0, 80));

    const invalidCount = await request('POST', '/api/admin/concurrency/load-test', {
      cookie: adminCookie,
      body: { count: 501 }
    });
    ok(invalidCount.status === 400, '并发人数超出 500 被拒绝', invalidCount.data);

    const loadTest = await request('POST', '/api/admin/concurrency/load-test', {
      cookie: adminCookie,
      body: { count: 20, delayMs: 80, shuffle: true }
    });
    ok(loadTest.status === 200, '批量并发接口返回 200', loadTest.data);
    ok(loadTest.data.verdict && loadTest.data.verdict.pass === true, '20 人批量并发判定通过', loadTest.data.verdict);
    ok(loadTest.data.summary.randomized === true, '批量并发按随机顺序提交', loadTest.data.summary);
    ok(loadTest.data.summary.successCount === 1, '20 人中仅 1 人成功', loadTest.data.summary);
    ok(loadTest.data.summary.fullCount === 19, '其余 19 人收到 CLASS_FULL', loadTest.data.summary);
    ok(loadTest.data.finalState.booked === 30 && loadTest.data.finalState.records === 30, '批量并发后仍为 30/30 且记录一致', loadTest.data.finalState);
    ok(loadTest.data.finalState.duplicateUsers === 0 && loadTest.data.finalState.duplicatePhones === 0, '批量并发无重复用户与手机号', loadTest.data.finalState);

    section('8. 数据库一致性');
    const dbStatus = await request('GET', '/api/admin/db-status', { cookie: adminCookie });
    ok(dbStatus.status === 200 && dbStatus.data.consistent === true, '六张表与班次容量整体一致', dbStatus.data);
    ok(dbStatus.data.classes.every((item) => item.booked === item.records), '每个班次 booked 等于报名记录数', dbStatus.data.classes);

    const audit = await request('GET', '/api/admin/audit-logs?limit=20', { cookie: adminCookie });
    ok(audit.status === 200 && audit.data.logs.length > 0, '审计日志可查询', audit.data.logs && audit.data.logs.length);

    section('9. 恢复演示数据');
    const restore = await request('POST', '/api/admin/reset', {
      cookie: adminCookie,
      body: { classCode: 'S202', mode: 'normal' }
    });
    ok(restore.status === 200 && restore.data.booked === 29, 'S202 恢复为 29/30', restore.data);
  } catch (error) {
    failed += 1;
    failures.push(`未捕获异常: ${error.stack || error.message}`);
    console.error('\n[ERROR]', error);
  } finally {
    try {
      await cleanup();
      console.log('\n[cleanup] 测试账号与测试课程已清理');
    } catch (error) {
      failed += 1;
      failures.push(`清理失败: ${error.message}`);
      console.error('[cleanup] 失败:', error.message);
    }
    await pool.end();
  }

  console.log('\n========================================');
  console.log(`测试完成：通过 ${passed} 项，失败 ${failed} 项`);
  if (failures.length) {
    console.log('失败明细：');
    failures.forEach((item) => console.log(` - ${item}`));
    process.exitCode = 1;
  } else {
    console.log('全部接口测试通过。');
  }
})();
