import { test, expect } from './helpers/fixtures';
import {
  classByCode,
  classStatus,
  disposeAll,
  loginApi,
  resetClass,
} from './helpers/api';

test.describe('@regression P0 回归测试', () => {
  test('[REG-01] 最后名额正常报名成功', async ({ adminApi, studentApi }) => {
    await resetClass(adminApi, 'S202', 'normal');
    const cls = await classByCode(studentApi, 'C101', 'S202');
    const response = await studentApi.post('/api/enrollments', {
      data: { classId: cls.id, phone: '13800000001', age: 20 },
    });

    expect(response.status()).toBe(201);
    expect((await response.json()).regNo).toBe('REG-S202-030');
    const status = await classStatus(adminApi, 'S202');
    expect(status.booked).toBe(30);
    expect(status.records).toBe(30);
  });

  test('[REG-02] 重复报名被拒绝且不新增记录', async ({ adminApi, studentApi }) => {
    await resetClass(adminApi, 'S201', 'empty');
    const cls = await classByCode(studentApi, 'C101', 'S201');
    const payload = { classId: cls.id, phone: '13800000001', age: 20 };

    expect((await studentApi.post('/api/enrollments', { data: payload })).status()).toBe(201);
    const duplicate = await studentApi.post('/api/enrollments', { data: payload });

    expect(duplicate.status()).toBe(409);
    expect((await duplicate.json()).code).toBe('DUPLICATE');
    const status = await classStatus(adminApi, 'S201');
    expect(status.booked).toBe(1);
    expect(status.records).toBe(1);
  });

  test('[REG-03] 满员报名被拒绝且名额不变', async ({ adminApi, studentApi }) => {
    await resetClass(adminApi, 'S202', 'full');
    const cls = await classByCode(studentApi, 'C101', 'S202');
    const response = await studentApi.post('/api/enrollments', {
      data: { classId: cls.id, phone: '13800000001', age: 20 },
    });

    expect(response.status()).toBe(409);
    expect((await response.json()).code).toBe('CLASS_FULL');
    const status = await classStatus(adminApi, 'S202');
    expect(status.booked).toBe(30);
  });

  test('[REG-04] 时间冲突报名被拒绝', async ({ adminApi, studentApi }) => {
    await resetClass(adminApi, 'S202', 'normal');
    await resetClass(adminApi, 'S205', 'empty');
    const s202 = await classByCode(studentApi, 'C101', 'S202');
    const s205 = await classByCode(studentApi, 'C103', 'S205');

    expect((await studentApi.post('/api/enrollments', {
      data: { classId: s202.id, phone: '13800000001', age: 20 },
    })).status()).toBe(201);
    const conflict = await studentApi.post('/api/enrollments', {
      data: { classId: s205.id, phone: '13800000001', age: 20 },
    });

    expect(conflict.status()).toBe(409);
    expect((await conflict.json()).code).toBe('TIME_CONFLICT');
  });

  test('[REG-05] 并发抢最后名额不超卖', async ({ playwright, adminApi, studentApi }) => {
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

      const status = await classStatus(adminApi, 'S202');
      expect(status.booked).toBe(30);
      expect(status.records).toBe(30);
      expect(status.duplicates).toHaveLength(0);
      expect(status.overallConsistent).toBe(true);
    } finally {
      await disposeAll(student2);
    }
  });

  test('[REG-06] 权限边界：未登录 401，学生访问管理接口 403', async ({
    playwright, studentApi,
  }) => {
    const anonymous = await playwright.request.newContext({
      baseURL: process.env.BASE_URL ?? 'http://127.0.0.1:3000',
    });
    try {
      expect((await anonymous.get('/api/enrollments/my')).status()).toBe(401);
      expect((await studentApi.get('/api/admin/stats')).status()).toBe(403);
    } finally {
      await disposeAll(anonymous);
    }
  });
});
