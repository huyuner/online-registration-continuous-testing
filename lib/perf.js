'use strict';

/**
 * 性能实验支撑模块（V2.2.0）。
 *
 * 仅在 PERF_MODE=1 且请求来自本机回环地址时启用，提供：
 *   POST /api/perf/reset          复位专用性能班次（删除报名、设置容量）
 *   GET  /api/perf/check          一致性核查（records / currentPeople / capacity / duplicates）
 *   POST /api/perf/enroll         无 Cookie 的报名入口，供 JMeter 压测使用
 *   GET  /api/perf/query/courses  无 Cookie 的课程查询，复用正式查询 SQL
 *   GET  /api/perf/metrics        采样进程与数据库资源指标
 *
 * 这些接口使用独立课程 PERF101 / 班次 PERF101-01，不触碰 S201～S212 演示数据。
 */

const os = require('os');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { ApiError } = require('./errors');
const { requireText, requirePhone, requireAge } = require('./validators');
const { hashPassword } = require('./auth');
const { writeAudit } = require('./audit');
const { listCourses } = require('./course-query');
const appIo = require('./app-io');

const PERF_COURSE_CODE = 'PERF101';
const PERF_CLASS_CODE = 'PERF101-01';
const PERF_COURSE_TITLE = '性能测试专用课程';
const PERF_CLASS_NAME = '性能测试班';

function isLoopbackAddress(address) {
  if (!address) return false;
  const text = String(address).replace(/^::ffff:/, '');
  return text === '127.0.0.1' || text === '::1' || text === 'localhost';
}

