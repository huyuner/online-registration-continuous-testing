'use strict';

/**
 * 短信通知服务。
 *
 * 通知记录先以 pending 写入，投递成功改为 sent、失败改为 failed。
 * 投递失败不回滚报名：报名与通知是两类副作用，通知失败不能撤销已占用的名额，
 * 由失败状态触发后续补偿或重试。
 */

const { WEEKDAY, hm } = require('./format');

const MAX_CONTENT_LENGTH = 255;

function truncate(text, max) {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

class SmsService {
  constructor({ repository, transport, logger = console }) {
    this.repository = repository;
    // 没有接入真实网关时使用空投递，保持接口可替换。
    this.transport = transport || { async deliver() {} };
    this.logger = logger;
  }

  /** 生成短信正文，长度受 notifications.content 列宽限制。 */
  compose({ title, className, classCode, weekday, startTime, endTime, location, regNo }) {
    const text = `【在线报名】报名成功！课程：${title}；班次：${className}（${classCode}）；`
      + `时间：${WEEKDAY[weekday]} ${hm(startTime)}-${hm(endTime)}；地点：${location}；`
      + `报名号：${regNo}。请按时参加。`;
    return truncate(text, MAX_CONTENT_LENGTH);
  }

  /**
   * 发送通知。repository 参数用于传入事务作用域的仓储，
   * 保证通知写入与报名在同一个连接、同一个事务内完成。
   */
  async send({ enrollmentId, phone, content }, repository = this.repository) {
    const notificationId = await repository.insertNotification({
      enrollmentId,
      channel: 'sms',
      recipient: phone,
      content,
      status: 'pending'
    });

    try {
      await this.transport.deliver({ phone, content });
      await repository.updateNotificationStatus(notificationId, 'sent');
      return { notificationId, status: 'sent' };
    } catch (error) {
      this.logger.warn('[sms] 投递失败，报名记录保留：', error.message);
      try {
        await repository.updateNotificationStatus(notificationId, 'failed');
      } catch (updateError) {
        this.logger.error('[sms] 失败状态写入失败：', updateError.message);
      }
      return { notificationId, status: 'failed', error };
    }
  }
}

module.exports = { SmsService, MAX_CONTENT_LENGTH, truncate };
