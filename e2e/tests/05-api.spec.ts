import { test, expect } from './helpers/fixtures';
import {
  classByCode,
  classStatus,
  dbStatus,
  disposeAll,
  loginApi,
  registerStudent,
  resetClass,
  studentCourseByCode,
} from './helpers/api';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:3000';

test.describe('接口测试（请求、响应、权限、幂等与并发）', () => {
  test('[API-01] 健康检查返回版本与数据库连接状态', async ({ playwright }) => {
    const anonymous = await playwright.request.newContext({ baseURL: BASE_URL });
    try {
      const response = await anonymous.get('/api/health');
      expect(response.status()).toBe(200);
      const body = await response.json();
      expect(body.success).toBe(true);
      expect(body.status).toBe('ok');
      expect(body.database).toBe('connected');
      expect(body.version).toMatch(/^2\.3\./);
    } finally {
      await disposeAll(anonymous);
    }
  });

  test('[API-02] 登录接口：正确凭据 200，错误密码 401', async ({ playwright }) => {
    const context = await playwright.request.newContext({ baseURL: BASE_URL });
    try {
      const ok = await context.post('/api/auth/login', {
        data: { studentNo: 'student001', password: '123456' },
      });
      expect(ok.status()).toBe(200);
      const okBody = await ok.json();
      expect(okBody.user.studentNo).toBe('student001');
      expect(okBody.user.role).toBe('student');

      const bad = await context.post('/api/auth/login', {
        data: { studentNo: 'student001', password: 'bad-password' },
      });
      expect(bad.status()).toBe(401);
      expect((await bad.json()).code).toBe('INVALID_CREDENTIALS');
    } finally {
      await disposeAll(context);
    }
  });

  test('[API-03] 课程列表契约：字段、关键字与类别筛选', async ({ studentApi }) => {
    const all = await studentApi.get('/api/courses');
    expect(all.status()).toBe(200);
    const body = await all.json();
    expect(body.courses).toHaveLength(8);
    expect(body.categories).toHaveLength(8);
    expect(body.courses[0]).toEqual(expect.objectContaining({
      id: expect.any(Number),
      course_code: expect.any(String),
      title: expect.any(String),
      remaining_total: expect.any(Number),
    }));

    const byKeyword = await studentApi.get('/api/courses?keyword=' + encodeURIComponent('软件测试'));
    expect((await byKeyword.json()).courses).toHaveLength(1);

    const byCategory = await studentApi.get('/api/courses?category=' + encodeURIComponent('人工智能'));
    expect((await byCategory.json()).courses).toHaveLength(1);
  });

  test('[API-04] 课程详情契约：班次、余量与可报名状态', async ({ playwright, adminApi }) => {
    // 使用本轮新注册的学生，避免种子学生已报名 S202 造成 DUPLICATE
    await resetClass(adminApi, 'S202', 'normal');
    const student = await registerStudent(playwright);

    try {
      const detail = await studentCourseByCode(student.context, 'C101');
      expect(detail.classes).toHaveLength(2);

      const s202 = detail.classes.find((item) => item.class_code === 'S202');
      expect(s202).toBeTruthy();
      expect(s202).toEqual(expect.objectContaining({
        capacity: 30,
        booked: 29,
        remaining: 1,
        weekdayText: '周六',
        startTime: '09:00',
        endTime: '11:00',
      }));
      expect(s202!.enrollment).toEqual(expect.objectContaining({
        eligible: true,
        code: 'OK',
      }));
    } finally {
      await disposeAll(student.context);
    }
  });

  test('[API-05] 报名成功返回报名号、通知与名额结果', async ({ adminApi, studentApi }) => {
    await resetClass(adminApi, 'S202', 'normal');
    const cls = await classByCode(studentApi, 'C101', 'S202');

    const response = await studentApi.post('/api/enrollments', {
      data: { classId: cls.id, phone: '13800000001', age: 20 },
    });
    expect(response.status()).toBe(201);

    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.regNo).toBe('REG-S202-030');
    expect(body.classCode).toBe('S202');
    expect(body.booked).toBe(30);
    expect(body.remaining).toBe(0);
    expect(body.notification).toContain('报名成功');
    expect(body.notification).toContain('REG-S202-030');

    const status = await classStatus(adminApi, 'S202');
    expect(status.booked).toBe(30);
    expect(status.records).toBe(30);
  });

  test('[API-06] 报名参数校验：缺失、非法手机号与年龄边界全部 400', async ({ adminApi, studentApi }) => {
    await resetClass(adminApi, 'S201', 'empty');
    const cls = await classByCode(studentApi, 'C101', 'S201');

    const payloads = [
      { phone: '13800000001', age: 20 },
      { classId: 0, phone: '13800000001', age: 20 },
      { classId: cls.id, phone: '1380000000', age: 20 },
      { classId: cls.id, phone: '138000000012', age: 20 },
      { classId: cls.id, phone: '1380000ABCD', age: 20 },
      { classId: cls.id, phone: '13800000001', age: 15 },
      { classId: cls.id, phone: '13800000001', age: 61 },
      { classId: cls.id, phone: '13800000001', age: 20.5 },
      { classId: cls.id, phone: '13800000001', age: 'abc' },
    ];

    for (const payload of payloads) {
      const response = await studentApi.post('/api/enrollments', { data: payload });
      expect(response.status(), JSON.stringify(payload)).toBe(400);
      expect((await response.json()).code).toBe('VALIDATION_ERROR');
    }

    const status = await classStatus(adminApi, 'S201');
    expect(status.booked).toBe(0);
    expect(status.records).toBe(0);
  });

  test('[API-07] 重复报名返回 409 DUPLICATE 且数据不增加', async ({ adminApi, studentApi }) => {
    await resetClass(adminApi, 'S201', 'empty');
    const cls = await classByCode(studentApi, 'C101', 'S201');

    const first = await studentApi.post('/api/enrollments', {
      data: { classId: cls.id, phone: '13800000001', age: 20 },
    });
    expect(first.status()).toBe(201);

    const second = await studentApi.post('/api/enrollments', {
      data: { classId: cls.id, phone: '13800000001', age: 20 },
    });
    expect(second.status()).toBe(409);
    expect((await second.json()).code).toBe('DUPLICATE');

    const status = await classStatus(adminApi, 'S201');
    expect(status.booked).toBe(1);
    expect(status.records).toBe(1);
  });

  test('[API-08] 名额已满时返回 409 CLASS_FULL 且名额不变', async ({ adminApi, studentApi }) => {
    await resetClass(adminApi, 'S202', 'full');
    const cls = await classByCode(studentApi, 'C101', 'S202');

    const response = await studentApi.post('/api/enrollments', {
      data: { classId: cls.id, phone: '13800000001', age: 20 },
    });
    expect(response.status()).toBe(409);
    expect((await response.json()).code).toBe('CLASS_FULL');

    const status = await classStatus(adminApi, 'S202');
    expect(status.booked).toBe(30);
    expect(status.records).toBe(30);
  });

  test('[API-09] 时间冲突返回 409 TIME_CONFLICT', async ({ adminApi, studentApi }) => {
    await resetClass(adminApi, 'S202', 'normal');
    await resetClass(adminApi, 'S205', 'empty');
    const s202 = await classByCode(studentApi, 'C101', 'S202');
    const s205 = await classByCode(studentApi, 'C103', 'S205');

    const first = await studentApi.post('/api/enrollments', {
      data: { classId: s202.id, phone: '13800000001', age: 20 },
    });
    expect(first.status()).toBe(201);

    const conflict = await studentApi.post('/api/enrollments', {
      data: { classId: s205.id, phone: '13800000001', age: 20 },
    });
    expect(conflict.status()).toBe(409);
    expect((await conflict.json()).code).toBe('TIME_CONFLICT');
  });

  test('[API-10] 权限矩阵：未登录 401、学生访问管理接口 403、管理员报名 403', async ({
    playwright, adminApi, studentApi,
  }) => {
    const anonymous = await playwright.request.newContext({ baseURL: BASE_URL });
    try {
      const unauth = await anonymous.get('/api/enrollments/my');
      expect(unauth.status()).toBe(401);
      expect((await unauth.json()).code).toBe('UNAUTHORIZED');
    } finally {
      await disposeAll(anonymous);
    }

    const adminOnly = await studentApi.get('/api/admin/stats');
    expect(adminOnly.status()).toBe(403);

    const adminEnroll = await adminApi.post('/api/enrollments', {
      data: { classId: 1, phone: '13800000001', age: 20 },
    });
    expect(adminEnroll.status()).toBe(403);
  });

  test('[API-11] 同一学生并发重复提交只产生一条报名记录', async ({ adminApi, studentApi }) => {
    await resetClass(adminApi, 'S201', 'empty');
    const cls = await classByCode(studentApi, 'C101', 'S201');

    const payload = { classId: cls.id, phone: '13800000001', age: 20 };
    const [a, b] = await Promise.all([
      studentApi.post('/api/enrollments', { data: payload }),
      studentApi.post('/api/enrollments', { data: payload }),
    ]);

    expect([a.status(), b.status()].sort()).toEqual([201, 409]);
    const failed = a.status() === 409 ? a : b;
    expect((await failed.json()).code).toBe('DUPLICATE');

    const status = await classStatus(adminApi, 'S201');
    expect(status.booked).toBe(1);
    expect(status.records).toBe(1);
    expect(status.duplicates).toHaveLength(0);
  });

  test('[API-12] 两个学生并发抢最后一个名额仅一人成功且不超卖', async ({
    playwright, adminApi, studentApi,
  }) => {
    await resetClass(adminApi, 'S202', 'normal');
    const cls = await classByCode(studentApi, 'C101', 'S202');
    const student2 = await loginApi(playwright, 'student002', '123456');

    try {
      const [a, b] = await Promise.all([
        studentApi.post('/api/enrollments', {
          data: { classId: cls.id, phone: '13800000001', age: 20 },
        }),
        student2.post('/api/enrollments', {
          data: { classId: cls.id, phone: '13800000002', age: 22 },
        }),
      ]);

      expect([a.status(), b.status()].sort()).toEqual([201, 409]);
      const failed = a.status() === 409 ? a : b;
      expect((await failed.json()).code).toBe('CLASS_FULL');

      const status = await classStatus(adminApi, 'S202');
      expect(status.booked).toBe(30);
      expect(status.records).toBe(30);
      expect(status.remaining).toBe(0);
      expect(status.duplicates).toHaveLength(0);
      expect(status.overallConsistent).toBe(true);
    } finally {
      await disposeAll(student2);
    }
  });

  test('[API-13] 管理员导出 CSV：表头、BOM、内容类型与班次筛选', async ({ adminApi }) => {
    await resetClass(adminApi, 'S202', 'normal');
    const courses = await adminApi.get('/api/admin/classes');
    const classes = (await courses.json()).classes as Array<Record<string, any>>;
    const s202 = classes.find((item) => item.class_code === 'S202');

    const response = await adminApi.get(`/api/admin/enrollments.csv?classId=${s202!.id}`);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('text/csv');
    expect(response.headers()['content-disposition']).toContain('attachment');

    const text = await response.text();
    expect(text.startsWith('﻿')).toBe(true);
    expect(text).toContain('"报名号"');
    expect(text).toContain('"REG-S202-001"');
    expect(text).toContain('"REG-S202-029"');
  });

  test('[API-14] 管理端统计与数据库一致性', async ({ adminApi }) => {
    const stats = await adminApi.get('/api/admin/stats');
    expect(stats.status()).toBe(200);
    const statsBody = await stats.json();
    expect(statsBody.stats).toEqual(expect.objectContaining({
      courses: 8,
      classes: 12,
      students: expect.any(Number),
      enrollments: expect.any(Number),
    }));

    const status = await dbStatus(adminApi);
    expect(status.tables).toEqual(expect.objectContaining({
      users: expect.any(Number),
      courses: 8,
      classes: 12,
      enrollments: expect.any(Number),
    }));
    expect(status.consistent).toBe(true);
  });

  test('[API-15] 课程搜索使用参数化查询，注入字符串不返回全部数据', async ({ studentApi }) => {
    const response = await studentApi.get(
      '/api/courses?keyword=' + encodeURIComponent("' OR 1=1 --"),
    );
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.courses).toHaveLength(0);
  });

  test('[API-16] 非法 JSON 请求体返回 400 INVALID_JSON', async ({ studentApi }) => {
    const response = await studentApi.post('/api/enrollments', {
      headers: { 'Content-Type': 'application/json' },
      // 用 Buffer 发送原始字节，避免 Playwright 把字符串再 JSON 编码成合法 JSON
      data: Buffer.from('{"classId":', 'utf8'),
    });
    expect(response.status()).toBe(400);
    expect((await response.json()).code).toBe('INVALID_JSON');
  });

  test('[API-17] 不存在的课程、班次与报名记录返回 404', async ({ studentApi }) => {
    const course = await studentApi.get('/api/courses/999999');
    expect(course.status()).toBe(404);
    expect((await course.json()).code).toBe('COURSE_NOT_FOUND');

    const eligibility = await studentApi.get('/api/classes/999999/eligibility');
    expect(eligibility.status()).toBe(404);
    expect((await eligibility.json()).code).toBe('CLASS_NOT_FOUND');

    const cancel = await studentApi.delete('/api/enrollments/999999');
    expect(cancel.status()).toBe(404);
    expect((await cancel.json()).code).toBe('ENROLLMENT_NOT_FOUND');
  });

  test('[API-18] 课程关闭与班次关闭分别返回 COURSE_CLOSED / CLASS_CLOSED', async ({
    adminApi, studentApi,
  }) => {
    await resetClass(adminApi, 'S201', 'empty');
    const course = (await (await adminApi.get('/api/admin/courses')).json()).courses
      .find((item: any) => item.course_code === 'C101');
    const cls = (await (await adminApi.get('/api/admin/classes')).json()).classes
      .find((item: any) => item.class_code === 'S201');

    try {
      await adminApi.put(`/api/admin/courses/${course.id}`, { data: { status: 'closed' } });
      const courseClosed = await studentApi.post('/api/enrollments', {
        data: { classId: cls.id, phone: '13800000001', age: 20 },
      });
      expect(courseClosed.status()).toBe(409);
      expect((await courseClosed.json()).code).toBe('COURSE_CLOSED');

      await adminApi.put(`/api/admin/courses/${course.id}`, { data: { status: 'open' } });
      await adminApi.put(`/api/admin/classes/${cls.id}`, { data: { status: 'closed' } });
      const classClosed = await studentApi.post('/api/enrollments', {
        data: { classId: cls.id, phone: '13800000001', age: 20 },
      });
      expect(classClosed.status()).toBe(409);
      expect((await classClosed.json()).code).toBe('CLASS_CLOSED');
    } finally {
      await adminApi.put(`/api/admin/courses/${course.id}`, { data: { status: 'open' } });
      await adminApi.put(`/api/admin/classes/${cls.id}`, { data: { status: 'open' } });
    }
  });

  test('[API-19] 班次容量不能小于当前已报名人数', async ({ adminApi }) => {
    await resetClass(adminApi, 'S202', 'normal');
    const cls = (await (await adminApi.get('/api/admin/classes')).json()).classes
      .find((item: any) => item.class_code === 'S202');

    try {
      const response = await adminApi.put(`/api/admin/classes/${cls.id}`, {
        data: { capacity: 20 },
      });
      expect(response.status()).toBe(409);
      expect((await response.json()).code).toBe('CAPACITY_TOO_SMALL');
    } finally {
      await adminApi.put(`/api/admin/classes/${cls.id}`, { data: { capacity: 30 } });
    }
  });

  test('[API-20] 已有报名的班次不能删除', async ({ adminApi }) => {
    await resetClass(adminApi, 'S202', 'normal');
    const cls = (await (await adminApi.get('/api/admin/classes')).json()).classes
      .find((item: any) => item.class_code === 'S202');

    const response = await adminApi.delete(`/api/admin/classes/${cls.id}`);
    expect(response.status()).toBe(409);
    expect((await response.json()).code).toBe('CLASS_HAS_ENROLLMENTS');
  });

  test('[API-21] 管理员重置班次的 normal/full/empty 三种模式', async ({ adminApi }) => {
    const full = await resetClass(adminApi, 'S202', 'full');
    expect(full.booked).toBe(30);
    expect(full.remaining).toBe(0);

    const empty = await resetClass(adminApi, 'S202', 'empty');
    expect(empty.booked).toBe(0);
    expect(empty.remaining).toBe(30);

    const normal = await resetClass(adminApi, 'S202', 'normal');
    expect(normal.booked).toBe(29);
    expect(normal.remaining).toBe(1);
  });

  test('[API-22] 审计日志接口返回最近操作', async ({ adminApi }) => {
    const response = await adminApi.get('/api/admin/audit-logs?limit=5');
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body.logs)).toBe(true);
    expect(body.logs.length).toBeLessThanOrEqual(5);
    if (body.logs.length > 0) {
      expect(body.logs[0]).toEqual(expect.objectContaining({
        id: expect.any(Number),
        action: expect.any(String),
      }));
    }
  });

  test('[API-23] 报名成功后通知列表包含报名号与 sent 状态', async ({ adminApi, studentApi }) => {
    await resetClass(adminApi, 'S203', 'empty');
    const cls = await classByCode(studentApi, 'C102', 'S203');

    const enrolled = await studentApi.post('/api/enrollments', {
      data: { classId: cls.id, phone: '13800000001', age: 20 },
    });
    expect(enrolled.status()).toBe(201);
    const regNo = (await enrolled.json()).regNo;

    const notifications = await studentApi.get('/api/notifications/my');
    expect(notifications.status()).toBe(200);
    const body = await notifications.json();
    const item = body.notifications.find((row: any) => row.reg_no === regNo);
    expect(item).toBeTruthy();
    expect(item.status).toBe('sent');
    expect(item.channel).toBe('sms');
    expect(item.recipient).toBe('13800000001');
  });
});
