'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SmsService, MAX_CONTENT_LENGTH } = require('../../lib/sms-service');
const { createCallLog } = require('./support/fakes');

function createRepository() {
  const log = createCallLog();
  return {
    log,
    async insertNotification(payload) {
      log.record('insertNotification', [payload]);
      return 201;
    },
    async updateNotificationStatus(id, status) {
      log.record('updateNotificationStatus', [id, status]);
    }
  };
}

const PAYLOAD = {
  title: 'Python 程序设计',
  className: '春季班',
  classCode: 'S202',
  weekday: 1,
  startTime: '09:00:00',
  endTime: '11:00:00',
  location: 'A101',
  regNo: 'REG-S202-001'
};

test('UT-SMS-01 短信正文包含课程、班次、时间、地点和报名号', () => {
  const service = new SmsService({ repository: createRepository() });
  const content = service.compose(PAYLOAD);

  assert.match(content, /Python 程序设计/);
  assert.match(content, /周一 09:00-11:00/);
  assert.match(content, /A101/);
  assert.match(content, /REG-S202-001/);
});

test('UT-SMS-02 超长正文被截断到列宽以内', () => {
  const service = new SmsService({ repository: createRepository() });
  const content = service.compose({ ...PAYLOAD, title: '长'.repeat(400) });

  assert.equal(content.length, MAX_CONTENT_LENGTH);
  assert.ok(content.endsWith('…'));
});

test('UT-SMS-03 投递成功：先写 pending，再更新为 sent', async () => {
  const repository = createRepository();
  const service = new SmsService({ repository });

  const result = await service.send({ enrollmentId: 1, phone: '13800138000', content: '正文' });

  assert.equal(result.status, 'sent');
  assert.equal(repository.log.argsOf('insertNotification')[0][0].status, 'pending');
  assert.deepEqual(repository.log.argsOf('updateNotificationStatus')[0], [201, 'sent']);
});

test('UT-SMS-04 投递失败：状态记为 failed，不抛出异常', async () => {
  const repository = createRepository();
  const service = new SmsService({
    repository,
    transport: { async deliver() { throw new Error('GATEWAY_TIMEOUT'); } },
    logger: { warn() {}, error() {} }
  });

  const result = await service.send({ enrollmentId: 1, phone: '13800138000', content: '正文' });

  assert.equal(result.status, 'failed');
  assert.match(result.error.message, /GATEWAY_TIMEOUT/);
  assert.deepEqual(repository.log.argsOf('updateNotificationStatus')[0], [201, 'failed']);
});
