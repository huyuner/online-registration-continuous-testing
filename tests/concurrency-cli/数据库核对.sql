-- ============================================================
-- 并发报名用例（TC_CONC_01）数据库核对脚本
-- 用法：跑完 并发报名测试.js 后，在 MySQL 客户端整段执行
-- 说明：把 @cls 换成你要核对的班次，默认 S202
-- ============================================================

SET @cls = 'S202';

-- 1. 最直接：已报人数是否超过容量（不超卖 = booked 不超过 capacity）
SELECT class_code,
       capacity,
       booked,
       capacity - booked AS remaining,
       CASE WHEN booked > capacity THEN '超卖'
            WHEN booked = capacity THEN '满员'
            ELSE '有余量' END AS state
FROM class_sessions
WHERE class_code = @cls;

-- 2. 交叉校验：booked 与真实报名记录数是否一致
SELECT cs.class_code,
       cs.capacity,
       cs.booked,
       COUNT(e.id) AS records,
       cs.booked - COUNT(e.id) AS diff,
       CASE WHEN cs.booked = COUNT(e.id) THEN 'OK' ELSE '不一致' END AS chk
FROM class_sessions cs
LEFT JOIN enrollments e ON e.class_id = cs.id
WHERE cs.class_code = @cls
GROUP BY cs.id;

-- 3. 全库扫一遍：有没有任何一个班次超卖
SELECT class_code, capacity, booked
FROM class_sessions
WHERE booked > capacity;          -- 期望：0 行

-- 4. 有没有重复报名（同一用户或同一手机号在同一班次出现多次）
SELECT class_id, user_id, phone, COUNT(*) AS cnt
FROM enrollments
GROUP BY class_id, user_id, phone
HAVING cnt > 1;                   -- 期望：0 行

-- 5. 报名号序列：总数 = 不同报名号数，最大序号应等于总人数（无重号、无跳号）
SELECT COUNT(*) AS total,
       COUNT(DISTINCT reg_no) AS distinct_regno,
       MIN(CAST(SUBSTRING_INDEX(reg_no, '-', -1) AS UNSIGNED)) AS min_seq,
       MAX(CAST(SUBSTRING_INDEX(reg_no, '-', -1) AS UNSIGNED)) AS max_seq
FROM enrollments
WHERE class_id = (SELECT id FROM class_sessions WHERE class_code = @cls);

-- 6. 事务痕迹：只有真正提交成功的那一笔才会产生通知
SELECT (SELECT COUNT(*) FROM enrollments WHERE class_id = cs.id) AS enrollments,
       (SELECT COUNT(*) FROM notifications n
          JOIN enrollments e ON e.id = n.enrollment_id
         WHERE e.class_id = cs.id) AS notifications
FROM class_sessions cs
WHERE cs.class_code = @cls;
-- 说明：重置脚本直接写库，不产生通知；所以这里的 notifications 条数
--       等于「真正走报名事务成功的次数」，并发测试跑一轮应只增加 1。

-- 7. 审计日志：每轮应只有 1 条 source=web 的 ENROLL
SELECT id, actor_id, action, target_id, detail, created_at
FROM audit_logs
WHERE action IN ('ENROLL', 'RESET_CLASS')
ORDER BY id DESC
LIMIT 10;

-- 8. 被拒绝的请求在库里应当零痕迹（把学号换成被拒的那个）
SELECT e.id, e.reg_no, u.student_no, e.status, e.created_at
FROM enrollments e
JOIN users u ON u.id = e.user_id
WHERE u.student_no = 'student002'
  AND e.class_id = (SELECT id FROM class_sessions WHERE class_code = @cls);
-- 期望：该用户若被拒绝，则 0 行

-- 9. 唯一索引（兜底防线，即使应用层漏判也不会写进重复数据）
SHOW INDEX FROM enrollments WHERE Key_name LIKE 'uk_%';
