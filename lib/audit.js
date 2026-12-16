'use strict';

/**
 * 审计日志写入。
 * executor 既可以是连接池，也可以是事务中的连接，便于与业务操作同事务提交。
 */
async function writeAudit(executor, actorId, action, targetType, targetId, detail, ip) {
  await executor.query(
    `INSERT INTO audit_logs (actor_id, action, target_type, target_id, detail, ip)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [actorId || null, action, targetType || null, targetId ? String(targetId) : null,
      detail ? JSON.stringify(detail) : null, ip || null]
  );
}

module.exports = { writeAudit };
