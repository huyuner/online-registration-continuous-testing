'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const pool = require('./lib/db');
const config = require('./config');
const { hashPassword, verifyPassword, signSession, verifySession } = require('./lib/auth');
const { ApiError } = require('./lib/errors');
const {
  requireText,
  requirePhone,
  requireAge,
  requireId,
  requireTime,
  NAME_MIN
} = require('./lib/validators');
const { writeAudit } = require('./lib/audit');
const { WEEKDAY, hm, maskPhone } = require('./lib/format');
const { RegistrationRepository, SessionRepository } = require('./lib/repositories');
const { SmsService } = require('./lib/sms-service');
const { RegistrationService } = require('./lib/enrollment-service');
const { resetClass } = require('./db/seed');
const {
  MAX_LOAD_USERS,
  LOAD_PASSWORD,
  normalizeCount,
  ensureLoadUsers,
  clearLoadEnrollments,
  buildDatasetCsv
} = require('./db/dataset');
const { createPerfService, isLoopbackAddress } = require('./lib/perf');
const appIo = require('./lib/app-io');
const { listCourses } = require('./lib/course-query');

const PUBLIC_DIR = path.join(__dirname, 'public');

// 业务服务：仓储与通知通过构造函数注入，便于单元测试替换为 Stub / Mock。
const registrationRepository = new RegistrationRepository(pool);
const sessionRepository = new SessionRepository(pool);
const smsService = new SmsService({ repository: registrationRepository });
const registrationService = new RegistrationService({
  repository: registrationRepository,
  sms: smsService,
  legacySequence: config.perf.legacySequence
});
const perfService = createPerfService({
  pool,
  registrationService
});

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function sendError(res, error) {
  if (error instanceof ApiError) {
    sendJson(res, error.status, {
      success: false,
      code: error.code,
      message: error.message,
      ...(error.details || {})
    });
    return;
  }
  console.error('[server] 未处理异常：', error);
  sendJson(res, 500, { success: false, code: 'INTERNAL', message: '服务器内部错误，请稍后重试' });
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) cookies[key] = decodeURIComponent(value);
  }
  return cookies;
}

function sessionCookie(token) {
  return `${config.session.cookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${config.session.ttlSeconds}`;
}

