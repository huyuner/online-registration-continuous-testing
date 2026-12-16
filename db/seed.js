'use strict';

const { hashPassword } = require('../lib/auth');

const SEED_STUDENT_COUNT = 30;

const COURSES = [
  {
    course_code: 'C101',
    title: '软件测试基础班',
    description: '面向零基础学员，系统讲解等价类划分、边界值分析、场景法、状态迁移与并发测试，并结合在线报名系统完成完整测试实践。',
    teacher: '王老师',
    credits: 3.0,
    category: '软件测试'
  },
  {
    course_code: 'C102',
    title: 'Web 前端开发',
    description: '从 HTML、CSS 到 JavaScript 与浏览器调试，完成一个可交互的报名页面，掌握前端表单校验与接口联调。',
    teacher: '李老师',
    credits: 2.5,
    category: '前端开发'
  },
  {
    course_code: 'C103',
    title: '数据库原理',
    description: '讲解关系模型、SQL、索引、事务与锁机制，重点分析并发报名场景下的行锁与数据一致性。',
    teacher: '赵老师',
    credits: 3.0,
    category: '数据库'
  },
  {
    course_code: 'C104',
    title: '项目管理',
    description: '覆盖进度、范围、风险与质量管理工作，结合小组实验练习任务分解、评审与交付。',
    teacher: '陈老师',
    credits: 2.0,
    category: '项目管理'
  },
  {
    course_code: 'C105',
    title: '人工智能应用基础',
    description: '介绍机器学习、提示词工程与智能应用开发，通过案例理解模型调用、数据处理和效果评估的基本方法。',
    teacher: '周老师',
    credits: 2.5,
    category: '人工智能'
  },
  {
    course_code: 'C106',
    title: '网络安全基础',
    description: '围绕身份认证、访问控制、常见 Web 漏洞与防护展开，结合实验理解安全测试与风险处置流程。',
    teacher: '吴老师',
    credits: 3.0,
    category: '网络安全'
  },
  {
    course_code: 'C107',
    title: '云计算与运维',
    description: '讲解云服务模型、容器化部署、监控与故障排查，完成一个小型 Web 应用的部署与运维实践。',
    teacher: '郑老师',
    credits: 2.5,
    category: '云计算'
  },
  {
    course_code: 'C108',
    title: '数据分析与可视化',
    description: '从数据清洗、统计分析到可视化表达，使用真实报名数据完成指标设计与图表呈现。',
    teacher: '孙老师',
    credits: 2.0,
    category: '数据分析'
  }
];

const CLASSES = [
  {
    course_code: 'C101', class_code: 'S201', name: '周五晚班',
    weekday: 5, start_time: '18:30', end_time: '20:30',
    location: '教学楼 A-302', capacity: 25, booked: 0
  },
  {
    course_code: 'C101', class_code: 'S202', name: '周六班',
    weekday: 6, start_time: '09:00', end_time: '11:00',
    location: '教学楼 A-301', capacity: 30, booked: 29
  },
  {
    course_code: 'C102', class_code: 'S203', name: '周六下午班',
    weekday: 6, start_time: '14:00', end_time: '16:00',
    location: '教学楼 B-205', capacity: 25, booked: 6
  },
  {
    course_code: 'C102', class_code: 'S204', name: '周日班',
    weekday: 7, start_time: '09:00', end_time: '11:00',
    location: '教学楼 B-206', capacity: 20, booked: 3
  },
  {
    course_code: 'C103', class_code: 'S205', name: '周六班',
    weekday: 6, start_time: '09:00', end_time: '11:00',
    location: '教学楼 A-401', capacity: 20, booked: 0
  },
  {
    course_code: 'C104', class_code: 'S206', name: '周日班',
    weekday: 7, start_time: '14:00', end_time: '16:00',
    location: '综合楼 C-101', capacity: 10, booked: 10
  },
  {
    course_code: 'C105', class_code: 'S207', name: '周六下午班',
    weekday: 6, start_time: '14:00', end_time: '16:00',
    location: '教学楼 D-201', capacity: 24, booked: 8
  },
  {
    course_code: 'C105', class_code: 'S208', name: '周日班',
    weekday: 7, start_time: '09:00', end_time: '11:00',
    location: '教学楼 D-202', capacity: 24, booked: 5
  },
  {
    course_code: 'C106', class_code: 'S209', name: '周日班',
    weekday: 7, start_time: '14:00', end_time: '16:00',
    location: '实验楼 E-301', capacity: 20, booked: 12
  },
  {
    course_code: 'C107', class_code: 'S210', name: '周五晚班',
    weekday: 5, start_time: '18:30', end_time: '20:30',
    location: '实验楼 E-302', capacity: 30, booked: 10
  },
  {
    course_code: 'C108', class_code: 'S211', name: '周六傍晚班',
    weekday: 6, start_time: '16:30', end_time: '18:30',
    location: '综合楼 C-201', capacity: 20, booked: 9
  },
  {
    course_code: 'C108', class_code: 'S212', name: '周日傍晚班',
    weekday: 7, start_time: '16:30', end_time: '18:30',
    location: '综合楼 C-202', capacity: 20, booked: 6
  }
];

