'use strict';

/**
 * 数据访问层。
 *
 * RegistrationRepository 负责报名写路径：事务、行锁、重复校验、编号生成、
 * 名额增减、通知写入。所有方法通过 executor 取连接，事务中的调用共享同一连接。
 * SessionRepository 负责报名读路径：用户已确认报名、班次详情。
 */

const { writeAudit } = require('./audit');

class RegistrationRepository {
  constructor(pool, options = {}) {
    this.pool = pool;
    this.conn = null;
    this.logger = options.logger || console;
  }

  /** 事务外直接使用连接池；事务中的实例由 createScoped 绑定连接。 */
  get executor() {
    return this.conn || this.pool;
  }

  /** 为单个连接创建仓储视图，避免并发事务共用实例状态。 */
  createScoped(conn) {
    const scoped = new RegistrationRepository(this.pool, { logger: this.logger });
    scoped.conn = conn;
    return scoped;
  }

  /**
   * 在单个连接上执行事务；work 抛出异常时整体回滚。
   * work 收到绑定该连接的仓储视图，所有读写自动落在同一事务内。
   */
  async transaction(work) {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await work(this.createScoped(conn));
      await conn.commit();
      return result;
    } catch (error) {
      try { await conn.rollback(); } catch (rollbackError) {
        this.logger.warn('[repository] 回滚失败：', rollbackError.message);
      }
      throw error;
    } finally {
      conn.release();
    }
  }

  /** 锁定班次行，防止并发请求同时读到旧名额。 */
  async lockClass(classId) {
    const [rows] = await this.executor.query(
      `SELECT cs.*, c.title, c.course_code, c.status AS course_status
       FROM class_sessions cs
       JOIN courses c ON c.id = cs.course_id
       WHERE cs.id = ?
       FOR UPDATE`,
      [classId]
    );
    return rows[0] || null;
  }

  /** 同一用户或同一手机号在同一班次只能有一条报名记录。 */
  async findDuplicate({ classId, userId, phone }) {
    const [rows] = await this.executor.query(
      `SELECT id FROM enrollments
       WHERE class_id = ? AND (user_id = ? OR phone = ?)
       LIMIT 1`,
      [classId, userId, phone]
    );
    return rows[0] || null;
  }

  /** 查找同一天时间重叠的其他已确认报名。 */
  async findTimeConflict({ userId, classId, weekday, startTime, endTime }) {
    const [rows] = await this.executor.query(
      `SELECT c.title, cs.name AS class_name, cs.start_time, cs.end_time
       FROM enrollments e
       JOIN class_sessions cs ON cs.id = e.class_id
       JOIN courses c ON c.id = cs.course_id
       WHERE e.user_id = ? AND e.class_id <> ? AND e.status = 'confirmed'
         AND cs.weekday = ?
         AND cs.start_time < ? AND cs.end_time > ?
       LIMIT 1`,
      [userId, classId, weekday, endTime, startTime]
    );
    return rows[0] || null;
  }

  /**
   * 生成下一个报名号序号。
   *
   * 优化路径（V2.2.0）：班次行已被 `SELECT ... FOR UPDATE` 锁定，
   * 直接读取 `class_sessions.last_reg_seq` 高水位并 +1，避免每次报名都
   * 对 enrollments 做 `MAX(SUBSTRING_INDEX(reg_no, '-', -1))` 全量扫描。
   * 对照路径（PERF_LEGACY_SEQUENCE=1）：保留 V2.1.1 的 MAX 查询，用于优化前后复测。
   */
  async nextRegSequence(classId, lastSeqHint) {
    if (Number.isInteger(lastSeqHint) && lastSeqHint >= 0) {
      return lastSeqHint + 1;
    }
    const [[row]] = await this.executor.query(
      `SELECT COALESCE(MAX(CAST(SUBSTRING_INDEX(reg_no, '-', -1) AS UNSIGNED)), 0) AS max_seq
       FROM enrollments WHERE class_id = ?`,
      [classId]
    );
    return Number(row.max_seq) + 1;
  }

  async insertEnrollment({ regNo, userId, classId, phone, age }) {
    const [result] = await this.executor.query(
      `INSERT INTO enrollments (reg_no, user_id, class_id, phone, age, status)
       VALUES (?, ?, ?, ?, ?, 'confirmed')`,
      [regNo, userId, classId, phone, age]
    );
    return result.insertId;
  }

  /** 名额 +1，同时推进班次内报名号高水位（seq 可选，兼容旧调用）。 */
  async incrementBooked(classId, sequence) {
    if (Number.isInteger(sequence) && sequence > 0) {
      await this.executor.query(
        `UPDATE class_sessions
         SET booked = booked + 1, last_reg_seq = GREATEST(last_reg_seq, ?)
         WHERE id = ?`,
        [sequence, classId]
      );
      return;
    }
    await this.executor.query('UPDATE class_sessions SET booked = booked + 1 WHERE id = ?', [classId]);
  }

  async decrementBooked(classId) {
    // 取消报名后同时回退高水位：只有被取消的是当前最大序号时才回退，
    // 保持与旧版 MAX(报名号) 一致的“取消后可复用最大序号”语义。
    await this.executor.query(
      `UPDATE class_sessions cs
       SET cs.booked = GREATEST(booked - 1, 0),
           cs.last_reg_seq = COALESCE((
             SELECT MAX(CAST(SUBSTRING_INDEX(e.reg_no, '-', -1) AS UNSIGNED))
             FROM enrollments e WHERE e.class_id = cs.id
           ), 0)
       WHERE cs.id = ?`,
      [classId]
    );
  }

  async insertNotification({ enrollmentId, channel = 'sms', recipient, content, status }) {
    const [result] = await this.executor.query(
      `INSERT INTO notifications (enrollment_id, channel, recipient, content, status)
       VALUES (?, ?, ?, ?, ?)`,
      [enrollmentId, channel, recipient, content, status]
    );
    return result.insertId;
  }

  async updateNotificationStatus(notificationId, status) {
    await this.executor.query('UPDATE notifications SET status = ? WHERE id = ?', [status, notificationId]);
  }

  /** 取消报名前锁定报名记录及其班次。 */
  async findEnrollmentForUpdate(enrollmentId) {
    const [rows] = await this.executor.query(
      `SELECT e.*, cs.class_code, cs.booked, cs.capacity, c.title
       FROM enrollments e
       JOIN class_sessions cs ON cs.id = e.class_id
       JOIN courses c ON c.id = cs.course_id
       WHERE e.id = ?
       FOR UPDATE`,
      [enrollmentId]
    );
    return rows[0] || null;
  }

  async deleteEnrollment(enrollmentId) {
    await this.executor.query('DELETE FROM enrollments WHERE id = ?', [enrollmentId]);
  }

  async writeAudit(actorId, action, targetType, targetId, detail, ip) {
    await writeAudit(this.executor, actorId, action, targetType, targetId, detail, ip);
  }
}

class SessionRepository {
  constructor(pool) {
    this.pool = pool;
  }

  /** 用户已确认的报名（含班次时间），用于判断重复与时间冲突。 */
  async listConfirmedByUser(userId) {
    const [rows] = await this.pool.query(
      `SELECT e.id, e.class_id, cs.weekday, cs.start_time, cs.end_time,
              cs.name AS class_name, cs.class_code, c.title, c.course_code
       FROM enrollments e
       JOIN class_sessions cs ON cs.id = e.class_id
       JOIN courses c ON c.id = cs.course_id
       WHERE e.user_id = ? AND e.status = 'confirmed'`,
      [userId]
    );
    return rows;
  }
}

module.exports = { RegistrationRepository, SessionRepository };
