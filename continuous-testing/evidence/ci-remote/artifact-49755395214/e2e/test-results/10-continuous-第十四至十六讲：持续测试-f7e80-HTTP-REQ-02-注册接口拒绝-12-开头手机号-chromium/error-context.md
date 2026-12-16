# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: 10-continuous.spec.ts >> 第十四至十六讲：持续测试新增用例 >> TC_STU_05 [HTTP][REQ-02] 注册接口拒绝 12 开头手机号
- Location: tests/10-continuous.spec.ts:91:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 400
Received: 201
```

# Test source

```ts
  1   | import { test, expect } from './helpers/fixtures';
  2   | import { classByCode, classStatus, resetClass, uniqueStudentNo } from './helpers/api';
  3   | import { loginViaUi } from './helpers/ui';
  4   | import { EnrollmentPage } from '../pages/EnrollmentPage';
  5   | import { RegistrationPage } from '../pages/RegistrationPage';
  6   | import data from '../data/ct-validation.json';
  7   | 
  8   | function validPhone(seed: string) {
  9   |   const digits = String(Math.abs([...seed].reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7)) % 100000000)
  10  |     .padStart(8, '0');
  11  |   return `139${digits}`;
  12  | }
  13  | 
  14  | test.describe('第十四至十六讲：持续测试新增用例', () => {
  15  |   test('TC_STU_01 [UI][REQ-09] 报名成功页手机号脱敏且源码不含完整手机号', async ({ page, adminApi }) => {
  16  |     await resetClass(adminApi, 'S201', 'empty');
  17  |     await loginViaUi(page);
  18  |     const enrollment = new EnrollmentPage(page);
  19  |     await enrollment.open('C101', 'S201');
  20  |     await enrollment.submit({ phone: data.applicant.phone, age: data.applicant.age });
  21  |     const regNo = await enrollment.expectSuccess();
  22  | 
  23  |     await expect(page.locator('.sms-head')).toContainText(data.applicant.maskedPhone);
  24  |     const html = await page.content();
  25  |     expect(html).not.toContain(data.applicant.phone);
  26  | 
  27  |     // 数据库/管理员接口仍是原值，说明脱敏只发生在学生成功页及学生接口。
  28  |     const adminResponse = await adminApi.get(`/api/admin/enrollments?keyword=${encodeURIComponent(regNo)}`);
  29  |     expect(adminResponse.status()).toBe(200);
  30  |     const adminBody = await adminResponse.json();
  31  |     expect(adminBody.enrollments[0].phone).toBe(data.applicant.phone);
  32  |   });
  33  | 
  34  |   test('TC_STU_02 [HTTP][REQ-09] 成功响应与学生“我的报名”脱敏，管理员保持原值', async ({
  35  |     studentApi, adminApi,
  36  |   }) => {
  37  |     await resetClass(adminApi, 'S201', 'empty');
  38  |     const cls = await classByCode(studentApi, 'C101', 'S201');
  39  |     const response = await studentApi.post('/api/enrollments', {
  40  |       data: { classId: cls.id, phone: data.applicant.phone, age: data.applicant.age, agreed: true },
  41  |     });
  42  |     expect(response.status()).toBe(201);
  43  |     const text = await response.text();
  44  |     expect(text).not.toContain(data.applicant.phone);
  45  |     const body = JSON.parse(text);
  46  |     expect(body.phone).toBeUndefined();
  47  |     expect(body.phoneMasked).toBe(data.applicant.maskedPhone);
  48  | 
  49  |     const adminResponse = await adminApi.get(`/api/admin/enrollments?keyword=${encodeURIComponent(body.regNo)}`);
  50  |     const adminBody = await adminResponse.json();
  51  |     expect(adminBody.enrollments[0].phone).toBe(data.applicant.phone);
  52  | 
  53  |     const myResponse = await studentApi.get('/api/enrollments/my');
  54  |     expect(myResponse.status()).toBe(200);
  55  |     const myText = await myResponse.text();
  56  |     expect(myText).not.toContain(data.applicant.phone);
  57  |     const myBody = JSON.parse(myText);
  58  |     const row = myBody.enrollments.find((item: any) => item.reg_no === body.regNo);
  59  |     expect(row.phone).toBe(data.applicant.maskedPhone);
  60  |   });
  61  | 
  62  |   test('TC_STU_03 [UI][REQ-02] 注册页拒绝 12 开头手机号', async ({ page }) => {
  63  |     const registration = new RegistrationPage(page);
  64  |     await registration.open();
  65  |     await registration.submit({
  66  |       studentNo: uniqueStudentNo('ct_'),
  67  |       name: '测试学生',
  68  |       phone: data.invalidPhone,
  69  |       age: '20',
  70  |     });
  71  |     await registration.expectError('手机号必须为 1 开头的 11 位数字');
  72  |     await expect(page).toHaveURL(/register\.html/);
  73  |   });
  74  | 
  75  |   test('TC_STU_04 [HTTP][REQ-01] 注册接口拒绝 1 字姓名', async ({ request }) => {
  76  |     const studentNo = uniqueStudentNo('ct_');
  77  |     const response = await request.post('/api/auth/register', {
  78  |       data: {
  79  |         studentNo,
  80  |         name: data.invalidName,
  81  |         phone: validPhone(studentNo),
  82  |         age: 20,
  83  |         password: '123456',
  84  |       },
  85  |     });
  86  |     expect(response.status()).toBe(400);
  87  |     const body = await response.json();
  88  |     expect(body.code).toBe('VALIDATION_ERROR');
  89  |   });
  90  | 
  91  |   test('TC_STU_05 [HTTP][REQ-02] 注册接口拒绝 12 开头手机号', async ({ request }) => {
  92  |     const response = await request.post('/api/auth/register', {
  93  |       data: {
  94  |         studentNo: uniqueStudentNo('ct_'),
  95  |         name: '测试学生',
  96  |         phone: data.invalidPhone,
  97  |         age: 20,
  98  |         password: '123456',
  99  |       },
  100 |     });
> 101 |     expect(response.status()).toBe(400);
      |                               ^ Error: expect(received).toBe(expected) // Object.is equality
  102 |     const body = await response.json();
  103 |     expect(body.code).toBe('VALIDATION_ERROR');
  104 |   });
  105 | 
  106 |   test('TC_STU_06 [UI][REQ-01] 注册页拒绝 1 字姓名', async ({ page }) => {
  107 |     const registration = new RegistrationPage(page);
  108 |     await registration.open();
  109 |     await registration.submit({
  110 |       studentNo: uniqueStudentNo('ct_'),
  111 |       name: data.invalidName,
  112 |       phone: validPhone('ui-name'),
  113 |       age: '20',
  114 |     });
  115 |     await registration.expectError('姓名需为 2–20 个字符');
  116 |     await expect(page).toHaveURL(/register\.html/);
  117 |   });
  118 |   test('TC_STU_07 [UI][REQ-06] 未同意报名须知时不能提交报名', async ({ page, adminApi }) => {
  119 |     await resetClass(adminApi, 'S201', 'empty');
  120 |     await loginViaUi(page);
  121 |     const enrollment = new EnrollmentPage(page);
  122 |     await enrollment.open('C101', 'S201');
  123 |     await enrollment.submit({ phone: data.applicant.phone, age: data.applicant.age, agree: false });
  124 |     await enrollment.expectError('请先同意报名须知');
  125 |     const status = await classStatus(adminApi, 'S201');
  126 |     expect(status.records).toBe(0);
  127 |     expect(status.booked).toBe(0);
  128 |   });
  129 | });
  130 | 
```