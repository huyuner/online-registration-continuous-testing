import { test, expect } from './helpers/fixtures';
import { classByCode, classStatus, resetClass } from './helpers/api';
import {
  enrollViaUi,
  expectEnrollmentError,
  gotoCourse,
  loginViaUi,
  openEnrollmentForm,
  submitEnrollment,
} from './helpers/ui';

test.describe('报名业务流程（Web 功能测试）', () => {
  test('[FT-20] 合法数据可成功报名最后一个名额并生成报名号', async ({ page, adminApi }) => {
    await resetClass(adminApi, 'S202', 'normal');
    await loginViaUi(page);

    const regNo = await enrollViaUi(page, 'C101', 'S202', '13800000001', 20);
    expect(regNo).toBe('REG-S202-030');

    const status = await classStatus(adminApi, 'S202');
    expect(status.booked).toBe(30);
    expect(status.records).toBe(30);
    expect(status.remaining).toBe(0);

    await page.goto('/my.html');
    await expect(page.locator('#enrollmentBody')).toContainText(regNo);
    await expect(page.locator('#mySummary')).toContainText('1 个班次');
  });

  test('[FT-21] 同一学生重复报名被拒绝且不新增记录', async ({ page, adminApi, studentApi }) => {
    await resetClass(adminApi, 'S201', 'empty');
    await loginViaUi(page);

    const regNo = await enrollViaUi(page, 'C101', 'S201', '13800000001', 20);
    expect(regNo).toBe('REG-S201-001');

    await gotoCourse(page, 'C101');
    const s201 = page.locator('article.class-card', { hasText: 'S201' });
    await expect(s201.getByRole('button')).toHaveText('已报名');
    await expect(s201.getByRole('button')).toBeDisabled();

    const cls = await classByCode(studentApi, 'C101', 'S201');
    const duplicate = await studentApi.post('/api/enrollments', {
      data: { classId: cls.id, phone: '13800000001', age: 20 },
    });
    expect(duplicate.status()).toBe(409);
    expect((await duplicate.json()).code).toBe('DUPLICATE');

    const status = await classStatus(adminApi, 'S201');
    expect(status.booked).toBe(1);
    expect(status.records).toBe(1);
  });

  test('[FT-22] 名额已满时页面与接口都拒绝报名', async ({ page, adminApi, studentApi }) => {
    await resetClass(adminApi, 'S202', 'full');
    await loginViaUi(page);
    await gotoCourse(page, 'C101');

    const s202 = page.locator('article.class-card', { hasText: 'S202' });
    await expect(s202.getByRole('button')).toHaveText('已满员');
    await expect(s202.getByRole('button')).toBeDisabled();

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

  test('[FT-23] 报名手机号边界：10 位、含字母和空值被拒绝', async ({ page, adminApi }) => {
    await resetClass(adminApi, 'S201', 'empty');
    await loginViaUi(page);
    await gotoCourse(page, 'C101');
    await openEnrollmentForm(page, 'S201');

    for (const phone of ['1380000000', '1380000ABCD', '']) {
      await submitEnrollment(page, phone, 20);
      await expectEnrollmentError(page, '手机号必须为 1 开头的 11 位数字');
    }

    // 浏览器 maxlength=11 会截断超长号码；接口层 12 位校验见 API-06
    await page.locator('#enrollPhone').fill('138000000012');
    await expect(page.locator('#enrollPhone')).toHaveValue('13800000001');

    const status = await classStatus(adminApi, 'S201');
    expect(status.booked).toBe(0);
    expect(status.records).toBe(0);
  });

  test('[FT-24] 报名年龄边界：16/60 通过，15/61 被拒绝', async ({ page, adminApi }) => {
    await resetClass(adminApi, 'S201', 'empty');
    await resetClass(adminApi, 'S203', 'empty');
    await resetClass(adminApi, 'S204', 'empty');
    await loginViaUi(page);

    await enrollViaUi(page, 'C101', 'S201', '13800000001', 16);
    await enrollViaUi(page, 'C102', 'S203', '13800000001', 60);

    await gotoCourse(page, 'C102');
    await openEnrollmentForm(page, 'S204');
    for (const age of [15, 61]) {
      await submitEnrollment(page, '13800000001', age);
      await expectEnrollmentError(page, '年龄必须为 16–60 岁的整数');
    }

    const status = await classStatus(adminApi, 'S204');
    expect(status.booked).toBe(0);
  });

  test('[FT-25] 同一学生报名时间重叠的班次被拒绝', async ({ page, adminApi, studentApi }) => {
    await resetClass(adminApi, 'S202', 'normal');
    await resetClass(adminApi, 'S205', 'empty');
    await loginViaUi(page);

    await enrollViaUi(page, 'C101', 'S202', '13800000001', 20);
    await gotoCourse(page, 'C103');

    const s205 = page.locator('article.class-card', { hasText: 'S205' });
    await expect(s205.getByRole('button')).toHaveText('时间冲突');
    await expect(s205.getByRole('button')).toBeDisabled();

    const cls = await classByCode(studentApi, 'C103', 'S205');
    const response = await studentApi.post('/api/enrollments', {
      data: { classId: cls.id, phone: '13800000001', age: 20 },
    });
    expect(response.status()).toBe(409);
    expect((await response.json()).code).toBe('TIME_CONFLICT');

    const status = await classStatus(adminApi, 'S205');
    expect(status.booked).toBe(0);
  });

  test('[FT-26] 取消报名释放名额并可重新报名', async ({ page, adminApi }) => {
    await resetClass(adminApi, 'S204', 'empty');
    await loginViaUi(page);

    const regNo = await enrollViaUi(page, 'C102', 'S204', '13800000001', 20);
    await page.goto('/my.html');
    await expect(page.locator('#enrollmentBody')).toContainText(regNo);

    page.once('dialog', (dialog) => dialog.accept());
    await page.locator('#enrollmentBody tr', { hasText: regNo })
      .getByRole('button', { name: '取消报名' })
      .click();

    await expect(page.locator('#enrollmentBody')).not.toContainText(regNo);
    let status = await classStatus(adminApi, 'S204');
    expect(status.booked).toBe(0);
    expect(status.records).toBe(0);

    const newRegNo = await enrollViaUi(page, 'C102', 'S204', '13800000001', 20);
    expect(newRegNo).toBe('REG-S204-001');
    status = await classStatus(adminApi, 'S204');
    expect(status.booked).toBe(1);
  });

  test('[FT-27] 报名成功后通知消息可查看', async ({ page, adminApi }) => {
    await resetClass(adminApi, 'S203', 'empty');
    await loginViaUi(page);

    const regNo = await enrollViaUi(page, 'C102', 'S203', '13800000001', 20);
    await page.goto('/my.html');
    await page.locator('[data-tab="notifications"]').click();

    await expect(page.locator('#notificationList')).toContainText('报名成功通知');
    await expect(page.locator('#notificationList')).toContainText(regNo);
    await expect(page.locator('#notificationList')).toContainText('已发送');
  });

  test('[FT-28] 管理员账号不能代替学生报名', async ({ page, adminApi }) => {
    await loginViaUi(page, 'admin', 'admin123');
    await gotoCourse(page, 'C101');

    await expect(page.getByText('管理员预览模式')).toBeVisible();
    const response = await adminApi.post('/api/enrollments', {
      data: { classId: 1, phone: '13800000001', age: 20 },
    });
    expect(response.status()).toBe(403);
    expect((await response.json()).code).toBe('FORBIDDEN');
  });
});
