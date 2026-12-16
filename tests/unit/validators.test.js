'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  requireText,
  requirePhone,
  requireAge,
  requireId,
  requireTime
} = require('../../lib/validators');

function expectCode(fn, code) {
  assert.throws(fn, (error) => {
    assert.equal(error.code, code);
    assert.equal(error.status, 400);
    return true;
  });
}

test('VALID-01 合法手机号通过并返回去空格结果', () => {
  assert.equal(requirePhone(' 13800138000 '), '13800138000');
});

test('VALID-02 手机号 10 位被拒绝（长度下边界外）', () => {
  expectCode(() => requirePhone('1380013800'), 'VALIDATION_ERROR');
});

test('VALID-03 手机号 12 位被拒绝（长度上边界外）', () => {
  expectCode(() => requirePhone('138001380000'), 'VALIDATION_ERROR');
});

test('VALID-04 手机号含字母被拒绝（格式）', () => {
  expectCode(() => requirePhone('13800138A00'), 'VALIDATION_ERROR');
});

test('VALID-05 手机号非字符串被拒绝', () => {
  expectCode(() => requirePhone(13800138000), 'VALIDATION_ERROR');
});

test('VALID-06 年龄 16 与 60 为合法边界', () => {
  assert.equal(requireAge(16), 16);
  assert.equal(requireAge(60), 60);
  assert.equal(requireAge('60'), 60);
});

test('VALID-07 年龄 15、61 与非整数被拒绝', () => {
  expectCode(() => requireAge(15), 'VALIDATION_ERROR');
  expectCode(() => requireAge(61), 'VALIDATION_ERROR');
  expectCode(() => requireAge(20.5), 'VALIDATION_ERROR');
});

test('VALID-08 文本空串与超长被拒绝，边界长度通过', () => {
  expectCode(() => requireText('   ', '姓名'), 'VALIDATION_ERROR');
  assert.equal(requireText(' 张三 ', '姓名'), '张三');
  assert.equal(requireText('a'.repeat(200), '姓名'), 'a'.repeat(200));
  expectCode(() => requireText('a'.repeat(201), '姓名'), 'VALIDATION_ERROR');
});

test('VALID-09 主键类编号必须为正整数', () => {
  assert.equal(requireId('12'), 12);
  expectCode(() => requireId(0), 'VALIDATION_ERROR');
  expectCode(() => requireId(-3), 'VALIDATION_ERROR');
  expectCode(() => requireId(1.5), 'VALIDATION_ERROR');
});

test('VALID-10 时间格式 HH:MM 校验并补齐秒', () => {
  assert.equal(requireTime('08:30', '开始时间'), '08:30:00');
  assert.equal(requireTime('23:59', '开始时间'), '23:59:00');
  expectCode(() => requireTime('24:00', '开始时间'), 'VALIDATION_ERROR');
  expectCode(() => requireTime('8:30', '开始时间'), 'VALIDATION_ERROR');
  expectCode(() => requireTime('08:60', '开始时间'), 'VALIDATION_ERROR');
});