function clearCookie() {
  return `${config.session.cookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    req.on('data', (chunk) => {
      appIo.recordNetwork(chunk.length, 0);
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new ApiError(413, 'PAYLOAD_TOO_LARGE', '请求体过大'));
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(new ApiError(400, 'INVALID_JSON', '请求数据格式错误'));
      }
    });
    req.on('error', reject);
  });
}

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim();
  return (req.socket.remoteAddress || '').replace('::ffff:', '');
}

// ---------------------------------------------------------------------------
// 认证
// ---------------------------------------------------------------------------

async function currentUser(req) {
  const cookies = parseCookies(req);
  const payload = verifySession(cookies[config.session.cookieName]);
  if (!payload) return null;

  const [rows] = await pool.query(
    `SELECT id, student_no, name, phone, age, role, status, created_at
     FROM users WHERE id = ?`,
    [payload.uid]
  );
  const user = rows[0];
  if (!user || user.status !== 'active') return null;
  return user;
}

async function requireUser(req) {
  const user = await currentUser(req);
  if (!user) throw new ApiError(401, 'UNAUTHORIZED', '请先登录');
  return user;
}

async function requireAdmin(req) {
  const user = await requireUser(req);
  if (user.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', '需要管理员权限');
  }
  return user;
}

async function requireTeacher(req) {
  const user = await requireUser(req);
  if (user.role !== 'teacher') {
    throw new ApiError(403, 'FORBIDDEN', '需要教师权限');
  }
  return user;
}

async function requireStudent(req) {
  const user = await requireUser(req);
  if (user.role !== 'student') {
    throw new ApiError(403, 'FORBIDDEN', '仅学生账号可查看个人报名');
  }
  return user;
}

function issueSession(res, user) {
  const token = signSession({
    uid: user.id,
    role: user.role,
    exp: Date.now() + config.session.ttlSeconds * 1000
  });
  res.setHeader('Set-Cookie', sessionCookie(token));
}

function publicUser(user) {
  return {
    id: user.id,
    studentNo: user.student_no,
    name: user.name,
    phone: user.phone,
    age: user.age === null ? null : Number(user.age),
    role: user.role,
    createdAt: user.created_at
  };
}

// ---------------------------------------------------------------------------
// 报名核心逻辑（用户端与并发测试共用）
// ---------------------------------------------------------------------------

function eligibilityOf(cls, myEnrollments) {
  if (cls.course_status !== 'open') {
    return { eligible: false, code: 'COURSE_CLOSED', reason: '课程已关闭' };
  }
  if (cls.status !== 'open') {
    return { eligible: false, code: 'CLASS_CLOSED', reason: '班次已关闭' };
  }
  if (myEnrollments.some((item) => Number(item.class_id) === Number(cls.id))) {
    return { eligible: false, code: 'DUPLICATE', reason: '你已报名该班次' };
  }
  if (Number(cls.booked) >= Number(cls.capacity)) {
    return { eligible: false, code: 'CLASS_FULL', reason: '名额已满' };
  }
  const conflict = myEnrollments.find((item) => (
    Number(item.weekday) === Number(cls.weekday)
    && String(item.start_time) < String(cls.end_time)
    && String(item.end_time) > String(cls.start_time)
  ));
  if (conflict) {
    return {
      eligible: false,
      code: 'TIME_CONFLICT',
      reason: `与《${conflict.title}》${conflict.class_name}（${WEEKDAY[conflict.weekday]} ${hm(conflict.start_time)}–${hm(conflict.end_time)}）时间冲突`,
      conflict: {
        courseTitle: conflict.title,
        className: conflict.class_name,
        weekday: Number(conflict.weekday),
        startTime: hm(conflict.start_time),
        endTime: hm(conflict.end_time)
      }
    };
  }
  return { eligible: true, code: 'OK', reason: '可以报名' };
}

async function loadMyEnrollments(userId) {
  return sessionRepository.listConfirmedByUser(userId);
}

// ---------------------------------------------------------------------------
// API 路由
// ---------------------------------------------------------------------------

const routes = [];
function route(method, pattern, handler) {
  routes.push({ method, pattern, handler });
}

route('GET', /^\/api\/health$/, async (req, res) => {
  try {
    await pool.query('SELECT 1');
    sendJson(res, 200, {
      success: true,
      status: 'ok',
      version: config.version,
      features: { concurrencyDemo: true, ctVariant: config.ct.variant },
      database: 'connected',
      time: new Date().toISOString()
    });
  } catch (error) {
    sendJson(res, 503, { success: false, status: 'degraded', database: 'disconnected', message: error.message });
  }
});

// ---------------------------------------------------------------------------
// 性能实验接口（仅 PERF_MODE=1 且本机回环访问）
// ---------------------------------------------------------------------------

function requirePerf(req) {
  perfService.assertEnabled();
  if (!isLoopbackAddress(req.socket.remoteAddress)) {
    throw new ApiError(403, 'FORBIDDEN', '性能实验接口仅允许本机访问');
  }
}

route('GET', /^\/api\/perf\/check$/, async (req, res) => {
  requirePerf(req);
  sendJson(res, 200, await perfService.check());
});

route('POST', /^\/api\/perf\/reset$/, async (req, res, { body, url }) => {
  requirePerf(req);
  const capacity = body.capacity ?? url.searchParams.get('capacity') ?? config.perf.maxCapacity;
  sendJson(res, 200, await perfService.reset({ capacity }));
});

route('POST', /^\/api\/perf\/enroll$/, async (req, res, { body }) => {
  requirePerf(req);
  const result = await perfService.enroll({
    studentNo: body.studentNo,
    name: body.name,
    phone: body.phone,
    age: body.age,
    ip: clientIp(req)
  });
  sendJson(res, 201, result);
});

route('GET', /^\/api\/perf\/query\/courses$/, async (req, res, { url }) => {
  requirePerf(req);
  const result = await perfService.queryCourses({
    keyword: (url.searchParams.get('keyword') || '').trim(),
    category: (url.searchParams.get('category') || '').trim()
  });
  sendJson(res, 200, result);
});

route('GET', /^\/api\/perf\/metrics$/, async (req, res) => {
  requirePerf(req);
  sendJson(res, 200, await perfService.metrics());
});

route('GET', /^\/api\/perf\/summary$/, async (req, res) => {
  requirePerf(req);
  await requireAdmin(req);
  sendJson(res, 200, perfService.latestSummary());
});

route('POST', /^\/api\/auth\/register$/, async (req, res, { body }) => {
  const studentNo = requireText(body.studentNo, '学号', {
    min: 4, max: 20, pattern: /^[A-Za-z0-9_]+$/,
    patternMessage: '学号只能包含字母、数字和下划线'
  });
  const name = requireText(body.name, '姓名', { min: NAME_MIN, max: 20 });
  const phone = requirePhone(body.phone);
  const age = requireAge(body.age);
  const password = requireText(body.password, '密码', { min: 6, max: 64 });

  try {
    const [result] = await pool.query(
      `INSERT INTO users (student_no, password_hash, name, phone, age, role)
       VALUES (?, ?, ?, ?, ?, 'student')`,
      [studentNo, hashPassword(password), name, phone, age]
    );
    const [rows] = await pool.query(
      `SELECT id, student_no, name, phone, age, role, created_at FROM users WHERE id = ?`,
      [result.insertId]
    );
    const user = rows[0];
    issueSession(res, user);
    await writeAudit(pool, user.id, 'REGISTER', 'user', user.id, { studentNo }, clientIp(req));
    sendJson(res, 201, { success: true, user: publicUser(user) });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw new ApiError(409, 'DUPLICATE_STUDENT_NO', '该学号已注册，请直接登录');
    }
    throw error;
  }
});

route('POST', /^\/api\/auth\/login$/, async (req, res, { body }) => {
  const studentNo = requireText(body.studentNo, '学号', { max: 20 });
  const password = requireText(body.password, '密码', { max: 64 });

  const [rows] = await pool.query('SELECT * FROM users WHERE student_no = ?', [studentNo]);
  const user = rows[0];
  if (!user || !verifyPassword(password, user.password_hash)) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', '学号或密码错误');
  }
  if (user.status !== 'active') {
    throw new ApiError(403, 'ACCOUNT_DISABLED', '账号已被停用，请联系管理员');
  }

  issueSession(res, user);
  await writeAudit(pool, user.id, 'LOGIN', 'user', user.id, { role: user.role }, clientIp(req));
  sendJson(res, 200, { success: true, user: publicUser(user) });
});

route('POST', /^\/api\/auth\/logout$/, async (req, res) => {
  const user = await currentUser(req);
  if (user) await writeAudit(pool, user.id, 'LOGOUT', 'user', user.id, null, clientIp(req));
  res.setHeader('Set-Cookie', clearCookie());
  sendJson(res, 200, { success: true });
});

route('GET', /^\/api\/auth\/me$/, async (req, res) => {
  const user = await requireUser(req);
  sendJson(res, 200, { success: true, user: publicUser(user) });
});

route('GET', /^\/api\/courses$/, async (req, res, { url }) => {
  await requireUser(req);
  const keyword = (url.searchParams.get('keyword') || '').trim();
  const category = (url.searchParams.get('category') || '').trim();
  const result = await listCourses(pool, { keyword, category });
  sendJson(res, 200, { success: true, ...result });
});

route('GET', /^\/api\/courses\/(\d+)$/, async (req, res, { params }) => {
  const user = await requireUser(req);
  const courseId = requireId(params[0], '课程编号');

  const [courseRows] = await pool.query('SELECT * FROM courses WHERE id = ?', [courseId]);
  const course = courseRows[0];
  if (!course) throw new ApiError(404, 'COURSE_NOT_FOUND', '课程不存在');

  const [classes] = await pool.query(
    `SELECT cs.id, cs.class_code, cs.name, cs.weekday, cs.start_time, cs.end_time,
            cs.location, cs.capacity, cs.booked, cs.semester, cs.status,
            c.status AS course_status, c.title, c.course_code,
            (cs.capacity - cs.booked) AS remaining
     FROM class_sessions cs
     JOIN courses c ON c.id = cs.course_id
     WHERE cs.course_id = ?
     ORDER BY cs.weekday, cs.start_time, cs.class_code`,
    [courseId]
  );

  const myEnrollments = await loadMyEnrollments(user.id);

  sendJson(res, 200, {
    success: true,
    course: { ...course, credits: Number(course.credits) },
    classes: classes.map((cls) => {
      const eligibility = eligibilityOf(cls, myEnrollments);
      return {
        ...cls,
        weekdayText: WEEKDAY[cls.weekday],
        startTime: hm(cls.start_time),
        endTime: hm(cls.end_time),
        capacity: Number(cls.capacity),
        booked: Number(cls.booked),
        remaining: Number(cls.remaining),
        enrollment: eligibility
      };
    })
  });
});

route('GET', /^\/api\/classes\/(\d+)\/eligibility$/, async (req, res, { params }) => {
  const user = await requireUser(req);
  const classId = requireId(params[0], '班次编号');

  const [rows] = await pool.query(
    `SELECT cs.*, c.title, c.course_code, c.status AS course_status
     FROM class_sessions cs JOIN courses c ON c.id = cs.course_id
     WHERE cs.id = ?`,
    [classId]
  );
  const cls = rows[0];
  if (!cls) throw new ApiError(404, 'CLASS_NOT_FOUND', '班次不存在');

  const myEnrollments = await loadMyEnrollments(user.id);
  const eligibility = eligibilityOf(cls, myEnrollments);

  sendJson(res, 200, {
    success: true,
    class: {
      ...cls,
      weekdayText: WEEKDAY[cls.weekday],
      startTime: hm(cls.start_time),
      endTime: hm(cls.end_time),
      capacity: Number(cls.capacity),
      booked: Number(cls.booked),
      remaining: Number(cls.capacity) - Number(cls.booked)
    },
    eligibility
  });
});

route('POST', /^\/api\/enrollments$/, async (req, res, { body }) => {
  const user = await requireUser(req);
  if (user.role !== 'student') {
    throw new ApiError(403, 'FORBIDDEN', '只有学生账号可以报名，教师和管理员不能代替学生报名');
  }

  const classId = requireId(body.classId, '班次编号');
  const phone = requirePhone(body.phone);
  const age = requireAge(body.age);
  // 第十四至十六讲 REQ-06：显式传 agreed=false 时拒绝；旧 API 客户端未传该字段保持兼容。
  if (body.agreed === false) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请先同意报名须知');
  }

  const result = await registrationService.register({
    userId: user.id,
    classId,
    phone,
    age,
    ip: clientIp(req),
    source: 'web'
  });

  // REQ-09：成功响应不返回完整手机号，只返回脱敏值；数据库与管理员/教师接口仍保留原值。
  const { phone: _fullPhone, ...safeResult } = result;
  sendJson(res, 201, { ...safeResult, phoneMasked: maskPhone(_fullPhone) });
});

route('GET', /^\/api\/enrollments\/my$/, async (req, res) => {
  const user = await requireStudent(req);

  const [rows] = await pool.query(
    `SELECT e.id, e.reg_no, e.phone, e.age, e.status, e.created_at,
            c.title, c.course_code, c.credits,
            cs.class_code, cs.name AS class_name, cs.weekday,
            cs.start_time, cs.end_time, cs.location
     FROM enrollments e
     JOIN class_sessions cs ON cs.id = e.class_id
     JOIN courses c ON c.id = cs.course_id
     WHERE e.user_id = ?
     ORDER BY e.created_at DESC, e.id DESC`,
    [user.id]
  );

  sendJson(res, 200, {
    success: true,
    enrollments: rows.map((row) => ({
      ...row,
      phone: maskPhone(row.phone),
      age: Number(row.age),
      credits: Number(row.credits),
      weekdayText: WEEKDAY[row.weekday],
      startTime: hm(row.start_time),
      endTime: hm(row.end_time)
    }))
  });
});

route('DELETE', /^\/api\/enrollments\/(\d+)$/, async (req, res, { params }) => {
  const user = await requireUser(req);
  const enrollmentId = requireId(params[0], '报名记录编号');
  const result = await registrationService.cancel({ enrollmentId, actor: user, ip: clientIp(req) });
  sendJson(res, 200, result);
});

route('GET', /^\/api\/notifications\/my$/, async (req, res) => {
  const user = await requireUser(req);
  const [rows] = await pool.query(
    `SELECT n.id, n.channel, n.recipient, n.content, n.status, n.created_at, e.reg_no
     FROM notifications n
     JOIN enrollments e ON e.id = n.enrollment_id
     WHERE e.user_id = ?
     ORDER BY n.id DESC
     LIMIT 50`,
    [user.id]
  );
  sendJson(res, 200, { success: true, notifications: rows });
});

// ------------------------------ 教师 ------------------------------

/** 只允许教师访问自己任教的班次；其他教师的班次按无权限处理。 */
async function loadOwnedClass(teacherId, classId) {
  const [rows] = await pool.query(
    `SELECT cs.id, cs.class_code, cs.name AS class_name, cs.capacity, cs.booked,
            cs.weekday, cs.start_time, cs.end_time, cs.location, cs.status,
            c.id AS course_id, c.course_code, c.title, c.teacher, c.teacher_id
     FROM class_sessions cs
     JOIN courses c ON c.id = cs.course_id
     WHERE cs.id = ?`,
    [classId]
  );
  const cls = rows[0];
  if (!cls) throw new ApiError(404, 'CLASS_NOT_FOUND', '班次不存在');
  if (Number(cls.teacher_id) !== Number(teacherId)) {
    throw new ApiError(403, 'FORBIDDEN', '只能查看本人任教班次的名单');
  }
  return cls;
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

route('GET', /^\/api\/teacher\/overview$/, async (req, res) => {
  const teacher = await requireTeacher(req);

  const [rows] = await pool.query(
    `SELECT c.id AS course_id, c.course_code, c.title, c.credits, c.category, c.status AS course_status,
            cs.id AS class_id, cs.class_code, cs.name AS class_name, cs.weekday,
            cs.start_time, cs.end_time, cs.location, cs.capacity, cs.booked, cs.status AS class_status
     FROM courses c
     LEFT JOIN class_sessions cs ON cs.course_id = c.id
     WHERE c.teacher_id = ?
     ORDER BY c.course_code, cs.weekday, cs.start_time, cs.class_code`,
    [teacher.id]
  );

  const courses = [];
  const byId = new Map();
  for (const row of rows) {
    if (!byId.has(row.course_id)) {
      const course = {
        id: row.course_id,
        courseCode: row.course_code,
        title: row.title,
        credits: Number(row.credits),
        category: row.category,
        status: row.course_status,
        classes: []
      };
      byId.set(row.course_id, course);
      courses.push(course);
    }
    if (row.class_id) {
      byId.get(row.course_id).classes.push({
        id: row.class_id,
        classCode: row.class_code,
        name: row.class_name,
        weekday: row.weekday,
        weekdayText: WEEKDAY[row.weekday],
        startTime: hm(row.start_time),
        endTime: hm(row.end_time),
        location: row.location,
        capacity: Number(row.capacity),
        booked: Number(row.booked),
        remaining: Number(row.capacity) - Number(row.booked),
        status: row.class_status
      });
    }
  }

  const classes = courses.flatMap((course) => course.classes);
  const [[studentRow]] = await pool.query(
    `SELECT COUNT(DISTINCT e.user_id) AS total
     FROM enrollments e
     JOIN class_sessions cs ON cs.id = e.class_id
     JOIN courses c ON c.id = cs.course_id
     WHERE c.teacher_id = ? AND e.status = 'confirmed'`,
    [teacher.id]
  );

  sendJson(res, 200, {
    success: true,
    teacher: { id: teacher.id, name: teacher.name, loginNo: teacher.student_no },
    stats: {
      courses: courses.length,
      classes: classes.length,
      students: Number(studentRow.total),
      booked: classes.reduce((sum, item) => sum + item.booked, 0),
      capacity: classes.reduce((sum, item) => sum + item.capacity, 0)
    },
    courses
  });
});

route('GET', /^\/api\/teacher\/classes\/(\d+)\/students$/, async (req, res, { params }) => {
  const teacher = await requireTeacher(req);
  const cls = await loadOwnedClass(teacher.id, requireId(params[0], '班次编号'));

  const [students] = await pool.query(
    `SELECT e.reg_no, u.student_no, u.name AS student_name, e.phone, e.age,
            e.status, e.created_at
     FROM enrollments e
     JOIN users u ON u.id = e.user_id
     WHERE e.class_id = ? AND e.status = 'confirmed'
     ORDER BY e.reg_no`,
    [cls.id]
  );

  sendJson(res, 200, {
    success: true,
    class: {
      id: cls.id,
      classCode: cls.class_code,
      name: cls.class_name,
      courseCode: cls.course_code,
      title: cls.title,
      teacher: cls.teacher,
      weekdayText: WEEKDAY[cls.weekday],
      startTime: hm(cls.start_time),
      endTime: hm(cls.end_time),
      location: cls.location,
      capacity: Number(cls.capacity),
      booked: Number(cls.booked),
      status: cls.status
    },
    total: students.length,
    students: students.map((row) => ({ ...row, age: Number(row.age) }))
  });
});

route('GET', /^\/api\/teacher\/classes\/(\d+)\/students\.csv$/, async (req, res, { params }) => {
  const teacher = await requireTeacher(req);
  const cls = await loadOwnedClass(teacher.id, requireId(params[0], '班次编号'));

  const [students] = await pool.query(
    `SELECT e.reg_no, u.student_no, u.name AS student_name, e.phone, e.age,
            e.status, e.created_at
     FROM enrollments e
     JOIN users u ON u.id = e.user_id
     WHERE e.class_id = ? AND e.status = 'confirmed'
     ORDER BY e.reg_no`,
    [cls.id]
  );

  const header = ['报名号', '学号', '姓名', '手机号', '年龄', '状态', '报名时间'];
  const lines = [header.map(csvCell).join(',')];
  for (const row of students) {
    lines.push([row.reg_no, row.student_no, row.student_name, row.phone, row.age,
      row.status, row.created_at].map(csvCell).join(','));
  }

  const body = '﻿' + lines.join('\r\n');
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="class-${cls.class_code}-students.csv"`,
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
});

