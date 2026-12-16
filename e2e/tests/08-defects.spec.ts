import { test, expect } from './helpers/fixtures';
import {
  BASE_URL,
  adminClassByCode,
  adminCourseByCode,
  classByCode,
  registerStudent,
  resetClass,
} from './helpers/api';

test.describe('@defect @regression 缺陷回归（基线应失败，修复后应通过）', () => {
  test('[BUG-01] 编辑已停用课程/班次不应自动恢复开放', async ({ adminApi }) => {
    const course = await adminCourseByCode(adminApi, 'C101');
    const cls = await adminClassByCode(adminApi, 'S201');

    try {
      await adminApi.put(`/api/admin/courses/${course.id}`, { data: { status: 'closed' } });
      await adminApi.put(`/api/admin/courses/${course.id}`, {
        data: {
          courseCode: course.course_code,
          title: course.title,
          teacher: course.teacher,
          credits: course.credits,
          category: course.category,
          description: course.description,
        },
      });
      const coursesAfter = (await (await adminApi.get('/api/admin/courses')).json()).courses;
      const courseAfter = coursesAfter.find((item: any) => item.course_code === 'C101');
      expect.soft(courseAfter.status, '仅编辑课程内容不应把停用课程重新开放').toBe('closed');

      await adminApi.put(`/api/admin/classes/${cls.id}`, { data: { status: 'closed' } });
      await adminApi.put(`/api/admin/classes/${cls.id}`, {
        data: {
          courseId: cls.course_id,
          classCode: cls.class_code,
          name: cls.name,
          weekday: cls.weekday,
          startTime: cls.startTime,
          endTime: cls.endTime,
          location: cls.location,
          capacity: cls.capacity,
          semester: cls.semester,
        },
      });
      const classesAfter = (await (await adminApi.get('/api/admin/classes')).json()).classes;
      const classAfter = classesAfter.find((item: any) => item.class_code === 'S201');
      expect.soft(classAfter.status, '仅编辑班次内容不应把停用班次重新开放').toBe('closed');
    } finally {
      await adminApi.put(`/api/admin/courses/${course.id}`, { data: { status: 'open' } });
      await adminApi.put(`/api/admin/classes/${cls.id}`, { data: { status: 'open' } });
    }
  });

  test('[BUG-02] 登录 next 参数不得把用户带离本站', async ({ page }) => {
    let externalNavigation = false;
    await page.route(/https?:\/\/example\.com\/.*/, async (route) => {
      externalNavigation = true;
      await route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>external</h1>' });
    });

    await page.goto('/index.html?fresh=1&next=//example.com');
    await page.getByLabel('学号 / 教师工号 / 管理员账号').fill('student001');
    await page.getByLabel('密码', { exact: true }).fill('123456');
    await page.getByRole('button', { name: '登录' }).click();

    await expect.poll(() => page.url(), {
      message: '登录后应回到本站课程中心，而不是跳转到 //example.com',
      timeout: 5_000,
    }).toMatch(/^http:\/\/127\.0\.0\.1:3000\/courses\.html$/);

    expect(externalNavigation, '不应发起站外导航').toBe(false);
  });

  test('[BUG-03] CSV 导出应中和公式前缀，避免表格公式注入', async ({
    playwright, adminApi,
  }) => {
    const student = await registerStudent(playwright, { name: '=1+1' });

    try {
      await resetClass(adminApi, 'S201', 'empty');
      const cls = await classByCode(student.context, 'C101', 'S201');
      const enrolled = await student.context.post('/api/enrollments', {
        data: { classId: cls.id, phone: student.user.phone, age: 20 },
      });
      expect(enrolled.status()).toBe(201);

      const csv = await adminApi.get(
        `/api/admin/enrollments.csv?keyword=${encodeURIComponent(student.studentNo)}`,
      );
      expect(csv.status()).toBe(200);
      const text = await csv.text();
      expect(text, '姓名单元格应以单引号开头，Excel 才不会把它当作公式').toContain("'=1+1");
    } finally {
      await student.context.dispose();
    }
  });
});
