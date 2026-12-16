'use strict';

/** 星期文本，下标与 class_sessions.weekday 一致。 */
const WEEKDAY = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

/** 把 HH:MM:SS 截断为 HH:MM。 */
function hm(value) {
  return String(value || '').slice(0, 5);
}

/**
 * 报名编号格式：REG-<班次编号>-<三位序号>。
 * 序号超三位时自然延长，不截断。
 */
function formatRegNo(classCode, sequence) {
  return `REG-${classCode}-${String(sequence).padStart(3, '0')}`;
}

/** 手机号脱敏：前 3 位 + 4 个星号 + 后 4 位；仅 11 位纯数字时按此规则。 */
function maskPhone(phone) {
  const text = String(phone ?? '');
  if (/^\d{11}$/.test(text)) {
    return `${text.slice(0, 3)}****${text.slice(7)}`;
  }
  return text ? '***' : '';
}

module.exports = { WEEKDAY, hm, formatRegNo, maskPhone };
