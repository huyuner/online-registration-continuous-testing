'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { RegistrationRepository } = require('../../lib/repositories');
const { createPoolStub } = require('./support/fakes');

test('UT-REPO-01 事务正常结束：begin → commit → release', async () => {
  const pool = createPoolStub();
  const repository = new RegistrationRepository(pool);

  const result = await repository.transaction(async () => 'done');

  assert.equal(result, 'done');
  assert.deepEqual(
    pool.log.calls.map((item) => item.name),
    ['getConnection', 'beginTransaction', 'commit', 'release']
  );
});

test('UT-REPO-02 事务异常：rollback 后抛出，连接仍被释放', async () => {
  const pool = createPoolStub();
  const repository = new RegistrationRepository(pool);

  await assert.rejects(
    repository.transaction(async () => { throw new Error('BOOM'); }),
    /BOOM/
  );

  const names = pool.log.calls.map((item) => item.name);
  assert.ok(names.includes('rollback'));
  assert.equal(names.at(-1), 'release');
});

test('UT-REPO-03 锁定班次使用 SELECT ... FOR UPDATE', async () => {
  const pool = createPoolStub({
    queryImpl: async () => [[{
      id: 1, class_code: 'S202', capacity: 30, booked: 28, course_status: 'open', status: 'open'
    }], []]
  });
  const repository = new RegistrationRepository(pool);

  const cls = await repository.lockClass(1);

  assert.equal(cls.class_code, 'S202');
  const sql = pool.log.argsOf('query')[0][0];
  assert.match(sql, /FOR UPDATE/);
});

test('UT-REPO-04 编号序号取当前最大值加一，无记录时为 1', async () => {
  const emptyPool = createPoolStub({ queryImpl: async () => [[{ max_seq: 0 }], []] });
  assert.equal(await new RegistrationRepository(emptyPool).nextRegSequence(1), 1);

  const usedPool = createPoolStub({ queryImpl: async () => [[{ max_seq: 7 }], []] });
  assert.equal(await new RegistrationRepository(usedPool).nextRegSequence(1), 8);
});

test('UT-REPO-05 重复报名查询无记录时返回 null', async () => {
  const pool = createPoolStub({ queryImpl: async () => [[], []] });
  const repository = new RegistrationRepository(pool);

  const duplicate = await repository.findDuplicate({ classId: 1, userId: 7, phone: '13800138000' });

  assert.equal(duplicate, null);
  assert.match(pool.log.argsOf('query')[0][0], /class_id = \? AND \(user_id = \? OR phone = \?\)/);
});

test('UT-REPO-07 报名写入与名额增减使用同一执行器', async () => {
  const pool = createPoolStub({ queryImpl: async () => [{ insertId: 301 }, []] });
  const repository = new RegistrationRepository(pool);

  const id = await repository.insertEnrollment({
    regNo: 'REG-S202-001', userId: 7, classId: 1, phone: '13800138000', age: 20
  });
  await repository.incrementBooked(1);
  await repository.decrementBooked(1);
  await repository.deleteEnrollment(1);

  assert.equal(id, 301);
  const sqls = pool.log.argsOf('query').map((args) => args[0]);
  assert.match(sqls[0], /INSERT INTO enrollments/);
  assert.match(sqls[1], /booked = booked \+ 1/);
  assert.match(sqls[2], /GREATEST\(booked - 1, 0\)/);
  assert.match(sqls[3], /DELETE FROM enrollments/);
});

test('UT-REPO-08 取消前查询不存在记录时返回 null', async () => {
  const pool = createPoolStub({ queryImpl: async () => [[], []] });
  const repository = new RegistrationRepository(pool);

  assert.equal(await repository.findEnrollmentForUpdate(99), null);
});

test('UT-REPO-09 审计写入包含操作者、动作与目标', async () => {
  const pool = createPoolStub({ queryImpl: async () => [{}, []] });
  const repository = new RegistrationRepository(pool);

  await repository.writeAudit(7, 'ENROLL', 'enrollment', 301, { regNo: 'REG-S202-001' }, '127.0.0.1');

  const [sql, params] = pool.log.argsOf('query')[0];
  assert.match(sql, /INSERT INTO audit_logs/);
  assert.equal(params[0], 7);
  assert.equal(params[1], 'ENROLL');
  assert.equal(params[2], 'enrollment');
  assert.equal(params[3], '301');
});

test('UT-REPO-06 通知先写 pending，成功后再更新为 sent', async () => {
  const pool = createPoolStub({ queryImpl: async () => [{ insertId: 201 }, []] });
  const repository = new RegistrationRepository(pool);

  const notificationId = await repository.insertNotification({
    enrollmentId: 1, recipient: '13800138000', content: '正文', status: 'pending'
  });
  await repository.updateNotificationStatus(notificationId, 'sent');

  assert.equal(notificationId, 201);
  assert.match(pool.log.argsOf('query')[0][0], /INSERT INTO notifications/);
  assert.deepEqual(pool.log.argsOf('query')[1][1], ['sent', 201]);
});