function createPerfService({ pool, registrationService }) {
  // scrypt 哈希较慢，只在服务启动时计算一次，避免压测请求把 CPU 花在造账号上。
  const perfPasswordHash = hashPassword('123456');

  function assertEnabled() {
    if (!config.perf.enabled) {
      throw new ApiError(404, 'NOT_FOUND', '接口不存在');
    }
  }

  async function ensureFixture(executor) {
    await executor.query(
      `INSERT INTO courses (course_code, title, description, teacher, credits, category, status)
       VALUES (?, ?, ?, '性能测试', 1.0, '性能测试', 'open')
       ON DUPLICATE KEY UPDATE status = 'open'`,
      [PERF_COURSE_CODE, PERF_COURSE_TITLE,
        '仅供第十一至十三讲性能实验使用的专用课程，不对学生端展示。']
    );
    const [[course]] = await executor.query(
      'SELECT id FROM courses WHERE course_code = ?', [PERF_COURSE_CODE]
    );
    await executor.query(
      `INSERT INTO class_sessions
        (course_id, class_code, name, weekday, start_time, end_time, location,
         capacity, booked, last_reg_seq, semester, status)
       VALUES (?, ?, ?, 1, '08:00:00', '09:00:00', '性能实验室',
         ?, 0, 0, '性能实验', 'open')
       ON DUPLICATE KEY UPDATE status = 'open'`,
      [course.id, PERF_CLASS_CODE, PERF_CLASS_NAME, config.perf.maxCapacity]
    );
    const [[cls]] = await executor.query(
      `SELECT id, class_code, capacity, booked, last_reg_seq
       FROM class_sessions WHERE class_code = ?`,
      [PERF_CLASS_CODE]
    );
    return { courseId: course.id, classId: cls.id, classCode: cls.class_code };
  }

  async function reset({ capacity }) {
    assertEnabled();
    const target = Number(capacity);
    if (!Number.isInteger(target) || target < 0 || target > config.perf.maxCapacity) {
      throw new ApiError(400, 'VALIDATION_ERROR',
        `容量必须为 0–${config.perf.maxCapacity} 的整数`);
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const fixture = await ensureFixture(conn);
      // 性能班次独立，删除其报名记录（通知通过外键级联删除）。
      const [deleted] = await conn.query(
        'DELETE FROM enrollments WHERE class_id = ?', [fixture.classId]
      );
      await conn.query(
        `UPDATE class_sessions
         SET capacity = ?, booked = 0, last_reg_seq = 0
         WHERE id = ?`,
        [target, fixture.classId]
      );
      await writeAudit(conn, null, 'PERF_RESET', 'class', fixture.classId,
        { capacity: target, deleted: Number(deleted.affectedRows || 0) }, '127.0.0.1');
      await conn.commit();
      return {
        reset: true,
        classId: fixture.classId,
        classCode: fixture.classCode,
        capacity: target,
        booked: 0,
        deleted: Number(deleted.affectedRows || 0)
      };
    } catch (error) {
      try { await conn.rollback(); } catch { /* ignore */ }
      throw error;
    } finally {
      conn.release();
    }
  }

  async function check() {
    assertEnabled();
    const [rows] = await pool.query(
      `SELECT id, class_code, capacity, booked, last_reg_seq
       FROM class_sessions WHERE class_code = ?`,
      [PERF_CLASS_CODE]
    );
    const cls = rows[0];
    if (!cls) {
      return {
        success: true,
        exists: false,
        records: 0,
        distinctUsers: 0,
        currentPeople: 0,
        capacity: 0,
        duplicates: 0,
        duplicateUsers: 0,
        duplicatePhones: 0,
        consistent: true
      };
    }

    const [[stat]] = await pool.query(
      `SELECT COUNT(*) AS records,
              COUNT(DISTINCT user_id) AS distinct_users,
              COUNT(DISTINCT phone) AS distinct_phones
       FROM enrollments WHERE class_id = ?`,
      [cls.id]
    );
    const records = Number(stat.records);
    const distinctUsers = Number(stat.distinct_users);
    const distinctPhones = Number(stat.distinct_phones);
    const duplicateUsers = records - distinctUsers;
    const duplicatePhones = records - distinctPhones;
    const capacity = Number(cls.capacity);
    const currentPeople = Number(cls.booked);
    const consistent = records === currentPeople
      && duplicateUsers === 0
      && duplicatePhones === 0
      && records <= capacity;

    return {
      success: true,
      exists: true,
      classId: cls.id,
      classCode: cls.class_code,
      records,
      distinctUsers,
      distinctPhones,
      currentPeople,
      capacity,
      duplicates: duplicateUsers + duplicatePhones,
      duplicateUsers,
      duplicatePhones,
      lastRegSeq: Number(cls.last_reg_seq),
      consistent
    };
  }

  async function ensurePerfUser(executor, { studentNo, name, phone, age }) {
    await executor.query(
      `INSERT INTO users (student_no, password_hash, name, phone, age, role, status)
       VALUES (?, ?, ?, ?, ?, 'student', 'active')
       ON DUPLICATE KEY UPDATE
         id = LAST_INSERT_ID(id),
         name = VALUES(name),
         phone = VALUES(phone),
         age = VALUES(age),
         role = 'student',
         status = 'active'`,
      [studentNo, perfPasswordHash, name, phone, age]
    );
    const [[user]] = await executor.query(
      `SELECT id, student_no, name, phone, age, role, status
       FROM users WHERE student_no = ?`,
      [studentNo]
    );
    return user;
  }

  async function enroll({ studentNo, name, phone, age, ip }) {
    assertEnabled();
    const loginNo = requireText(studentNo, '学号', {
      min: 4,
      max: 20,
      pattern: /^[A-Za-z0-9_]+$/,
      patternMessage: '学号只能包含字母、数字和下划线'
    });
    const studentName = requireText(name || `性能学员${loginNo}`, '姓名', { min: 2, max: 20 });
    const studentPhone = requirePhone(phone);
    const studentAge = requireAge(age);

    // 只做一次无锁存在性检查；缺少专用班次时才建，避免每个压测请求都去
    // 更新 courses / class_sessions 行而与报名事务的 FOR UPDATE 形成死锁。
    let fixture = (await pool.query(
      'SELECT id FROM class_sessions WHERE class_code = ?', [PERF_CLASS_CODE]
    ))[0][0];
    if (!fixture) {
      const setupConn = await pool.getConnection();
      try {
        await setupConn.beginTransaction();
        fixture = await ensureFixture(setupConn);
        await setupConn.commit();
      } catch (error) {
        try { await setupConn.rollback(); } catch { /* ignore */ }
        throw error;
      } finally {
        setupConn.release();
      }
    }

    const conn = await pool.getConnection();
    let user;
    try {
      await conn.beginTransaction();
      user = await ensurePerfUser(conn, {
        studentNo: loginNo,
        name: studentName,
        phone: studentPhone,
        age: studentAge
      });
      await conn.commit();
    } catch (error) {
      try { await conn.rollback(); } catch { /* ignore */ }
      throw error;
    } finally {
      conn.release();
    }

    if (!user || user.status !== 'active' || user.role !== 'student') {
      throw new ApiError(400, 'VALIDATION_ERROR', '性能测试账号状态不可用');
    }

    // 已存在的行返回 {id}，新建时 ensureFixture 返回 {classId}，统一取班次主键。
    const classId = fixture.id ?? fixture.classId;

    const result = await registrationService.register({
      userId: user.id,
      classId,
      phone: studentPhone,
      age: studentAge,
      ip: ip || '127.0.0.1',
      source: 'perf'
    });
    return {
      success: true,
      message: '报名成功',
      studentNo: loginNo,
      ...result
    };
  }

  async function queryCourses({ keyword = '', category = '' }) {
    assertEnabled();
    const result = await listCourses(pool, { keyword, category });
    return { success: true, ...result };
  }

  // 进程 / 系统资源采样。
  // 进程 CPU 用 100 ms 自包含窗口采样，避免多次采样共享 last 值时的竞争；
  // 系统 CPU 用连续两次 os.cpus() 的时间差。
  let lastOsTimes = os.cpus().map((cpu) => ({ ...cpu.times }));

  async function metrics() {
    assertEnabled();

    // 事件循环延迟：用一个 0 ms 定时器测量排队时间。
    const lagStart = process.hrtime.bigint();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const eventLoopLagMs = Number(process.hrtime.bigint() - lagStart) / 1e6;

    // 进程 CPU：Windows 的 CPU 计时粒度约 15.6 ms，短窗口逐秒差值经常为 0；
    // 这里用“进程启动至今累计 CPU 时间 ÷ 运行秒数”给出稳定的平均占用率。
    const totalCpu = process.cpuUsage();
    const uptimeMs = Math.max(1, process.uptime() * 1000);
    const processCpuTotalMs = (totalCpu.user + totalCpu.system) / 1000;
    const processCpuPercent = processCpuTotalMs / uptimeMs * 100;

    const currentOsTimes = os.cpus().map((cpu) => ({ ...cpu.times }));
    let busyDelta = 0;
    let totalDelta = 0;
    for (let i = 0; i < currentOsTimes.length; i += 1) {
      const before = lastOsTimes[i] || { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 };
      const after = currentOsTimes[i];
      for (const key of ['user', 'nice', 'sys', 'idle', 'irq']) {
        const delta = (after[key] || 0) - (before[key] || 0);
        totalDelta += delta;
        if (key !== 'idle') busyDelta += delta;
      }
    }
    lastOsTimes = currentOsTimes;
    const systemCpuPercent = totalDelta > 0 ? busyDelta / totalDelta * 100 : 0;

    let db = {};
    try {
      const [rows] = await pool.query(
        `SHOW GLOBAL STATUS WHERE Variable_name IN
         ('Threads_connected','Threads_running','Innodb_row_lock_waits',
          'Innodb_row_lock_time_avg','Innodb_row_lock_current_waits','Queries','Uptime')`
      );
      for (const row of rows) db[row.Variable_name] = Number(row.Value);
    } catch (error) {
      db = { error: error.message };
    }

    const poolState = pool.pool || {};
    const memory = process.memoryUsage();
    return {
      success: true,
      ts: new Date().toISOString(),
      pid: process.pid,
      uptimeSec: Math.round(process.uptime()),
      version: config.version,
      legacySequence: config.perf.legacySequence,
      processCpuPercent: Number(processCpuPercent.toFixed(2)),
      processCpuTotalMs: Number(processCpuTotalMs.toFixed(0)),
      systemCpuPercent: Number(systemCpuPercent.toFixed(2)),
      loadAverage: os.loadavg(),
      rssMb: Number((memory.rss / 1024 / 1024).toFixed(1)),
      heapUsedMb: Number((memory.heapUsed / 1024 / 1024).toFixed(1)),
      externalMb: Number((memory.external / 1024 / 1024).toFixed(1)),
      eventLoopLagMs: Number(eventLoopLagMs.toFixed(2)),
      pool: {
        all: Number(poolState._allConnections?.length ?? 0),
        free: Number(poolState._freeConnections?.length ?? 0),
        queued: Number(poolState._connectionQueue?.length ?? 0)
      },
      db,
      appIo: appIo.snapshot()
    };
  }

  /** 读取最近一次 run-perf-suite 生成的 summary.csv，供管理端性能面板展示。 */
  function latestSummary() {
    assertEnabled();
    const resultsDir = path.join(__dirname, '..', 'perf', 'results');
    if (!fs.existsSync(resultsDir)) return { success: true, run: null, rows: [] };
    const dirs = fs.readdirSync(resultsDir, { withFileTypes: true })
      .filter((item) => item.isDirectory())
      .map((item) => ({
        name: item.name,
        time: fs.statSync(path.join(resultsDir, item.name)).mtimeMs
      }))
      .sort((a, b) => b.time - a.time);
    // 管理端优先展示正式 main-* 套件；只有没有 main 结果时才回退到最近一次运行。
    const ordered = dirs.filter((item) => item.name.startsWith('main-'))
      .concat(dirs.filter((item) => !item.name.startsWith('main-')));
    for (const dir of ordered) {
      const file = path.join(resultsDir, dir.name, 'summary.csv');
      if (!fs.existsSync(file)) continue;
      const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
      const header = lines[0].split(',');
      const rows = lines.slice(1).map((line) => {
        const cells = line.split(',');
        return Object.fromEntries(header.map((key, i) => [key, cells[i] ?? '']));
      });
      return { success: true, run: dir.name, rows };
    }
    return { success: true, run: null, rows: [] };
  }

  return {
    assertEnabled,
    reset,
    check,
    enroll,
    queryCourses,
    metrics,
    latestSummary,
    ensureFixture,
    constants: { PERF_COURSE_CODE, PERF_CLASS_CODE }
  };
}

module.exports = {
  createPerfService,
  isLoopbackAddress,
  PERF_COURSE_CODE,
  PERF_CLASS_CODE
};