// 预置学员使用真实感姓名，方便教师端名单、管理后台和截图展示。
const SEED_NAMES = [
  '陈思远', '林晓彤', '周子涵', '黄嘉豪', '吴雨桐', '徐浩然',
  '孙梦琪', '马俊杰', '朱雅婷', '胡宇轩', '郭欣怡', '何志强',
  '高梓萱', '罗文博', '郑佳怡', '梁泽宇', '谢晨阳', '宋诗涵',
  '唐一鸣', '许静怡', '韩嘉诚', '冯雨欣', '邓子豪', '曹思琪',
  '彭皓轩', '曾婉婷', '肖铭泽', '田若曦', '董家豪', '袁语嫣'
];

const DEMO_STUDENTS = [
  { student_no: 'student001', name: '张三', phone: '13800000001', age: 20 },
  { student_no: 'student002', name: '李四', phone: '13800000002', age: 22 },
  { student_no: 'student003', name: '王五', phone: '13800000003', age: 19 }
];

// 教师账号与课程一一对应：登录名为工号，密码统一 123456。
const DEMO_TEACHERS = [
  { login_no: 'teacher001', name: '王老师', course_code: 'C101' },
  { login_no: 'teacher002', name: '李老师', course_code: 'C102' },
  { login_no: 'teacher003', name: '赵老师', course_code: 'C103' },
  { login_no: 'teacher004', name: '陈老师', course_code: 'C104' },
  { login_no: 'teacher005', name: '周老师', course_code: 'C105' },
  { login_no: 'teacher006', name: '吴老师', course_code: 'C106' },
  { login_no: 'teacher007', name: '郑老师', course_code: 'C107' },
  { login_no: 'teacher008', name: '孙老师', course_code: 'C108' }
];

const SEED_ENROLLMENTS = [
  { class_code: 'S202', from: 0, count: 29 },
  { class_code: 'S203', from: 0, count: 6 },
  { class_code: 'S204', from: 6, count: 3 },
  { class_code: 'S206', from: 0, count: 10 },
  { class_code: 'S207', from: 10, count: 8 },
  { class_code: 'S208', from: 12, count: 5 },
  { class_code: 'S209', from: 10, count: 12 },
  { class_code: 'S210', from: 20, count: 10 },
  { class_code: 'S211', from: 0, count: 9 },
  { class_code: 'S212', from: 0, count: 6 }
];

function seedStudentNo(index) {
  return `seed${String(index + 1).padStart(3, '0')}`;
}

function seedPhone(index) {
  return `139${String(index + 1).padStart(8, '0')}`;
}

async function truncateAll(conn) {
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['notifications', 'audit_logs', 'enrollments', 'class_sessions', 'courses', 'users']) {
    await conn.query(`TRUNCATE TABLE ${table}`);
  }
  await conn.query('SET FOREIGN_KEY_CHECKS = 1');
}

