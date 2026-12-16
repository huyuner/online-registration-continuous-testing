'use strict';

/**
 * 业务错误类型。
 * 状态码与错误码由业务层决定，HTTP 层只负责序列化。
 */
class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details || null;
  }
}

module.exports = { ApiError };
