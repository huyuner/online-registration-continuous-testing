import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');
const require = createRequire(path.join(root, 'e2e', 'package.json'));
const { chromium } = require('playwright');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const mode = process.argv[2] === 'seeded' ? 'seeded' : 'baseline';
const out = path.join(root, 'continuous-testing', 'evidence', 'screenshots');
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ headless: true });

async function registerThroughUi(page, { studentNo, name, phone, age = '20' }) {
  await page.goto('/register.html?fresh=1');
  await page.locator('#studentNo').fill(studentNo);
  await page.locator('#name').fill(name);
  await page.locator('#phone').fill(phone);
  await page.locator('#age').fill(age);
  await page.locator('#password').fill('Test@123456');
  await page.locator('#confirmPassword').fill('Test@123456');
  await page.locator('#registerButton').click();
  await page.waitForURL('**/courses.html', { timeout: 8000 });
  await page.locator('.course-card').first().waitFor();
}

try {
  if (mode === 'seeded') {
    const stamp = Date.now().toString().slice(-7);
    // 缺陷 BUG-CT-001：植入缺陷变体下，1 字姓名“A”被注册页接受并登录成功
    const ctx1 = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
    const page1 = await ctx1.newPage();
    await registerThroughUi(page1, { studentNo: `ct_a_${stamp}`, name: 'A', phone: '13800000002' });
    await page1.screenshot({ path: path.join(out, 'seeded-1char-name.png'), fullPage: false });
    await ctx1.close();

    // 缺陷 BUG-CT-002：植入缺陷变体下，12 开头非法手机号被注册页接受并登录成功
    const ctx2 = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
    const page2 = await ctx2.newPage();
    await registerThroughUi(page2, { studentNo: `ct_p_${stamp}`, name: '测试学生', phone: '12000000000' });
    await page2.screenshot({ path: path.join(out, 'seeded-12phone.png'), fullPage: false });
    await ctx2.close();
    console.log('seeded failure screenshots captured');
  } else {
    // 管理员复位 S201 为空
    const adminCtx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
    const api = adminCtx.request;
    await api.post('/api/auth/login', { data: { studentNo: 'admin', password: 'admin123' } });
    await api.post('/api/admin/reset', { data: { classCode: 'S201', mode: 'empty' } });
    await adminCtx.close();

    // 学生报名成功页（脱敏）
    const studentCtx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
    const page = await studentCtx.newPage();
    await page.goto('/index.html?fresh=1');
    await page.getByLabel('学号 / 教师工号 / 管理员账号').fill('student001');
    await page.getByLabel('密码', { exact: true }).fill('123456');
    await page.getByRole('button', { name: '登录' }).click();
    await page.waitForURL('**/courses.html');
    await page.locator('.course-card', { hasText: 'C101' }).click();
    await page.waitForURL(/\/course\.html\?id=\d+/);
    await page.locator('article.class-card', { hasText: 'S201' }).getByRole('button').click();
    await page.locator('#enrollPhone').fill('13800000001');
    await page.locator('#enrollAge').fill('20');
    await page.locator('#enrollAgree').check();
    await page.locator('#enrollButton').click();
    await page.getByRole('heading', { name: '报名成功' }).waitFor();
    await page.screenshot({ path: path.join(out, 'success-masked.png'), fullPage: false });
    const html = await page.content();
    console.log('success page contains full phone:', html.includes('13800000001'));
    console.log('success page contains masked:', html.includes('138****0001'));
    const regNo = (await page.locator('#regNoText').innerText()).trim();
    await studentCtx.close();

    // 管理员报名记录页（仍显示完整手机号）
    const adminPageCtx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
    const adminPage = await adminPageCtx.newPage();
    await adminPage.goto('/index.html?fresh=1');
    await adminPage.getByLabel('学号 / 教师工号 / 管理员账号').fill('admin');
    await adminPage.getByLabel('密码', { exact: true }).fill('admin123');
    await adminPage.getByRole('button', { name: '登录' }).click();
    await adminPage.waitForURL('**/admin.html');
    await adminPage.locator('[data-panel="enrollments"]').click();
    await adminPage.locator('#enrollmentBody tr').first().waitFor();
    await adminPage.screenshot({ path: path.join(out, 'admin-full-phone.png'), fullPage: false });
    const adminText = await adminPage.locator('#enrollmentBody').innerText();
    console.log('admin table contains regNo:', adminText.includes(regNo));
    console.log('admin table contains full phone:', adminText.includes('13800000001'));
    await adminPageCtx.close();
  }
} finally {
  await browser.close();
}