// ------------------------------ 管理员 ------------------------------

route('GET', /^\/api\/admin\/stats$/, async (req, res) => {
  await requireAdmin(req);

  const [[stats]] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM courses) AS courses,
       (SELECT COUNT(*) FROM courses WHERE status = 'open') AS open_courses,
       (SELECT COUNT(*) FROM class_sessions) AS classes,
       (SELECT COUNT(*) FROM class_sessions WHERE status = 'open') AS open_classes,
       (SELECT COUNT(*) FROM enrollments) AS enrollments,
       (SELECT COUNT(*) FROM enrollments WHERE DATE(created_at) = CURDATE()) AS today_enrollments,
       (SELECT COUNT(*) FROM class_sessions WHERE booked >= capacity) AS full_classes,
       (SELECT COUNT(*) FROM users WHERE role = 'student') AS students,
       (SELECT COALESCE(SUM(capacity), 0) FROM class_sessions) AS total_capacity,
       (SELECT COALESCE(SUM(booked), 0) FROM class_sessions) AS total_booked`
  );

  const numericKeys = Object.keys(stats);
  for (const key of numericKeys) stats[key] = Number(stats[key]);

  sendJson(res, 200, { success: true, stats });
});

route('GET', /^\/api\/admin\/courses$/, async (req, res) => {
  await requireAdmin(req);
  const [rows] = await pool.query(
    `SELECT c.id, c.course_code, c.title, c.teacher, c.credits, c.category,
            c.description, c.status, c.created_at,
            COUNT(cs.id) AS class_count,
            COALESCE(SUM(CASE WHEN cs.status = 'open' THEN 1 ELSE 0 END), 0) AS open_class_count
     FROM courses c
     LEFT JOIN class_sessions cs ON cs.course_id = c.id
     GROUP BY c.id, c.course_code, c.title, c.teacher, c.credits, c.category, c.description, c.status, c.created_at
     ORDER BY c.course_code`
  );
  sendJson(res, 200, {
    success: true,
    courses: rows.map((row) => ({
      ...row,
      credits: Number(row.credits),
      class_count: Number(row.class_count),
      open_class_count: Number(row.open_class_count)
    }))
  });
});

route('POST', /^\/api\/admin\/courses$/, async (req, res, { body }) => {
  const admin = await requireAdmin(req);
  const courseCode = requireText(body.courseCode, '课程编号', {
    max: 20, pattern: /^[A-Za-z0-9_-]+$/, patternMessage: '课程编号只能包含字母、数字、下划线和短横线'
  }).toUpperCase();
  const title = requireText(body.title, '课程名称', { max: 100 });
  const teacher = requireText(body.teacher, '授课教师', { max: 50 });
  const credits = Number(body.credits);
  if (!Number.isFinite(credits) || credits < 0.5 || credits > 10) {
    throw new ApiError(400, 'VALIDATION_ERROR', '学分需在 0.5–10 之间');
  }
  const category = requireText(body.category || '通用', '课程类别', { max: 30 });
  const description = requireText(body.description || '', '课程简介', { max: 2000, min: 0 });

  try {
    const [result] = await pool.query(
      `INSERT INTO courses (course_code, title, description, teacher, credits, category, status)
       VALUES (?, ?, ?, ?, ?, ?, 'open')`,
      [courseCode, title, description, teacher, credits, category]
    );
    await writeAudit(pool, admin.id, 'COURSE_CREATE', 'course', result.insertId, { courseCode, title }, clientIp(req));
    sendJson(res, 201, { success: true, courseId: result.insertId });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'DUPLICATE_COURSE_CODE', '课程编号已存在');
    throw error;
  }
});

route('PUT', /^\/api\/admin\/courses\/(\d+)$/, async (req, res, { params, body }) => {
  const admin = await requireAdmin(req);
  const courseId = requireId(params[0], '课程编号');

  const [rows] = await pool.query('SELECT * FROM courses WHERE id = ?', [courseId]);
  if (rows.length === 0) throw new ApiError(404, 'COURSE_NOT_FOUND', '课程不存在');

  const courseCode = requireText(body.courseCode ?? rows[0].course_code, '课程编号', {
    max: 20, pattern: /^[A-Za-z0-9_-]+$/, patternMessage: '课程编号只能包含字母、数字、下划线和短横线'
  }).toUpperCase();
  const title = requireText(body.title ?? rows[0].title, '课程名称', { max: 100 });
  const teacher = requireText(body.teacher ?? rows[0].teacher, '授课教师', { max: 50 });
  const credits = Number(body.credits ?? rows[0].credits);
  if (!Number.isFinite(credits) || credits < 0.5 || credits > 10) {
    throw new ApiError(400, 'VALIDATION_ERROR', '学分需在 0.5–10 之间');
  }
  const category = requireText(body.category ?? rows[0].category ?? '通用', '课程类别', { max: 30 });
  const description = requireText(body.description ?? rows[0].description ?? '', '课程简介', { min: 0, max: 2000 });
  // 未显式传入 status 时保留原状态，避免“编辑内容即自动重新开放”
  const status = body.status === undefined
    ? rows[0].status
    : (body.status === 'closed' ? 'closed' : 'open');

  try {
    await pool.query(
      `UPDATE courses SET course_code = ?, title = ?, teacher = ?, credits = ?, category = ?, description = ?, status = ?
       WHERE id = ?`,
      [courseCode, title, teacher, credits, category, description, status, courseId]
    );
    await writeAudit(pool, admin.id, 'COURSE_UPDATE', 'course', courseId, { courseCode, status }, clientIp(req));
    sendJson(res, 200, { success: true });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'DUPLICATE_COURSE_CODE', '课程编号已存在');
    throw error;
  }
});

route('DELETE', /^\/api\/admin\/courses\/(\d+)$/, async (req, res, { params }) => {
  const admin = await requireAdmin(req);
  const courseId = requireId(params[0], '课程编号');
  const [result] = await pool.query(`UPDATE courses SET status = 'closed' WHERE id = ?`, [courseId]);
  if (result.affectedRows === 0) throw new ApiError(404, 'COURSE_NOT_FOUND', '课程不存在');
  await writeAudit(pool, admin.id, 'COURSE_CLOSE', 'course', courseId, null, clientIp(req));
  sendJson(res, 200, { success: true });
});

route('GET', /^\/api\/admin\/classes$/, async (req, res) => {
  await requireAdmin(req);
  const [rows] = await pool.query(
    `SELECT cs.id, cs.course_id, cs.class_code, cs.name, cs.weekday,
            cs.start_time, cs.end_time, cs.location, cs.capacity, cs.booked,
            cs.semester, cs.status,
            c.title, c.course_code, (cs.capacity - cs.booked) AS remaining
     FROM class_sessions cs
     JOIN courses c ON c.id = cs.course_id
     ORDER BY c.course_code, cs.class_code`
  );
  sendJson(res, 200, {
    success: true,
    classes: rows.map((row) => ({
      ...row,
      weekdayText: WEEKDAY[row.weekday],
      startTime: hm(row.start_time),
      endTime: hm(row.end_time),
      capacity: Number(row.capacity),
      booked: Number(row.booked),
      remaining: Number(row.remaining)
    }))
  });
});

route('POST', /^\/api\/admin\/classes$/, async (req, res, { body }) => {
  const admin = await requireAdmin(req);
  const courseId = requireId(body.courseId, '课程编号');
  const classCode = requireText(body.classCode, '班次编号', {
    max: 20, pattern: /^[A-Za-z0-9_-]+$/, patternMessage: '班次编号只能包含字母、数字、下划线和短横线'
  }).toUpperCase();
  const name = requireText(body.name, '班次名称', { max: 50 });
  const weekday = Number(body.weekday);
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
    throw new ApiError(400, 'VALIDATION_ERROR', '上课星期必须为 1–7');
  }
  const startTime = requireTime(body.startTime, '开始时间');
  const endTime = requireTime(body.endTime, '结束时间');
  if (startTime >= endTime) throw new ApiError(400, 'VALIDATION_ERROR', '结束时间必须晚于开始时间');
  const location = requireText(body.location, '上课地点', { max: 100 });
  const capacity = Number(body.capacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000) {
    throw new ApiError(400, 'VALIDATION_ERROR', '容量必须为 1–1000 的整数');
  }
  const semester = requireText(body.semester || '2026秋', '学期', { max: 20 });

  const [courseRows] = await pool.query('SELECT id FROM courses WHERE id = ?', [courseId]);
  if (courseRows.length === 0) throw new ApiError(404, 'COURSE_NOT_FOUND', '课程不存在');

  try {
    const [result] = await pool.query(
      `INSERT INTO class_sessions
        (course_id, class_code, name, weekday, start_time, end_time, location, capacity, booked, semester, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'open')`,
      [courseId, classCode, name, weekday, startTime, endTime, location, capacity, semester]
    );
    await writeAudit(pool, admin.id, 'CLASS_CREATE', 'class', result.insertId, { classCode, courseId }, clientIp(req));
    sendJson(res, 201, { success: true, classId: result.insertId });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'DUPLICATE_CLASS_CODE', '班次编号已存在');
    throw error;
  }
});

route('PUT', /^\/api\/admin\/classes\/(\d+)$/, async (req, res, { params, body }) => {
  const admin = await requireAdmin(req);
  const classId = requireId(params[0], '班次编号');

  const [rows] = await pool.query('SELECT * FROM class_sessions WHERE id = ?', [classId]);
  if (rows.length === 0) throw new ApiError(404, 'CLASS_NOT_FOUND', '班次不存在');
  const current = rows[0];

  const courseId = requireId(body.courseId ?? current.course_id, '课程编号');
  const classCode = requireText(body.classCode ?? current.class_code, '班次编号', {
    max: 20, pattern: /^[A-Za-z0-9_-]+$/, patternMessage: '班次编号只能包含字母、数字、下划线和短横线'
  }).toUpperCase();
  const name = requireText(body.name ?? current.name, '班次名称', { max: 50 });
  const weekday = Number(body.weekday ?? current.weekday);
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
    throw new ApiError(400, 'VALIDATION_ERROR', '上课星期必须为 1–7');
  }
  const startTime = requireTime(body.startTime ?? hm(current.start_time), '开始时间');
  const endTime = requireTime(body.endTime ?? hm(current.end_time), '结束时间');
  if (startTime >= endTime) throw new ApiError(400, 'VALIDATION_ERROR', '结束时间必须晚于开始时间');
  const location = requireText(body.location ?? current.location, '上课地点', { max: 100 });
  const capacity = Number(body.capacity ?? current.capacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000) {
    throw new ApiError(400, 'VALIDATION_ERROR', '容量必须为 1–1000 的整数');
  }
  if (capacity < Number(current.booked)) {
    throw new ApiError(409, 'CAPACITY_TOO_SMALL', `容量不能小于当前已报名人数（${current.booked} 人）`);
  }
  // 未显式传入 status 时保留原状态，避免“编辑班次即自动重新开放”
  const status = body.status === undefined
    ? current.status
    : (body.status === 'closed' ? 'closed' : 'open');
  const semester = requireText(body.semester ?? current.semester ?? '2026秋', '学期', { max: 20 });

  try {
    await pool.query(
      `UPDATE class_sessions
       SET course_id = ?, class_code = ?, name = ?, weekday = ?, start_time = ?, end_time = ?,
           location = ?, capacity = ?, semester = ?, status = ?
       WHERE id = ?`,
      [courseId, classCode, name, weekday, startTime, endTime, location, capacity, semester, status, classId]
    );
    await writeAudit(pool, admin.id, 'CLASS_UPDATE', 'class', classId, { capacity, status }, clientIp(req));
    sendJson(res, 200, { success: true });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'DUPLICATE_CLASS_CODE', '班次编号已存在');
    throw error;
  }
});

route('DELETE', /^\/api\/admin\/classes\/(\d+)$/, async (req, res, { params }) => {
  const admin = await requireAdmin(req);
  const classId = requireId(params[0], '班次编号');

  const [rows] = await pool.query('SELECT booked FROM class_sessions WHERE id = ?', [classId]);
  if (rows.length === 0) throw new ApiError(404, 'CLASS_NOT_FOUND', '班次不存在');
  if (Number(rows[0].booked) > 0) {
    throw new ApiError(409, 'CLASS_HAS_ENROLLMENTS', '该班次已有报名，不能删除，可改为停用');
  }

  await pool.query('DELETE FROM class_sessions WHERE id = ?', [classId]);
  await writeAudit(pool, admin.id, 'CLASS_DELETE', 'class', classId, null, clientIp(req));
  sendJson(res, 200, { success: true });
});

function enrollmentFilters(url) {
  const conditions = ['1 = 1'];
  const params = [];

  const classId = url.searchParams.get('classId');
  if (classId) {
    conditions.push('e.class_id = ?');
    params.push(requireId(classId, '班次编号'));
  }

  const keyword = (url.searchParams.get('keyword') || '').trim();
  if (keyword) {
    const like = `%${keyword}%`;
    conditions.push('(e.reg_no LIKE ? OR e.phone LIKE ? OR u.student_no LIKE ? OR u.name LIKE ?)');
    params.push(like, like, like, like);
  }

  return { where: conditions.join(' AND '), params };
}

route('GET', /^\/api\/admin\/enrollments$/, async (req, res, { url }) => {
  await requireAdmin(req);
  const { where, params } = enrollmentFilters(url);

  const [[countRow]] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM enrollments e
     JOIN users u ON u.id = e.user_id
     JOIN class_sessions cs ON cs.id = e.class_id
     JOIN courses c ON c.id = cs.course_id
     WHERE ${where}`,
    params
  );

  const [rows] = await pool.query(
    `SELECT e.id, e.reg_no, e.phone, e.age, e.status, e.created_at,
            u.student_no, u.name AS student_name,
            c.title, c.course_code, cs.class_code, cs.name AS class_name,
            cs.weekday, cs.start_time, cs.end_time, cs.location
     FROM enrollments e
     JOIN users u ON u.id = e.user_id
     JOIN class_sessions cs ON cs.id = e.class_id
     JOIN courses c ON c.id = cs.course_id
     WHERE ${where}
     ORDER BY e.id DESC
     LIMIT 500`,
    params
  );

  sendJson(res, 200, {
    success: true,
    total: Number(countRow.total),
    enrollments: rows.map((row) => ({
      ...row,
      age: Number(row.age),
      weekdayText: WEEKDAY[row.weekday],
      startTime: hm(row.start_time),
      endTime: hm(row.end_time)
    }))
  });
});

