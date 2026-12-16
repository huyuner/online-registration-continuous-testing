import { test, expect } from './helpers/fixtures';
import { classByCode, classStatus, resetClass, uniqueStudentNo } from './helpers/api';
import { loginViaUi } from './helpers/ui';
import { EnrollmentPage } from '../pages/EnrollmentPage';
import { RegistrationPage } from '../pages/RegistrationPage';
import data from '../data/ct-validation.json';

function validPhone(seed: string) {
  const digits = String(Math.abs([...seed].reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7)) % 100000000)
    .padStart(8, '0');
  return `139${digits}`;
}

test.describe('第十四至十六讲：持续测试新增用例', () => {
  test('TC_STU_01 [UI][REQ-09] 报名成功页手机号脱敏且源码不含完整手机号', async ({ page, adminApi }) => {
    await resetClass(adminApi, 'S201', 'empty');
    await loginViaUi(page);
    const enrollment = new EnrollmentPage(page);
    await enrollment.open('C101', 'S201');
    await enrollment.submit({ phone: data.applicant.phone, age: data.applicant.age });
    const regNo = await enrollment.expectSuccess();

    await expect(page.locator('.sms-head')).toContainText(data.applicant.maskedPhone);
    const html = await page.content();
    expect(html).not.toContain(data.applicant.phone);

    // 数据库/管理员接口仍是原值，说明脱敏只发生在学生成功页及学生接口。
    const adminResponse = await adminApi.get(`/api/admin/enrollments?keyword=${encodeURIComponent(regNo)}`);
    expect(adminResponse.status()).toBe(200);
    const adminBody = await adminResponse.json();
    expect(adminBody.enrollments[0].phone).toBe(data.applicant.phone);
  });

  test('TC_STU_02 [HTTP][REQ-09] 成功响应与学生“我的报名”脱敏，管理员保持原值', async ({
    studentApi, adminApi,
  }) => {
    await resetClass(adminApi, 'S201', 'empty');
    const cls = await classByCode(studentApi, 'C101', 'S201');
    const response = await studentApi.post('/api/enrollments', {
      data: { classId: cls.id, phone: data.applicant.phone, age: data.applicant.age, agreed: true },
    });
    expect(response.status()).toBe(201);
    const text = await response.text();
    expect(text).not.toContain(data.applicant.phone);
    const body = JSON.parse(text);
    expect(body.phone).toBeUndefined();
    expect(body.phoneMasked).toBe(data.applicant.maskedPhone);

    const adminResponse = await adminApi.get(`/api/admin/enrollments?keyword=${encodeURIComponent(body.regNo)}`);
    const adminBody = await adminResponse.json();
    expect(adminBody.enrollments[0].phone).toBe(data.applicant.phone);

    const myResponse = await studentApi.get('/api/enrollments/my');
    expect(myResponse.status()).toBe(200);
    const myText = await myResponse.text();
    expect(myText).not.toContain(data.applicant.phone);
    const myBody = JSON.parse(myText);
    const row = myBody.enrollments.find((item: any) => item.reg_no === body.regNo);
    expect(row.phone).toBe(data.applicant.maskedPhone);
  });

  test('TC_STU_03 [UI][REQ-02] 注册页拒绝 12 开头手机号', async ({ page }) => {
    const registration = new RegistrationPage(page);
    await registration.open();
    await registration.submit({
      studentNo: uniqueStudentNo('ct_'),
      name: '测试学生',
      phone: data.invalidPhone,
      age: '20',
    });
    await registration.expectError('手机号必须为 1 开头的 11 位数字');
    await expect(page).toHaveURL(/register\.html/);
  });

  test('TC_STU_04 [HTTP][REQ-01] 注册接口拒绝 1 字姓名', async ({ request }) => {
    const studentNo = uniqueStudentNo('ct_');
    const response = await request.post('/api/auth/register', {
      data: {
        studentNo,
        name: data.invalidName,
        phone: validPhone(studentNo),
        age: 20,
        password: '123456',
      },
    });
    expect(response.status()).toBe(400);
    const body = await response.json();
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  test('TC_STU_05 [HTTP][REQ-02] 注册接口拒绝 12 开头手机号', async ({ request }) => {
    const response = await request.post('/api/auth/register', {
      data: {
        studentNo: uniqueStudentNo('ct_'),
        name: '测试学生',
        phone: data.invalidPhone,
        age: 20,
        password: '123456',
      },
    });
    expect(response.status()).toBe(400);
    const body = await response.json();
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  test('TC_STU_06 [UI][REQ-01] 注册页拒绝 1 字姓名', async ({ page }) => {
    const registration = new RegistrationPage(page);
    await registration.open();
    await registration.submit({
      studentNo: uniqueStudentNo('ct_'),
      name: data.invalidName,
      phone: validPhone('ui-name'),
      age: '20',
    });
    await registration.expectError('姓名需为 2–20 个字符');
    await expect(page).toHaveURL(/register\.html/);
  });
  test('TC_STU_07 [UI][REQ-06] 未同意报名须知时不能提交报名', async ({ page, adminApi }) => {
    await resetClass(adminApi, 'S201', 'empty');
    await loginViaUi(page);
    const enrollment = new EnrollmentPage(page);
    await enrollment.open('C101', 'S201');
    await enrollment.submit({ phone: data.applicant.phone, age: data.applicant.age, agree: false });
    await enrollment.expectError('请先同意报名须知');
    const status = await classStatus(adminApi, 'S201');
    expect(status.records).toBe(0);
    expect(status.booked).toBe(0);
  });
});
