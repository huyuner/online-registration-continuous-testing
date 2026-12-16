import { test, expect } from './helpers/fixtures';
import { disposeAll, loginApi } from './helpers/api';
import { loginViaUi } from './helpers/ui';

async function overview(context: import('@playwright/test').APIRequestContext) {
  const response = await context.get('/api/teacher/overview');
  expect(response.status()).toBe(200);
  return await response.json() as {
    teacher: { id: number; name: string; loginNo: string };
    stats: { courses: number; classes: number; students: number; booked: number; capacity: number };
    courses: Array<{
      id: number;
      courseCode: string;
      title: string;
      classes: Array<{ id: number; classCode: string; booked: number }>;
    }>;
  };
}

test.describe('教师端功能与权限', () => {
  test('[FT-38] 教师登录后进入教师工作台，只显示本人课程', async ({ page }) => {
    await loginViaUi(page, 'teacher001', '123456');
    await expect(page).toHaveURL(/\/teacher\.html$/);
    await expect(page.getByRole('heading', { name: /王老师的课程与班级/ })).toBeVisible();
    await expect(page.locator('#courseList')).toContainText('C101');
    await expect(page.locator('#courseList')).toContainText('软件测试基础班');
    await expect(page.locator('#courseList')).not.toContainText('C102');
  });

  test('[FT-39] 教师查看本人班次名单并显示报名号', async ({ page }) => {
    await loginViaUi(page, 'teacher001', '123456');
    const row = page.locator('tr', { hasText: 'S202' });
    await row.getByRole('button', { name: '查看名单' }).click();
    await expect(page.locator('#rosterCard')).toBeVisible();
    await expect(page.locator('#rosterTitle')).toContainText('S202');
    await expect(page.locator('#rosterBody tr').first()).toBeVisible();
    expect(await page.locator('#rosterBody tr').count()).toBeGreaterThan(0);
    await expect(page.locator('#rosterBody')).toContainText('REG-S202-001');
    await expect(page.locator('#exportLink')).toHaveAttribute('href', /\/api\/teacher\/classes\/\d+\/students\.csv$/);
  });

  test('[FT-40] 教师不能进入管理后台与学生个人中心，学生不能进入教师工作台', async ({ page }) => {
    await loginViaUi(page, 'teacher001', '123456');
    await expect(page.locator('.admin-nav-item')).toHaveCount(0);
    await page.goto('/admin.html');
    await expect(page).toHaveURL(/\/teacher\.html$/);
    await page.goto('/my.html');
    await expect(page).toHaveURL(/\/teacher\.html$/);

    await page.getByRole('button', { name: '退出' }).click();
    await loginViaUi(page, 'student001', '123456');
    await page.goto('/teacher.html');
    await expect(page).toHaveURL(/\/courses\.html$/);
  });

  test('[API-24] 教师概览返回本人课程、班次与容量统计', async ({ teacherApi }) => {
    const body = await overview(teacherApi);
    expect(body.teacher.loginNo).toBe('teacher001');
    expect(body.stats.courses).toBe(1);
    expect(body.stats.classes).toBe(2);
    expect(body.stats.capacity).toBe(55);
    expect(body.courses).toHaveLength(1);
    expect(body.courses[0].courseCode).toBe('C101');
    expect(body.courses[0].classes.map((item) => item.classCode)).toEqual(['S201', 'S202']);
  });

  test('[API-25] 教师名单与 CSV 仅限本人班次，跨教师访问返回 403', async ({ playwright, teacherApi }) => {
    const mine = await overview(teacherApi);
    const s202 = mine.courses[0].classes.find((item) => item.classCode === 'S202')!;
    const classId = s202.id;

    const roster = await teacherApi.get(`/api/teacher/classes/${classId}/students`);
    expect(roster.status()).toBe(200);
    const rosterBody = await roster.json();
    expect(rosterBody.total).toBe(s202.booked);
    expect(rosterBody.students[0]).toMatchObject({
      student_no: expect.any(String),
      student_name: expect.any(String),
      reg_no: expect.stringMatching(/^REG-S202-/),
    });

    const csv = await teacherApi.get(`/api/teacher/classes/${classId}/students.csv`);
    expect(csv.status()).toBe(200);
    expect(csv.headers()['content-type']).toContain('text/csv');
    expect(await csv.text()).toContain('"报名号","学号","姓名","手机号","年龄","状态","报名时间"');

    const other = await loginApi(playwright, 'teacher002', '123456');
    try {
      const forbidden = await other.get(`/api/teacher/classes/${classId}/students`);
      expect(forbidden.status()).toBe(403);
      expect((await forbidden.json()).code).toBe('FORBIDDEN');
      const forbiddenCsv = await other.get(`/api/teacher/classes/${classId}/students.csv`);
      expect(forbiddenCsv.status()).toBe(403);
    } finally {
      await disposeAll(other);
    }
  });

  test('[API-26] 学生不能调用教师接口，教师不能调用管理员接口或报名', async ({ studentApi, teacherApi }) => {
    const studentOverview = await studentApi.get('/api/teacher/overview');
    expect(studentOverview.status()).toBe(403);
    expect((await studentOverview.json()).code).toBe('FORBIDDEN');

    const adminStats = await teacherApi.get('/api/admin/stats');
    expect(adminStats.status()).toBe(403);

    const myEnrollments = await teacherApi.get('/api/enrollments/my');
    expect(myEnrollments.status()).toBe(403);
    expect((await myEnrollments.json()).code).toBe('FORBIDDEN');

    const mine = await overview(teacherApi);
    const classId = mine.courses[0].classes[0].id;
    const enroll = await teacherApi.post('/api/enrollments', {
      data: { classId, phone: '13800000001', age: 20 },
    });
    expect(enroll.status()).toBe(403);
  });
});