route('GET', /^\/api\/admin\/enrollments\.csv$/, async (req, res, { url }) => {
  await requireAdmin(req);
  const { where, params } = enrollmentFilters(url);

  const [rows] = await pool.query(
    `SELECT e.reg_no, u.student_no, u.name AS student_name, e.phone, e.age,
            c.course_code, c.title, cs.class_code, cs.name AS class_name,
            cs.weekday, cs.start_time, cs.end_time, cs.location, e.created_at
     FROM enrollments e
     JOIN users u ON u.id = e.user_id
     JOIN class_sessions cs ON cs.id = e.class_id
     JOIN courses c ON c.id = cs.course_id
     WHERE ${where}
     ORDER BY e.id DESC
     LIMIT 5000`,
    params
  );

  // CSV 公式注入防护：Excel 会把以 = + - @ 制表符 回车 开头的单元格当作公式，
  // 导出前统一加单引号前缀，使其按纯文本显示。
  const CSV_FORMULA_PREFIX = /^[=+\-@\t\r]/;
  const escape = (value) => {
    let text = String(value ?? '');
    if (CSV_FORMULA_PREFIX.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const header = ['报名号', '学号', '姓名', '手机号', '年龄', '课程编号', '课程名称',
    '班次编号', '班次名称', '星期', '开始时间', '结束时间', '地点', '报名时间'];
  const lines = [header.map(escape).join(',')];
  for (const row of rows) {
    lines.push([
      row.reg_no, row.student_no, row.student_name, row.phone, row.age,
      row.course_code, row.title, row.class_code, row.class_name,
      WEEKDAY[row.weekday], hm(row.start_time), hm(row.end_time), row.location, row.created_at
    ].map(escape).join(','));
  }

  const body = '﻿' + lines.join('\r\n');
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="enrollments.csv"',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
});

route('POST', /^\/api\/admin\/reset$/, async (req, res, { body }) => {
  const admin = await requireAdmin(req);
  const mode = body.mode || 'normal';
  const classCode = body.classCode || 'S202';

  const [rows] = await pool.query('SELECT id, capacity FROM class_sessions WHERE class_code = ?', [classCode]);
  if (rows.length === 0) throw new ApiError(404, 'CLASS_NOT_FOUND', `班次 ${classCode} 不存在`);
  const cls = rows[0];

  let target;
  if (mode === 'full') target = Number(cls.capacity);
  else if (mode === 'empty') target = 0;
  else target = Math.max(0, Number(cls.capacity) - 1);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await resetClass(conn, classCode, target);
    await writeAudit(conn, admin.id, 'RESET_CLASS', 'class', result.classId, { mode, target }, clientIp(req));
    await conn.commit();
    sendJson(res, 200, { success: true, mode, ...result });
  } catch (error) {
    try { await conn.rollback(); } catch { /* ignore */ }
    throw error;
  } finally {
    conn.release();
  }
});

route('POST', /^\/api\/admin\/concurrent-test$/, async (req, res, { body }) => {
  const admin = await requireAdmin(req);
  const classId = body.classId ? requireId(body.classId, '班次编号') : null;

  const [classRows] = classId
    ? await pool.query('SELECT * FROM class_sessions WHERE id = ?', [classId])
    : await pool.query(`SELECT * FROM class_sessions WHERE class_code = 'S202'`);
  const cls = classRows[0];
  if (!cls) throw new ApiError(404, 'CLASS_NOT_FOUND', '测试班次不存在');

  const userANo = requireText(body.userA || 'student001', '用户 A 学号', { max: 20 });
  const userBNo = requireText(body.userB || 'student002', '用户 B 学号', { max: 20 });
  if (userANo === userBNo) throw new ApiError(400, 'VALIDATION_ERROR', '两个测试用户不能相同');

  const [userRows] = await pool.query(
    `SELECT id, student_no, name, phone, age, role, status
     FROM users WHERE student_no IN (?, ?)`,
    [userANo, userBNo]
  );
  const userA = userRows.find((item) => item.student_no === userANo);
  const userB = userRows.find((item) => item.student_no === userBNo);
  if (!userA || !userB) throw new ApiError(404, 'USER_NOT_FOUND', '测试用户不存在');
  for (const user of [userA, userB]) {
    if (user.role !== 'student' || user.status !== 'active') {
      throw new ApiError(400, 'VALIDATION_ERROR', `用户 ${user.student_no} 不是可用的学生账号`);
    }
    if (!user.phone || !user.age) {
      throw new ApiError(400, 'VALIDATION_ERROR', `用户 ${user.student_no} 缺少手机号或年龄`);
    }
  }

  let resetInfo = null;
  if (body.reset !== false) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      resetInfo = await resetClass(conn, cls.class_code, Number(cls.capacity) - 1);
      await conn.commit();
    } catch (error) {
      try { await conn.rollback(); } catch { /* ignore */ }
      throw error;
    } finally {
      conn.release();
    }
  }

  const [stateBeforeRows] = await pool.query(
    `SELECT booked, capacity FROM class_sessions WHERE id = ?`,
    [cls.id]
  );
  const stateBefore = stateBeforeRows[0];

  const delay = Number(body.delayMs ?? 80);
  const startAt = Date.now() + Math.max(20, Math.min(1000, delay));

  const runOne = async (user, label) => {
    const wait = Math.max(0, startAt - Date.now());
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    const begin = Date.now();
    try {
      const result = await registrationService.register({
        userId: user.id,
        classId: cls.id,
        phone: user.phone,
        age: Number(user.age),
        ip: clientIp(req),
        source: `concurrency-test-${label}`
      });
      return {
        label,
        studentNo: user.student_no,
        name: user.name,
        success: true,
        httpStatus: 201,
        regNo: result.regNo,
        message: '报名成功',
        responseTimeMs: Date.now() - begin,
        startedAt: begin
      };
    } catch (error) {
      return {
        label,
        studentNo: user.student_no,
        name: user.name,
        success: false,
        httpStatus: error.status || 500,
        code: error.code || 'INTERNAL',
        message: error.message,
        responseTimeMs: Date.now() - begin,
        startedAt: begin
      };
    }
  };

  const [resultA, resultB] = await Promise.all([
    runOne(userA, 'A'),
    runOne(userB, 'B')
  ]);

  const [[finalState]] = await pool.query(
    `SELECT cs.booked, cs.capacity,
            (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = ?) AS records
     FROM class_sessions cs WHERE cs.id = ?`,
    [cls.id, cls.id]
  );

  const [[duplicateUsers]] = await pool.query(
    `SELECT COUNT(*) AS total FROM (
       SELECT user_id FROM enrollments WHERE class_id = ? GROUP BY user_id HAVING COUNT(*) > 1
     ) dup`,
    [cls.id]
  );
  const [[duplicatePhones]] = await pool.query(
    `SELECT COUNT(*) AS total FROM (
       SELECT phone FROM enrollments WHERE class_id = ? GROUP BY phone HAVING COUNT(*) > 1
     ) dup`,
    [cls.id]
  );
  finalState.duplicate_users = Number(duplicateUsers.total);
  finalState.duplicate_phones = Number(duplicatePhones.total);

  const successCount = [resultA, resultB].filter((item) => item.success).length;
  const expectedBooked = Number(stateBefore.booked) + 1;
  const booked = Number(finalState.booked);
  const records = Number(finalState.records);
  const duplicates = Number(finalState.duplicate_users) + Number(finalState.duplicate_phones);
  const pass = successCount === 1
    && booked === expectedBooked
    && records === expectedBooked
    && duplicates === 0
    && booked <= Number(finalState.capacity);

  await writeAudit(pool, admin.id, 'CONCURRENT_TEST', 'class', cls.id, {
    classCode: cls.class_code, successCount, booked, records, duplicates, pass
  }, clientIp(req));

  sendJson(res, 200, {
    success: true,
    scenario: {
      classId: cls.id,
      classCode: cls.class_code,
      className: cls.name,
      capacity: Number(finalState.capacity),
      bookedBefore: Number(stateBefore.booked),
      remainingBefore: Number(finalState.capacity) - Number(stateBefore.booked),
      expectedAfter: expectedBooked
    },
    reset: resetInfo,
    results: [resultA, resultB],
    finalState: {
      booked,
      capacity: Number(finalState.capacity),
      remaining: Number(finalState.capacity) - booked,
      records,
      duplicateUsers: Number(finalState.duplicate_users),
      duplicatePhones: Number(finalState.duplicate_phones)
    },
    verdict: {
      pass,
      successCount,
      expectedBooked,
      message: pass
        ? `通过：仅 ${successCount} 人成功，最终 ${booked}/${finalState.capacity}，记录数 ${records}，无重复`
        : `未通过：成功 ${successCount} 人，最终 ${booked}/${finalState.capacity}，记录数 ${records}，重复 ${duplicates}`
    }
  });
});

