import { test, expect } from './helpers/fixtures';
import { uniqueStudentNo } from './helpers/api';
import { fillRegistration, loginViaUi } from './helpers/ui';

const validRegistration = {
  studentNo: 'ui_student_01',
  name: '界面测试',
  phone: '13700000001',
  age: '20',
  password: 'Test1234',
};

test.describe('账号与认证（Web 功能测试）', () => {
  test('[FT-01] 学生使用正确账号登录后进入课程中心', async ({ page }) => {
    await loginViaUi(page, 'student001', '123456');

    await expect(page).toHaveURL(/\/courses\.html$/);
    await expect(page.locator('#greeting')).toContainText('张三');
    await expect(page.locator('#topbar')).toContainText('课程中心');
  });

  test('[FT-02] 错误密码登录被拒绝并给出明确提示', async ({ page }) => {
    await page.goto('/index.html?fresh=1');
    await page.getByLabel('学号 / 教师工号 / 管理员账号').fill('student001');
    await page.getByLabel('密码', { exact: true }).fill('wrong-password');
    await page.getByRole('button', { name: '登录' }).click();

    await expect(page.locator('#loginAlert')).toContainText('学号或密码错误');
    await expect(page).toHaveURL(/\/index\.html/);
  });

  test('[FT-03] 未登录访问课程页会跳转登录并在登录后回到原页面', async ({ page }) => {
    await page.goto('/courses.html');
    await expect(page).toHaveURL(/\/index\.html\?next=%2Fcourses\.html/);

    await page.getByLabel('学号 / 教师工号 / 管理员账号').fill('student001');
    await page.getByLabel('密码', { exact: true }).fill('123456');
    await page.getByRole('button', { name: '登录' }).click();

    // WebKit 本地首次跨页跳转偶发超过默认 8s，这里放宽到 30s
    await expect(page).toHaveURL(/\/courses\.html$/, { timeout: 30_000 });
  });

  test('[FT-04] 已存在的学号不能重复注册', async ({ page }) => {
    await page.goto('/register.html');
    await fillRegistration(page, {
      ...validRegistration,
      studentNo: 'student001',
      phone: '13700000002',
    });
    await page.getByRole('button', { name: '注册并登录' }).click();

    await expect(page.locator('#registerAlert')).toContainText('该学号已注册，请直接登录');
  });

  test('[FT-05] 新学生注册成功后自动登录并进入课程中心', async ({ page }) => {
    const studentNo = uniqueStudentNo('ui_');
    const name = `界面${studentNo.slice(-4)}`;

    await page.goto('/register.html');
    await fillRegistration(page, {
      ...validRegistration,
      studentNo,
      name,
      phone: '13700000003',
    });
    await page.getByRole('button', { name: '注册并登录' }).click();

    await expect(page).toHaveURL(/\/courses\.html$/, { timeout: 30_000 });
    await expect(page.locator('#greeting')).toContainText(name);
  });

  const invalidStudentNos = [
    { value: 'abc', message: '学号需为 4–20 位字母、数字或下划线' },
    { value: 'a'.repeat(21), message: '学号需为 4–20 位字母、数字或下划线' },
    { value: 'abc-123', message: '学号需为 4–20 位字母、数字或下划线' },
  ];

  for (const item of invalidStudentNos) {
    test(`[FT-06] 注册学号边界：${item.value.length} 位/非法字符被拒绝`, async ({ page }) => {
      await page.goto('/register.html');
      await fillRegistration(page, { ...validRegistration, studentNo: item.value });
      await page.getByRole('button', { name: '注册并登录' }).click();
      await expect(page.locator('#registerAlert')).toContainText(item.message);
    });
  }

  const invalidNames = [
    { value: '张', message: '姓名需为 2–20 个字符' },
    { value: '张'.repeat(21), message: '姓名需为 2–20 个字符' },
  ];

  for (const item of invalidNames) {
    test(`[FT-07] 注册姓名边界：${item.value.length} 个字符被拒绝`, async ({ page }) => {
      await page.goto('/register.html');
      await fillRegistration(page, { ...validRegistration, name: item.value });
      await page.getByRole('button', { name: '注册并登录' }).click();
      await expect(page.locator('#registerAlert')).toContainText(item.message);
    });
  }

  const invalidPhones = [
    { value: '1380000000', message: '手机号必须为 1 开头的 11 位数字' },
    { value: '1380000ABCD', message: '手机号必须为 1 开头的 11 位数字' },
    { value: '', message: '手机号必须为 1 开头的 11 位数字' },
  ];

  for (const item of invalidPhones) {
    test(`[FT-08] 注册手机号边界：${item.value || '空值'} 被拒绝`, async ({ page }) => {
      await page.goto('/register.html');
      await fillRegistration(page, { ...validRegistration, phone: item.value });
      await page.getByRole('button', { name: '注册并登录' }).click();
      await expect(page.locator('#registerAlert')).toContainText(item.message);
    });
  }

  test('[FT-08] 注册手机号超过 11 位时输入框只保留 11 位', async ({ page }) => {
    // 浏览器 maxlength=11 会截断粘贴/输入的超长号码，接口层 12 位校验见 API-06
    await page.goto('/register.html');
    await page.locator('#phone').fill('138000000012');
    await expect(page.locator('#phone')).toHaveValue('13800000001');
  });

  for (const age of ['15', '61', '20.5']) {
    test(`[FT-09] 注册年龄边界：${age} 被拒绝`, async ({ page }) => {
      await page.goto('/register.html');
      await fillRegistration(page, { ...validRegistration, age });
      await page.getByRole('button', { name: '注册并登录' }).click();
      await expect(page.locator('#registerAlert')).toContainText('年龄必须为 16–60 岁的整数');
    });
  }

  test('[FT-10] 注册密码少于 6 位被拒绝', async ({ page }) => {
    await page.goto('/register.html');
    await fillRegistration(page, { ...validRegistration, password: '12345' });
    await page.getByRole('button', { name: '注册并登录' }).click();
    await expect(page.locator('#registerAlert')).toContainText('密码至少 6 位');
  });

  test('[FT-11] 两次输入的密码不一致被拒绝', async ({ page }) => {
    await page.goto('/register.html');
    await fillRegistration(page, {
      ...validRegistration,
      password: 'Test1234',
      confirmPassword: 'Test5678',
    });
    await page.getByRole('button', { name: '注册并登录' }).click();
    await expect(page.locator('#registerAlert')).toContainText('两次输入的密码不一致');
  });

  test('[FT-12] 退出登录后受保护页面重新要求认证', async ({ page }) => {
    await loginViaUi(page);
    await page.getByRole('button', { name: '退出' }).click();
    await expect(page).toHaveURL(/\/index\.html/);

    await page.goto('/my.html');
    await expect(page).toHaveURL(/\/index\.html\?next=%2Fmy\.html/);
  });
});