/** 全量重建初始数据：8 门课程、12 个班次、3 个演示学生、1 个管理员、8 个教师、30 个预置学员、98 条历史报名 */
async function seedAll(conn) {
  await truncateAll(conn);

  const adminHash = hashPassword('admin123');
  await conn.query(
    `INSERT INTO users (student_no, password_hash, name, role, status) VALUES (?, ?, ?, 'admin', 'active')`,
    ['admin', adminHash, '系统管理员']
  );

  const studentHash = hashPassword('123456');
  const teacherIds = {};
  for (const teacher of DEMO_TEACHERS) {
    const [result] = await conn.query(
      `INSERT INTO users (student_no, password_hash, name, role, status) VALUES (?, ?, ?, 'teacher', 'active')`,
      [teacher.login_no, studentHash, teacher.name]
    );
    teacherIds[teacher.course_code] = result.insertId;
  }
  for (const student of DEMO_STUDENTS) {
    await conn.query(
      `INSERT INTO users (student_no, password_hash, name, phone, age, role) VALUES (?, ?, ?, ?, ?, 'student')`,
      [student.student_no, studentHash, student.name, student.phone, student.age]
    );
  }

  for (let i = 0; i < SEED_STUDENT_COUNT; i++) {
    await conn.query(
      `INSERT INTO users (student_no, password_hash, name, phone, age, role) VALUES (?, ?, ?, ?, ?, 'student')`,
      [seedStudentNo(i), studentHash, SEED_NAMES[i % SEED_NAMES.length], seedPhone(i), 18 + (i % 15)]
    );
  }

  const courseIds = {};
  for (const course of COURSES) {
    const [result] = await conn.query(
      `INSERT INTO courses (course_code, title, description, teacher, teacher_id, credits, category, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`,
      [course.course_code, course.title, course.description, course.teacher,
        teacherIds[course.course_code] ?? null, course.credits, course.category]
    );
    courseIds[course.course_code] = result.insertId;
  }

  const classIds = {};
  for (const cls of CLASSES) {
    const [result] = await conn.query(
      `INSERT INTO class_sessions
        (course_id, class_code, name, weekday, start_time, end_time, location, capacity, booked, last_reg_seq, semester, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '2026秋', 'open')`,
      [courseIds[cls.course_code], cls.class_code, cls.name, cls.weekday, cls.start_time,
        cls.end_time, cls.location, cls.capacity, cls.booked, cls.booked]
    );
    classIds[cls.class_code] = result.insertId;
  }

  const [seedUsers] = await conn.query(
    `SELECT id, student_no, phone, age FROM users WHERE student_no LIKE 'seed%' ORDER BY student_no`
  );

  for (const plan of SEED_ENROLLMENTS) {
    const classId = classIds[plan.class_code];
    for (let offset = 0; offset < plan.count; offset++) {
      const user = seedUsers[plan.from + offset];
      if (!user) continue;
      const seq = String(offset + 1).padStart(3, '0');
      await conn.query(
        `INSERT INTO enrollments (reg_no, user_id, class_id, phone, age, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'confirmed', DATE_SUB(NOW(), INTERVAL ? DAY))`,
        [`REG-${plan.class_code}-${seq}`, user.id, classId, user.phone, user.age, 20 - (offset % 20)]
      );
    }
    await conn.query('UPDATE class_sessions SET last_reg_seq = ? WHERE id = ?',
      [plan.count, classId]);
  }

  return {
    users: DEMO_STUDENTS.length + SEED_STUDENT_COUNT + DEMO_TEACHERS.length + 1,
    courses: COURSES.length,
    classes: CLASSES.length
  };
}

/**
 * 将指定班次重置为目标报名人数（仅用于测试）。
 * 删除该班次全部现有报名（通知级联删除），再用预置学员重建记录，确保 booked 与记录数一致。
 */
async function resetClass(conn, classCode, targetBooked) {
  const [rows] = await conn.query(
    `SELECT id, capacity FROM class_sessions WHERE class_code = ? FOR UPDATE`,
    [classCode]
  );
  if (rows.length === 0) {
    throw new Error(`班次 ${classCode} 不存在`);
  }

  const cls = rows[0];
  const target = Math.max(0, Math.min(Number(targetBooked), cls.capacity));

  await conn.query('DELETE FROM enrollments WHERE class_id = ?', [cls.id]);

  const [students] = await conn.query(
    `SELECT id, student_no, phone, age FROM users
     WHERE student_no LIKE 'seed%' ORDER BY student_no LIMIT ?`,
    [target]
  );

  for (let i = 0; i < students.length; i++) {
    const user = students[i];
    const seq = String(i + 1).padStart(3, '0');
    await conn.query(
      `INSERT INTO enrollments (reg_no, user_id, class_id, phone, age, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'confirmed', DATE_SUB(NOW(), INTERVAL ? MINUTE))`,
      [`REG-${classCode}-${seq}`, user.id, cls.id, user.phone, user.age, target - i]
    );
  }

  await conn.query('UPDATE class_sessions SET booked = ?, last_reg_seq = ? WHERE id = ?',
    [students.length, students.length, cls.id]);

  return {
    classId: cls.id,
    classCode,
    capacity: cls.capacity,
    booked: students.length,
    remaining: cls.capacity - students.length
  };
}

module.exports = { seedAll, resetClass, seedStudentNo, SEED_STUDENT_COUNT };