/**
 * 生成批量并发测试学生数据集（load001...loadN），并返回 CSV 文本。
 * 仅管理员可用；账号只用于本地实验。
 */
route('POST', /^\/api\/admin\/concurrency\/dataset$/, async (req, res, { body }) => {
  const admin = await requireAdmin(req);
  const requested = Number(body.count);
  if (!Number.isInteger(requested) || requested < 1 || requested > MAX_LOAD_USERS) {
    throw new ApiError(400, 'VALIDATION_ERROR', `数据集数量必须为 1–${MAX_LOAD_USERS} 的整数`);
  }
  const count = normalizeCount(requested);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const users = await ensureLoadUsers(conn, count);
    await writeAudit(conn, admin.id, 'DATASET_GENERATE', 'user', null, {
      count: users.length, prefix: 'load'
    }, clientIp(req));
    await conn.commit();

    sendJson(res, 200, {
      success: true,
      count: users.length,
      prefix: 'load',
      demoPassword: LOAD_PASSWORD,
      csv: buildDatasetCsv(users)
    });
  } catch (error) {
    try { await conn.rollback(); } catch { /* ignore */ }
    throw error;
  } finally {
    conn.release();
  }
});

/**
 * 批量并发抢名额：准备 N 个 load 账号，重置目标班次到“容量 - 1”，
 * 然后让 N 个请求在同一时刻发起报名。
 * 预期：1 人成功，N-1 人收到 CLASS_FULL，最终人数 = 容量，无重复。
 */
