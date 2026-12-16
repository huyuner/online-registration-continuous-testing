'use strict';

/**
 * 报名业务服务。
 *
 * 业务规则（重复报名、名额上限、时间冲突、编号生成）集中在此，
 * 数据访问交给 RegistrationRepository，通知交给 SmsService，
 * 因此可以在不连接数据库的情况下用 Stub / Mock 做单元测试。
 */

const { ApiError } = require('./errors');
const { WEEKDAY, hm, formatRegNo } = require('./format');

function toNumber(value) {
  return Number(value);
}

class RegistrationService {
  constructor({
    repository,
    sms,
    clock = () => Date.now(),
    logger = console,
    // true 时回到 V2.1.1 的 MAX(报名号) 查询，仅用于性能优化对照实验。
    legacySequence = false
  }) {
    this.repository = repository;
    this.sms = sms;
    this.clock = clock;
    this.logger = logger;
    this.legacySequence = legacySequence;
  }

  /**
   * 创建报名。
   * 顺序：锁班次行 → 状态校验 → 重复校验 → 名额校验 → 时间冲突校验 →
   * 生成编号 → 写报名 → 名额 +1 → 发通知 → 审计。任何一步抛错整体回滚。
   */
  async register({ userId, classId, phone, age, ip, source }) {
    const startedAt = this.clock();

    const outcome = await this.repository.transaction(async (tx) => {
      const cls = await tx.lockClass(classId);
      if (!cls) throw new ApiError(404, 'CLASS_NOT_FOUND', '班次不存在');
      if (cls.course_status !== 'open') throw new ApiError(409, 'COURSE_CLOSED', '课程已关闭，不能报名');
      if (cls.status !== 'open') throw new ApiError(409, 'CLASS_CLOSED', '班次已关闭，不能报名');

      const duplicate = await tx.findDuplicate({ classId, userId, phone });
      if (duplicate) throw new ApiError(409, 'DUPLICATE', '你已报名该班次，请勿重复报名');

      const capacity = toNumber(cls.capacity);
      const booked = toNumber(cls.booked);
      if (booked >= capacity) {
        throw new ApiError(409, 'CLASS_FULL', '名额已满，报名失败', {
          booked,
          capacity,
          remaining: 0
        });
      }

      const conflict = await tx.findTimeConflict({
        userId,
        classId,
        weekday: cls.weekday,
        startTime: cls.start_time,
        endTime: cls.end_time
      });
      if (conflict) {
        throw new ApiError(
          409,
          'TIME_CONFLICT',
          `与《${conflict.title}》${conflict.class_name}（${hm(conflict.start_time)}–${hm(conflict.end_time)}）时间冲突`
        );
      }

      // 班次行已加锁：优化路径直接使用行内高水位，避免 MAX() 扫描；
      // legacySequence 为性能实验的优化前对照开关。
      const sequence = this.legacySequence
        ? await tx.nextRegSequence(classId)
        : await tx.nextRegSequence(classId, Number(cls.last_reg_seq || 0));
      const regNo = formatRegNo(cls.class_code, sequence);

      const enrollmentId = await tx.insertEnrollment({
        regNo, userId, classId, phone, age
      });

      await tx.incrementBooked(classId, sequence);

      const content = this.sms.compose({
        title: cls.title,
        className: cls.name,
        classCode: cls.class_code,
        weekday: cls.weekday,
        startTime: cls.start_time,
        endTime: cls.end_time,
        location: cls.location,
        regNo
      });
      const notification = await this.sms.send({ enrollmentId, phone, content }, tx);

      await tx.writeAudit(userId, 'ENROLL', 'enrollment', enrollmentId, {
        regNo, classId, classCode: cls.class_code, source: source || 'web'
      }, ip);

      return { cls, enrollmentId, regNo, content, notification, capacity, booked };
    });

    const { cls, enrollmentId, regNo, content, capacity, booked } = outcome;

    return {
      success: true,
      enrollmentId,
      regNo,
      classId,
      classCode: cls.class_code,
      className: cls.name,
      courseTitle: cls.title,
      weekday: toNumber(cls.weekday),
      weekdayText: WEEKDAY[cls.weekday],
      startTime: hm(cls.start_time),
      endTime: hm(cls.end_time),
      location: cls.location,
      phone,
      booked: booked + 1,
      capacity,
      remaining: capacity - booked - 1,
      notification: content,
      responseTimeMs: this.clock() - startedAt
    };
  }

  /** 取消报名：校验归属 → 删除记录 → 名额 -1 → 审计。 */
  async cancel({ enrollmentId, actor, ip }) {
    const outcome = await this.repository.transaction(async (tx) => {
      const enrollment = await tx.findEnrollmentForUpdate(enrollmentId);
      if (!enrollment) throw new ApiError(404, 'ENROLLMENT_NOT_FOUND', '报名记录不存在');

      if (actor.role !== 'admin' && toNumber(enrollment.user_id) !== toNumber(actor.id)) {
        throw new ApiError(403, 'FORBIDDEN', '无权取消他人的报名');
      }

      await tx.deleteEnrollment(enrollmentId);
      await tx.decrementBooked(enrollment.class_id);
      await tx.writeAudit(actor.id, 'CANCEL', 'enrollment', enrollmentId, {
        regNo: enrollment.reg_no, classId: enrollment.class_id, by: actor.role
      }, ip);

      return { enrollment };
    });

    const { enrollment } = outcome;
    const booked = Math.max(0, toNumber(enrollment.booked) - 1);

    return {
      success: true,
      enrollmentId,
      regNo: enrollment.reg_no,
      booked,
      capacity: toNumber(enrollment.capacity),
      remaining: toNumber(enrollment.capacity) - booked
    };
  }
}

module.exports = { RegistrationService, formatRegNo };
