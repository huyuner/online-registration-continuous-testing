'use strict';

/**
 * 输入校验模块（IdentityValidator 的等价实现）。
 * 所有函数为纯函数，不访问数据库和网络，可直接单元测试。
 */

const { ApiError } = require('./errors');
const config = require('../config');

// 第十四至十六讲：seeded 变体仅用于教学缺陷植入，默认使用正确规则。
const CT_SEEDED = config.ct && config.ct.variant === 'seeded';
const NAME_MIN = CT_SEEDED ? 1 : 2;
const PHONE_PATTERN = CT_SEEDED ? /^1\d{10}$/ : /^1[3-9]\d{9}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const AGE_MIN = 16;
const AGE_MAX = 60;

function fail(message) {
  return new ApiError(400, 'VALIDATION_ERROR', message);
}

/** 校验文本：类型、去空格后的长度、正则。 */
function requireText(value, label, options = {}) {
  const { min = 1, max = 200, pattern, patternMessage } = options;
  if (typeof value !== 'string') {
    throw fail(`${label}不能为空`);
  }
  const text = value.trim();
  if (text.length < min) {
    throw fail(min <= 1 ? `${label}不能为空` : `${label}至少 ${min} 个字符`);
  }
  if (text.length > max) {
    throw fail(`${label}不能超过 ${max} 个字符`);
  }
  if (pattern && !pattern.test(text)) {
    throw fail(patternMessage || `${label}格式不正确`);
  }
  return text;
}

/** 手机号：必须为 1 开头的 11 位数字。 */
function requirePhone(value) {
  const phone = requireText(value, '手机号', { max: 11 });
  if (!PHONE_PATTERN.test(phone)) {
    throw fail('手机号必须为 1 开头的 11 位数字');
  }
  return phone;
}

/** 年龄：16–60 岁整数。 */
function requireAge(value) {
  const age = Number(value);
  if (!Number.isInteger(age) || age < AGE_MIN || age > AGE_MAX) {
    throw fail(`年龄必须为 ${AGE_MIN}–${AGE_MAX} 岁的整数`);
  }
  return age;
}

/** 主键类编号：正整数。 */
function requireId(value, label = '编号') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw fail(`${label}不合法`);
  }
  return id;
}

/** 时间：HH:MM，返回补齐秒的字符串。 */
function requireTime(value, label) {
  const time = requireText(value, label, { max: 5 });
  if (!TIME_PATTERN.test(time)) {
    throw fail(`${label}格式应为 HH:MM`);
  }
  return `${time}:00`;
}

module.exports = {
  CT_SEEDED,
  NAME_MIN,
  PHONE_PATTERN,
  TIME_PATTERN,
  AGE_MIN,
  AGE_MAX,
  requireText,
  requirePhone,
  requireAge,
  requireId,
  requireTime
};