route('POST', /^\/api\/admin\/concurrency\/load-test$/, async (req, res, { body }) => {
  const admin = await requireAdmin(req);
  const requested = Number(body.count ?? body.userCount);
  if (!Number.isInteger(requested) || requested < 2 || requested > MAX_LOAD_USERS) {
    throw new ApiError(400, 'VALIDATION_ERROR', `并发用户数必须为 2–${MAX_LOAD_USERS} 的整数`);
  }
  const count = requested;

  const classId = body.classId ? requireId(body.classId, '班次编号') : null;
  const [classRows] = classId
    ? await pool.query('SELECT * FROM class_sessions WHERE id = ?', [classId])
    : await pool.query(`SELECT * FROM class_sessions WHERE class_code = 'S202'`);
  const cls = classRows[0];
  if (!cls) throw new ApiError(404, 'CLASS_NOT_FOUND', '测试班次不存在');

  const delay = Math.max(20, Math.min(1000, Number(body.delayMs) || 100));
  let resetInfo = null;
  let users = [];
  let clearedEnrollments = 0;

  const setupConn = await pool.getConnection();
  try {
    await setupConn.beginTransaction();
    clearedEnrollments = await clearLoadEnrollments(setupConn);
    if (body.reset !== false) {
      resetInfo = await resetClass(setupConn, cls.class_code, Number(cls.capacity) - 1);
    }
    users = await ensureLoadUsers(setupConn, count);
    await setupConn.commit();
  } catch (error) {
    try { await setupConn.rollback(); } catch { /* ignore */ }
    throw error;
  } finally {
    setupConn.release();
  }

  if (users.length < count) {
    throw new ApiError(500, 'DATASET_INCOMPLETE', `压测数据集不足：需要 ${count} 个，实际 ${users.length} 个`);
  }

  const [stateBeforeRows] = await pool.query(
    `SELECT booked, capacity FROM class_sessions WHERE id = ?`,
    [cls.id]
  );
  const stateBefore = stateBeforeRows[0];
  const startAt = Date.now() + delay;

  const runOne = async (user, index) => {
    const wait = Math.max(0, startAt - Date.now());
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    const begin = Date.now();
    try {
      const result = await registrationService.register({
        userId: user.id,
        classId: cls.id,
        phone: user.phone,
        age: Number(user.age),
        ip: clientIp(req),
        source: 'load-test'
      });
      return {
        index: index + 1,
        label: String(index + 1),
        studentNo: user.student_no,
        name: user.name,
        success: true,
        httpStatus: 201,
        regNo: result.regNo,
        message: '报名成功',
        responseTimeMs: Date.now() - begin,
        startedAt: begin
      };
    } catch (error) {
      return {
        index: index + 1,
        label: String(index + 1),
        studentNo: user.student_no,
        name: user.name,
        success: false,
        httpStatus: error.status || 500,
        code: error.code || 'INTERNAL',
        message: error.message,
        responseTimeMs: Date.now() - begin,
        startedAt: begin
      };
    }
  };

  // 打乱提交顺序：所有请求仍在同一时刻起跑，但谁先进入连接池、谁先拿到行锁
  // 不再固定为 load001。这样每轮赢家可能不同，更接近真实并发；
  // 断言仍然只检查“恰好 1 人成功”，不依赖具体是谁赢。
  const order = users.map((user, index) => ({ user, index }));
  const randomized = body.shuffle !== false;
  if (randomized) {
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  }

  const results = await Promise.all(order.map(({ user, index }) => runOne(user, index)));
  results.sort((a, b) => a.index - b.index);

  const [[finalState]] = await pool.query(
    `SELECT cs.booked, cs.capacity,
            (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = ?) AS records
     FROM class_sessions cs WHERE cs.id = ?`,
    [cls.id, cls.id]
  );

  const [[duplicateUsers]] = await pool.query(
    `SELECT COUNT(*) AS total FROM (
       SELECT user_id FROM enrollments WHERE class_id = ? GROUP BY user_id HAVING COUNT(*) > 1
     ) dup`,
    [cls.id]
  );
  const [[duplicatePhones]] = await pool.query(
    `SELECT COUNT(*) AS total FROM (
       SELECT phone FROM enrollments WHERE class_id = ? GROUP BY phone HAVING COUNT(*) > 1
     ) dup`,
    [cls.id]
  );
  finalState.duplicate_users = Number(duplicateUsers.total);
  finalState.duplicate_phones = Number(duplicatePhones.total);

  const successCount = results.filter((item) => item.success).length;
  const failureCodes = {};
  for (const item of results) {
    if (!item.success) failureCodes[item.code] = (failureCodes[item.code] || 0) + 1;
  }
  const fullCount = Number(failureCodes.CLASS_FULL || 0);
  const otherFailures = results.length - successCount - fullCount;

  const expectedBooked = Number(stateBefore.booked) + 1;
  const booked = Number(finalState.booked);
  const capacity = Number(finalState.capacity);
  const records = Number(finalState.records);
  const duplicates = Number(finalState.duplicate_users) + Number(finalState.duplicate_phones);
  const pass = successCount === 1
    && booked === expectedBooked
    && records === expectedBooked
    && duplicates === 0
    && booked <= capacity
    && fullCount === count - 1;

  const times = results.map((item) => item.responseTimeMs).sort((a, b) => a - b);
  const percentile = (p) => {
    if (!times.length) return 0;
    const index = Math.min(times.length - 1, Math.max(0, Math.ceil(p * times.length) - 1));
    return times[index];
  };
  const durationMs = Math.max(1, Date.now() - startAt);
  const averageMs = Math.round(times.reduce((sum, value) => sum + value, 0) / times.length);

  await writeAudit(pool, admin.id, 'LOAD_TEST', 'class', cls.id, {
    classCode: cls.class_code,
    userCount: count,
    successCount,
    fullCount,
    otherFailures,
    booked,
    records,
    duplicates,
    pass
  }, clientIp(req));

  sendJson(res, 200, {
    success: true,
    scenario: {
      classId: cls.id,
      classCode: cls.class_code,
      className: cls.name,
      capacity,
      bookedBefore: Number(stateBefore.booked),
      remainingBefore: capacity - Number(stateBefore.booked),
      expectedAfter: expectedBooked,
      userCount: count
    },
    reset: resetInfo,
    dataset: {
      total: users.length,
      prefix: 'load',
      demoPassword: LOAD_PASSWORD,
      clearedEnrollments
    },
    summary: {
      successCount,
      fullCount,
      otherFailures,
      failureCodes,
      randomized,
      durationMs,
      throughput: Number((count / (durationMs / 1000)).toFixed(1)),
      averageMs,
      p50Ms: percentile(0.5),
      p95Ms: percentile(0.95),
      maxMs: times[times.length - 1] || 0
    },
    results,
    finalState: {
      booked,
      capacity,
      remaining: capacity - booked,
      records,
      duplicateUsers: Number(finalState.duplicate_users),
      duplicatePhones: Number(finalState.duplicate_phones)
    },
    verdict: {
      pass,
      successCount,
      expectedBooked,
      message: pass
        ? `通过：${count} 个并发请求中仅 ${successCount} 人成功，${fullCount} 人收到 CLASS_FULL，最终 ${booked}/${capacity}，记录数 ${records}，无重复`
        : `未通过：成功 ${successCount} 人，CLASS_FULL ${fullCount} 人，其他失败 ${otherFailures} 人，最终 ${booked}/${capacity}，记录数 ${records}，重复 ${duplicates}`
    }
  });
});

