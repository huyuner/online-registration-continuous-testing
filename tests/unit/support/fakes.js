'use strict';

/**
 * 单元测试替身。
 * Stub：预设返回数据，代替数据库与外部服务。
 * Mock：记录调用次数与参数，用于验证交互行为。
 */

function createCallLog() {
  const calls = [];
  return {
    calls,
    record(name, args) {
      calls.push({ name, args });
    },
    countOf(name) {
      return calls.filter((item) => item.name === name).length;
    },
    argsOf(name) {
      return calls.filter((item) => item.name === name).map((item) => item.args);
    }
  };
}

/** 默认班次：容量 30，已报名 28，周一 09:00-11:00。 */
function sampleClass(overrides = {}) {
  return {
    id: 1,
    class_code: 'S202',
    name: '春季班',
    title: 'Python 程序设计',
    course_code: 'C001',
    course_status: 'open',
    status: 'open',
    weekday: 1,
    start_time: '09:00:00',
    end_time: '11:00:00',
    location: 'A101',
    capacity: 30,
    booked: 28,
    ...overrides
  };
}

/** 注册仓储替身；未指定的方法返回中性值。 */
function createRepositoryStub(overrides = {}) {
  const log = createCallLog();
  const base = {
    transaction: async (work) => work(repository),
    lockClass: async () => sampleClass(),
    findDuplicate: async () => null,
    findTimeConflict: async () => null,
    nextRegSequence: async () => 1,
    insertEnrollment: async () => 101,
    incrementBooked: async () => {},
    decrementBooked: async () => {},
    insertNotification: async () => 201,
    updateNotificationStatus: async () => {},
    writeAudit: async () => {},
    findEnrollmentForUpdate: async () => null,
    deleteEnrollment: async () => {}
  };
  const repository = { log };
  for (const [name, fn] of Object.entries(base)) {
    repository[name] = async (...args) => {
      log.record(name, args);
      return (overrides[name] || fn)(...args);
    };
  }
  return repository;
}

/** 短信服务替身：compose 返回固定文本，send 记录调用。 */
function createSmsStub(overrides = {}) {
  const log = createCallLog();
  return {
    log,
    compose: (payload) => {
      log.record('compose', [payload]);
      return overrides.compose ? overrides.compose(payload) : `SMS:${payload.regNo}`;
    },
    send: async (payload) => {
      log.record('send', [payload]);
      return overrides.send ? overrides.send(payload) : { status: 'sent' };
    }
  };
}

/** 连接池替身，记录 begin/commit/rollback/release。 */
function createPoolStub({ queryImpl } = {}) {
  const log = createCallLog();
  const conn = {
    async query(sql, params) {
      log.record('query', [sql, params]);
      if (queryImpl) return queryImpl(sql, params);
      return [[], []];
    },
    async beginTransaction() { log.record('beginTransaction', []); },
    async commit() { log.record('commit', []); },
    async rollback() { log.record('rollback', []); },
    release() { log.record('release', []); }
  };
  return {
    log,
    conn,
    async getConnection() {
      log.record('getConnection', []);
      return conn;
    },
    async query(sql, params) {
      log.record('query', [sql, params]);
      if (queryImpl) return queryImpl(sql, params);
      return [[], []];
    }
  };
}

module.exports = {
  createCallLog,
  sampleClass,
  createRepositoryStub,
  createSmsStub,
  createPoolStub
};
