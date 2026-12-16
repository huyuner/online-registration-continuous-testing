'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { RegistrationService } = require('../../lib/enrollment-service');
const { formatRegNo } = require('../../lib/format');
const { createRepositoryStub, createSmsStub, sampleClass } = require('./support/fakes');

function buildService(repoOverrides = {}, smsOverrides = {}) {
  const repository = createRepositoryStub(repoOverrides);
  const sms = createSmsStub(smsOverrides);
  const service = new RegistrationService({
    repository,
    sms,
    clock: () => 1000,
    logger: { warn() {}, error() {} }
  });
  return { service, repository, sms };
}

const APPLICANT = { userId: 7, classId: 1, phone: '13800138000', age: 20, ip: '127.0.0.1' };

function expectCode(promise, code) {
  return assert.rejects(promise, (error) => {
    assert.equal(error.code, code);
    return true;
  });
}

test('UT-SVC-01 正常报名返回编号、名额与通知内容', async () => {
  const { service, repository, sms } = buildService(
    { lockClass: async () => sampleClass({ booked: 28, capacity: 30 }), nextRegSequence: async () => 1 },
    { compose: () => '通知正文' }
  );

  const result = await service.register(APPLICANT);

  assert.equal(result.success, true);
  assert.equal(result.regNo, 'REG-S202-001');
  assert.equal(result.booked, 29);
  assert.equal(result.remaining, 1);
  assert.equal(result.notification, '通知正文');
  assert.equal(repository.log.countOf('insertEnrollment'), 1);
  assert.equal(repository.log.countOf('incrementBooked'), 1);
  assert.equal(sms.log.countOf('send'), 1);
  assert.equal(repository.log.countOf('writeAudit'), 1);
});

test('UT-SVC-02 名额为 0 时拒绝，不写报名、不发通知（Mock 验证未调用）', async () => {
  const { service, repository, sms } = buildService({
    lockClass: async () => sampleClass({ booked: 30, capacity: 30 })
  });

  await expectCode(service.register(APPLICANT), 'CLASS_FULL');

  assert.equal(repository.log.countOf('insertEnrollment'), 0);
  assert.equal(repository.log.countOf('incrementBooked'), 0);
  assert.equal(sms.log.countOf('send'), 0);
});

test('UT-SVC-03 剩余 1 个名额时可以报名，剩余数归零', async () => {
  const { service } = buildService({
    lockClass: async () => sampleClass({ booked: 29, capacity: 30 })
  });

  const result = await service.register(APPLICANT);

  assert.equal(result.booked, 30);
  assert.equal(result.remaining, 0);
});

test('UT-SVC-04 重复报名被拒绝', async () => {
  const { service, repository } = buildService({ findDuplicate: async () => ({ id: 5 }) });

  await expectCode(service.register(APPLICANT), 'DUPLICATE');

  assert.equal(repository.log.countOf('insertEnrollment'), 0);
});

test('UT-SVC-05 班次不存在返回 404', async () => {
  const { service } = buildService({ lockClass: async () => null });

  await assert.rejects(service.register(APPLICANT), (error) => {
    assert.equal(error.status, 404);
    assert.equal(error.code, 'CLASS_NOT_FOUND');
    return true;
  });
});

test('UT-SVC-06 课程关闭或班次关闭都被拒绝', async () => {
  const closedCourse = buildService({
    lockClass: async () => sampleClass({ course_status: 'closed' })
  });
  await expectCode(closedCourse.service.register(APPLICANT), 'COURSE_CLOSED');

  const closedClass = buildService({
    lockClass: async () => sampleClass({ status: 'closed' })
  });
  await expectCode(closedClass.service.register(APPLICANT), 'CLASS_CLOSED');
});

test('UT-SVC-07 时间冲突被拒绝并带出冲突信息', async () => {
  const { service } = buildService({
    findTimeConflict: async () => ({
      title: '数据结构', class_name: '周三班', start_time: '10:00:00', end_time: '12:00:00'
    })
  });

  await assert.rejects(service.register(APPLICANT), (error) => {
    assert.equal(error.code, 'TIME_CONFLICT');
    assert.match(error.message, /数据结构/);
    return true;
  });
});

test('UT-SVC-08 报名编号随班次序号递增', async () => {
  const { service } = buildService({ nextRegSequence: async () => 4 });

  const result = await service.register(APPLICANT);

  assert.equal(result.regNo, 'REG-S202-004');
});

test('UT-SVC-09 短信失败不影响报名成功（异常路径）', async () => {
  const { service, repository } = buildService({}, { send: async () => ({ status: 'failed' }) });

  const result = await service.register(APPLICANT);

  assert.equal(result.success, true);
  assert.equal(repository.log.countOf('insertEnrollment'), 1);
});

test('UT-SVC-10 仓储写入异常向上抛出，未执行后续步骤', async () => {
  const { service, repository } = buildService({
    insertEnrollment: async () => { throw new Error('ER_LOCK_WAIT_TIMEOUT'); }
  });

  await assert.rejects(service.register(APPLICANT), /ER_LOCK_WAIT_TIMEOUT/);

  assert.equal(repository.log.countOf('incrementBooked'), 0);
  assert.equal(repository.log.countOf('writeAudit'), 0);
});

test('UT-SVC-11 取消本人报名：删除记录、名额减 1、写审计', async () => {
  const { service, repository } = buildService({
    findEnrollmentForUpdate: async () => ({
      id: 9, user_id: 7, class_id: 1, reg_no: 'REG-S202-009', booked: 29, capacity: 30
    })
  });

  const result = await service.cancel({ enrollmentId: 9, actor: { id: 7, role: 'student' }, ip: '127.0.0.1' });

  assert.equal(result.booked, 28);
  assert.equal(result.remaining, 2);
  assert.equal(repository.log.countOf('deleteEnrollment'), 1);
  assert.equal(repository.log.countOf('decrementBooked'), 1);
});

test('UT-SVC-12 取消他人报名返回 403（越权）', async () => {
  const { service, repository } = buildService({
    findEnrollmentForUpdate: async () => ({
      id: 9, user_id: 7, class_id: 1, reg_no: 'REG-S202-009', booked: 29, capacity: 30
    })
  });

  await assert.rejects(
    service.cancel({ enrollmentId: 9, actor: { id: 8, role: 'student' } }),
    (error) => {
      assert.equal(error.status, 403);
      assert.equal(error.code, 'FORBIDDEN');
      return true;
    }
  );
  assert.equal(repository.log.countOf('deleteEnrollment'), 0);
});

test('UT-SVC-13 管理员可以取消任意报名', async () => {
  const { service, repository } = buildService({
    findEnrollmentForUpdate: async () => ({
      id: 9, user_id: 7, class_id: 1, reg_no: 'REG-S202-009', booked: 29, capacity: 30
    })
  });

  const result = await service.cancel({ enrollmentId: 9, actor: { id: 1, role: 'admin' } });

  assert.equal(result.success, true);
  assert.equal(repository.log.countOf('deleteEnrollment'), 1);
});

test('UT-SVC-14 报名编号格式补零到三位', () => {
  assert.equal(formatRegNo('S202', 1), 'REG-S202-001');
  assert.equal(formatRegNo('S202', 12), 'REG-S202-012');
  assert.equal(formatRegNo('S202', 999), 'REG-S202-999');
  assert.equal(formatRegNo('S202', 1000), 'REG-S202-1000');
});