route('GET', /^\/api\/admin\/db-status$/, async (req, res) => {
  await requireAdmin(req);

  const [[tables]] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM courses) AS courses,
       (SELECT COUNT(*) FROM class_sessions) AS classes,
       (SELECT COUNT(*) FROM enrollments) AS enrollments,
       (SELECT COUNT(*) FROM notifications) AS notifications,
       (SELECT COUNT(*) FROM audit_logs) AS audit_logs`
  );
  for (const key of Object.keys(tables)) tables[key] = Number(tables[key]);

  const [classes] = await pool.query(
    `SELECT cs.id, cs.class_code, c.title, cs.capacity, cs.booked,
            (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = cs.id) AS records,
            (cs.capacity - cs.booked) AS remaining
     FROM class_sessions cs
     JOIN courses c ON c.id = cs.course_id
     ORDER BY c.course_code, cs.class_code`
  );

  const [duplicates] = await pool.query(
    `SELECT class_id, user_id, phone, COUNT(*) AS count
     FROM enrollments
     GROUP BY class_id, user_id, phone
     HAVING COUNT(*) > 1`
  );

  const rows = classes.map((row) => ({
    ...row,
    capacity: Number(row.capacity),
    booked: Number(row.booked),
    records: Number(row.records),
    remaining: Number(row.remaining),
    consistent: Number(row.booked) === Number(row.records)
  }));

  sendJson(res, 200, {
    success: true,
    tables,
    classes: rows,
    duplicates: duplicates.map((row) => ({ ...row, count: Number(row.count) })),
    consistent: rows.every((row) => row.consistent) && duplicates.length === 0
  });
});

route('GET', /^\/api\/admin\/audit-logs$/, async (req, res, { url }) => {
  await requireAdmin(req);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50)));
  const [rows] = await pool.query(
    `SELECT a.id, a.action, a.target_type, a.target_id, a.detail, a.ip, a.created_at,
            u.student_no, u.name
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.actor_id
     ORDER BY a.id DESC
     LIMIT ?`,
    [limit]
  );
  sendJson(res, 200, { success: true, logs: rows });
});

// ---------------------------------------------------------------------------
// 静态资源
// ---------------------------------------------------------------------------

const PROTECTED_PAGES = new Set(['/courses.html', '/course.html', '/my.html', '/demo-course.html']);
const ADMIN_PAGES = new Set(['/admin.html', '/admin-concurrency.html', '/perf.html']);
const TEACHER_PAGES = new Set(['/teacher.html']);
const AUTH_PAGES = new Set(['/index.html', '/register.html']);

function homePageFor(role) {
  if (role === 'admin') return '/admin.html';
  if (role === 'teacher') return '/teacher.html';
  return '/courses.html';
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

async function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('请求路径不合法');
    return;
  }

  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/admin') pathname = '/admin.html';
  if (pathname === '/admin-concurrency') pathname = '/admin-concurrency.html';
  if (pathname === '/perf') pathname = '/perf.html';
  if (pathname === '/teacher') pathname = '/teacher.html';
  if (pathname === '/demo') pathname = '/demo-course.html';

  if (pathname === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  const isProtected = PROTECTED_PAGES.has(pathname);
  const isAdminPage = ADMIN_PAGES.has(pathname);
  const isTeacherPage = TEACHER_PAGES.has(pathname);
  const isAuthPage = AUTH_PAGES.has(pathname);

  if (isProtected || isAdminPage || isTeacherPage || isAuthPage) {
    const user = await currentUser(req);
    if ((isProtected || isAdminPage || isTeacherPage) && !user) {
      redirect(res, `/index.html?next=${encodeURIComponent(pathname + url.search)}`);
      return;
    }
    if (isAdminPage && user.role !== 'admin') {
      redirect(res, homePageFor(user.role));
      return;
    }
    if (isTeacherPage && user.role !== 'teacher') {
      redirect(res, homePageFor(user.role));
      return;
    }
    // 启动脚本用 ?fresh=1 打开首页时始终显示登录页；其余访问保留原有的自动跳转
    if (isAuthPage && user && !url.searchParams.has('fresh')) {
      redirect(res, homePageFor(user.role));
      return;
    }
  }

  const filePath = path.normalize(path.join(PUBLIC_DIR, pathname));
  const relative = path.relative(PUBLIC_DIR, filePath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('禁止访问');
    return;
  }

  let content;
  try {
    content = await fs.promises.readFile(filePath);
    appIo.recordDiskRead(content.length);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('页面不存在');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=300'
  });
  res.end(content);
}

// ---------------------------------------------------------------------------
// 请求分发与服务启动
// ---------------------------------------------------------------------------

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  // 应用层网络：请求头 + 请求体计入接收，响应字节用 socket 前后差值计入发送。
  const CRLF = String.fromCharCode(13, 10);
  const headerBytes = Buffer.byteLength(
    `${req.method} ${req.url} HTTP/1.1${CRLF}${req.rawHeaders.join(CRLF)}${CRLF}${CRLF}`
  );
  appIo.recordNetwork(headerBytes, 0);
  const txBefore = req.socket.bytesWritten || 0;
  res.on('finish', () => {
    appIo.recordNetwork(0, (req.socket.bytesWritten || 0) - txBefore);
  });

  try {
    if (url.pathname.startsWith('/api/')) {
      for (const item of routes) {
        if (item.method !== req.method) continue;
        const match = url.pathname.match(item.pattern);
        if (!match) continue;
        const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readJson(req) : {};
        await item.handler(req, res, { params: match.slice(1), url, body });
        return;
      }
      throw new ApiError(404, 'NOT_FOUND', '接口不存在');
    }

    await serveStatic(req, res, url);
  } catch (error) {
    if (res.headersSent) {
      res.end();
      return;
    }
    sendError(res, error);
  }
});

server.listen(config.port, '0.0.0.0', () => {
  console.log('==============================================');
  console.log('  在线培训报名系统 V' + config.version);
  console.log('  本机访问：http://localhost:' + config.port);
  console.log('  数据库：' + config.db.database + ' @ ' + config.db.host + ':' + config.db.port);
  console.log('  演示学生：student001 / 123456');
  console.log('  教师：teacher001 / 123456（王老师，C101）');
  console.log('  管理员：admin / admin123');
  console.log('==============================================');
});

async function shutdown(signal) {
  console.log(`\n[server] 收到 ${signal}，正在关闭…`);
  server.close();
  try {
    await pool.end();
  } catch { /* ignore */ }
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
