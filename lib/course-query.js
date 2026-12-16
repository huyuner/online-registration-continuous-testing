'use strict';

/**
 * 课程列表查询。
 *
 * 正式接口 GET /api/courses 与性能实验接口 GET /api/perf/query/courses
 * 共用同一段 SQL，确保压测测量的就是产品真实查询路径，而不是另写的测试 SQL。
 */
async function listCourses(executor, { keyword = '', category = '' } = {}) {
  const conditions = [`c.status = 'open'`];
  const params = [];
  if (keyword) {
    conditions.push('(c.title LIKE ? OR c.teacher LIKE ? OR c.course_code LIKE ?)');
    const like = `%${keyword}%`;
    params.push(like, like, like);
  }
  if (category) {
    conditions.push('c.category = ?');
    params.push(category);
  }

  const [rows] = await executor.query(
    `SELECT c.id, c.course_code, c.title, c.teacher, c.credits, c.category, c.description, c.status,
            COUNT(cs.id) AS class_count,
            COALESCE(SUM(CASE WHEN cs.status = 'open' THEN 1 ELSE 0 END), 0) AS open_class_count,
            COALESCE(SUM(CASE WHEN cs.status = 'open' THEN GREATEST(cs.capacity - cs.booked, 0) ELSE 0 END), 0) AS remaining_total
     FROM courses c
     LEFT JOIN class_sessions cs ON cs.course_id = c.id
     WHERE ${conditions.join(' AND ')}
     GROUP BY c.id, c.course_code, c.title, c.teacher, c.credits, c.category, c.description, c.status
     ORDER BY c.course_code`,
    params
  );

  const [categories] = await executor.query(
    `SELECT DISTINCT category FROM courses WHERE status = 'open' AND category IS NOT NULL ORDER BY category`
  );

  return {
    courses: rows.map((row) => ({
      ...row,
      credits: Number(row.credits),
      class_count: Number(row.class_count),
      open_class_count: Number(row.open_class_count),
      remaining_total: Number(row.remaining_total)
    })),
    categories: categories.map((item) => item.category)
  };
}

module.exports = { listCourses };
