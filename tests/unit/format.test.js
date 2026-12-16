'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { maskPhone } = require('../../lib/format');

test('FMT-01 maskPhone 对 11 位纯数字按前 3 后 4 脱敏，其他输入兜底', () => {
  assert.equal(maskPhone('13800000001'), '138****0001');
  assert.equal(maskPhone('13912345678'), '139****5678');
  assert.equal(maskPhone('12000000000'), '120****0000');
  assert.equal(maskPhone('1380000000'), '***');
  assert.equal(maskPhone('138000000012'), '***');
  assert.equal(maskPhone('138abc00001'), '***');
  assert.equal(maskPhone(''), '');
  assert.equal(maskPhone(null), '');
  assert.equal(maskPhone(undefined), '');
});
