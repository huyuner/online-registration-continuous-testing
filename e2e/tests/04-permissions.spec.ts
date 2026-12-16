import { test, expect } from './helpers/fixtures';
import { classByCode, classStatus, disposeAll, loginApi, resetClass } from './helpers/api';
import { loginViaUi } from './helpers/ui';

test.describe('页面与接口权限（Web 功能测试）', () => {
  test('[FT-29] 未登录访问“我的报名”被重定向到登录页', async ({ page }) => {
    await page.goto('/my.html');
    await expect(page).toHaveURL(/\/index\.html\?next=%2Fmy\.html/);
    await expect(page.getByRole('heading', { name: '登录' })).toBeVisible();
  });

  test('[FT-30] 学生访问管理后台页面被重定向到课程中心', async ({ page }) => {
    await loginViaUi(page, 'student001', '123456');
    await page.goto('/admin.html');
    await expect(page).toHaveURL(/\/courses\.html$/);
  });

  test('[FT-31] 学生调用管理员接口返回 403', async ({ studentApi }) => {
    const response = await studentApi.get('/api/admin/stats');
    expect(response.status()).toBe(403);
    expect((await response.json()).code).toBe('FORBIDDEN');
  });

  test('[FT-32] 未登录调用受保护接口返回 401', async ({ playwright }) => {
    const anonymous = await playwright.request.newContext({
      baseURL: process.env.BASE_URL ?? 'http://127.0.0.1:3000',
    });
    try {
      const response = await anonymous.get('/api/courses');
      expect(response.status()).toBe(401);
      expect((await response.json()).code).toBe('UNAUTHORIZED');
    } finally {
      await disposeAll(anonymous);
    }
  });

  test('[FT-33] 学生不能取消他人的报名，管理员可以', async ({ playwright, adminApi, studentApi }) => {
    await resetClass(adminApi, 'S201', 'empty');
    const cls = await classByCode(studentApi, 'C101', 'S201');
    const enrolled = await studentApi.post('/api/enrollments', {
      data: { classId: cls.id, phone: '13800000001', age: 20 },
    });
    expect(enrolled.status()).toBe(201);
    const enrollmentId = (await enrolled.json()).enrollmentId as number;

    const student2 = await loginApi(playwright, 'student002', '123456');
    try {
      const forbidden = await student2.delete(`/api/enrollments/${enrollmentId}`);
      expect(forbidden.status()).toBe(403);
      expect((await forbidden.json()).code).toBe('FORBIDDEN');

      let status = await classStatus(adminApi, 'S201');
      expect(status.booked).toBe(1);
      expect(status.records).toBe(1);

      const byAdmin = await adminApi.delete(`/api/enrollments/${enrollmentId}`);
      expect(byAdmin.status()).toBe(200);

      status = await classStatus(adminApi, 'S201');
      expect(status.booked).toBe(0);
      expect(status.records).toBe(0);
    } finally {
      await disposeAll(student2);
    }
  });

  test('[FT-34] 管理员后台包含 8 个管理入口，学生端不显示管理导航', async ({ page }) => {
    await loginViaUi(page, 'admin', 'admin123');
    await expect(page.locator('.admin-nav-item')).toHaveCount(8);

    await page.getByRole('button', { name: '退出' }).click();
    await expect(page).toHaveURL(/\/index\.html$/);
    await loginViaUi(page, 'student001', '123456');
    await expect(page.locator('.admin-nav-item')).toHaveCount(0);
  });

  test('[FT-35] 退出登录后原会话立即失效', async ({ studentApi }) => {
    const logout = await studentApi.post('/api/auth/logout');
    expect(logout.status()).toBe(200);

    const after = await studentApi.get('/api/auth/me');
    expect(after.status()).toBe(401);
  });
});
