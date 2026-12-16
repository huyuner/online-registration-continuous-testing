import { expect, type Page } from '@playwright/test';

export async function loginViaUi(page: Page, studentNo = 'student001', password = '123456') {
  await page.goto('/index.html?fresh=1');
  await page.getByLabel('学号 / 教师工号 / 管理员账号').fill(studentNo);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登录' }).click();
  const home = studentNo === 'admin' ? 'admin.html' : studentNo.startsWith('teacher') ? 'teacher.html' : 'courses.html';
  await page.waitForURL(`**/${home}`);
  // 等页面 load 完成，避免紧接着的 goto 被 Firefox 以 NS_BINDING_ABORTED 取消。
  await page.waitForLoadState('load');
}

export async function logoutViaUi(page: Page) {
  await page.getByRole('button', { name: '退出' }).click();
  await page.waitForURL('**/index.html');
}

/** 从课程卡片进入课程详情页。 */
export async function gotoCourse(page: Page, courseCode: string) {
  try {
    await page.goto('/courses.html');
  } catch (error) {
    // Firefox 在上一次跳转尚未结束时可能用 NS_BINDING_ABORTED 取消新导航，重试一次即可。
    if (!String(error).includes('NS_BINDING_ABORTED')) throw error;
    await page.waitForLoadState('domcontentloaded').catch(() => {});
    await page.goto('/courses.html');
  }
  const card = page.locator('.course-card', { hasText: courseCode });
  await expect(card).toBeVisible();
  await card.click();
  await expect(page).toHaveURL(/\/course\.html\?id=\d+/);
  await expect(page.locator('.class-card').first()).toBeVisible();
}

export async function openEnrollmentForm(page: Page, classCode: string) {
  const card = page.locator('article.class-card', { hasText: classCode });
  await expect(card).toBeVisible();
  await card.getByRole('button').click();
  await expect(page.locator('#enrollForm')).toBeVisible();
}

export async function submitEnrollment(
  page: Page,
  phone: string,
  age: number | string,
  agree = true,
) {
  await page.locator('#enrollPhone').fill(String(phone));
  await page.locator('#enrollAge').fill(String(age));
  const checkbox = page.locator('#enrollAgree');
  if (await checkbox.count()) {
    if (agree) await checkbox.check();
    else await checkbox.uncheck();
  }
  await page.locator('#enrollButton').click();
}

export async function expectEnrollmentSuccess(page: Page) {
  await expect(page.getByRole('heading', { name: '报名成功' })).toBeVisible();
  const regNo = (await page.locator('#regNoText').innerText()).trim();
  expect(regNo).toMatch(/^REG-[A-Z0-9]+-\d{3,}$/);
  return regNo;
}

export async function expectEnrollmentError(page: Page, text: string) {
  await expect(page.locator('#enrollAlert')).toBeVisible();
  await expect(page.locator('#enrollAlert')).toContainText(text);
}

/** 完成一次 UI 报名，返回报名号。 */
export async function enrollViaUi(
  page: Page,
  courseCode: string,
  classCode: string,
  phone: string,
  age: number | string,
) {
  await gotoCourse(page, courseCode);
  await openEnrollmentForm(page, classCode);
  await submitEnrollment(page, phone, age);
  return await expectEnrollmentSuccess(page);
}

export async function courseCardCount(page: Page) {
  await expect(page.locator('#resultMeta')).not.toContainText('正在加载');
  return await page.locator('#courseGrid .course-card').count();
}

export async function searchCourse(page: Page, keyword: string) {
  await page.locator('#keyword').fill(keyword);
  await page.locator('#searchButton').click();
  await expect(page.locator('#resultMeta')).toContainText('共');
}

export async function selectCategory(page: Page, category: string) {
  await page.locator('#categoryChips .chip', { hasText: category }).click();
  await expect(page.locator('#resultMeta')).toContainText('共');
}

export async function fillRegistration(
  page: Page,
  data: {
    studentNo: string;
    name: string;
    phone: string;
    age: string;
    password: string;
    confirmPassword?: string;
  },
) {
  await page.getByLabel('学号', { exact: true }).fill(data.studentNo);
  await page.getByLabel('姓名', { exact: true }).fill(data.name);
  await page.getByLabel('手机号', { exact: true }).fill(data.phone);
  await page.getByLabel('年龄', { exact: true }).fill(data.age);
  await page.getByLabel('密码', { exact: true }).fill(data.password);
  await page.getByLabel('确认密码', { exact: true }).fill(data.confirmPassword ?? data.password);
}
