import { test, expect } from './helpers/fixtures';
import {
  BASE_URL,
  classByCode,
  classStatus,
  disposeAll,
  loginApi,
  resetClass,
} from './helpers/api';
import { gotoCourse, loginViaUi, openEnrollmentForm } from './helpers/ui';

test.describe('并发与竞态（接口 + 双窗口）', () => {
  test('[FT-36] 两个学生并发抢最后一个名额：恰好一人成功', async ({
    playwright, adminApi, studentApi,
  }) => {
    const student2 = await loginApi(playwright, 'student002', '123456');
    try {
      for (let round = 1; round <= 3; round += 1) {
        await resetClass(adminApi, 'S202', 'normal');
        const cls = await classByCode(studentApi, 'C101', 'S202');

        const [a, b] = await Promise.all([
          studentApi.post('/api/enrollments', {
            data: { classId: cls.id, phone: '13800000001', age: 20 },
          }),
          student2.post('/api/enrollments', {
            data: { classId: cls.id, phone: '13800000002', age: 22 },
          }),
        ]);

        expect([a.status(), b.status()].sort(), `第 ${round} 轮状态码`).toEqual([201, 409]);
        const failed = a.status() === 409 ? a : b;
        expect((await failed.json()).code, `第 ${round} 轮失败原因`).toBe('CLASS_FULL');

        const status = await classStatus(adminApi, 'S202');
        expect(status.booked, `第 ${round} 轮最终人数`).toBe(30);
        expect(status.records, `第 ${round} 轮记录数`).toBe(30);
        expect(status.duplicates, `第 ${round} 轮重复记录`).toHaveLength(0);
        expect(status.overallConsistent, `第 ${round} 轮一致性`).toBe(true);
      }
    } finally {
      await disposeAll(student2);
    }
  });

  test('[FT-37] 双浏览器窗口同时提交最后一个名额：页面只出现一个成功', async ({
    browser, adminApi,
  }) => {
    await resetClass(adminApi, 'S202', 'normal');

    const contextA = await browser.newContext({ baseURL: BASE_URL });
    const contextB = await browser.newContext({ baseURL: BASE_URL });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    try {
      await loginViaUi(pageA, 'student001', '123456');
      await loginViaUi(pageB, 'student002', '123456');

      for (const [page, phone] of [[pageA, '13800000001'], [pageB, '13800000002']] as const) {
        await gotoCourse(page, 'C101');
        await openEnrollmentForm(page, 'S202');
        await page.locator('#enrollPhone').fill(phone);
        await page.locator('#enrollAge').fill('20');
        await page.locator('#enrollAgree').check();
      }

      await Promise.all([
        pageA.locator('#enrollButton').click(),
        pageB.locator('#enrollButton').click(),
      ]);

      await expect.poll(
        async () => Number(await pageA.getByRole('heading', { name: '报名成功' }).isVisible())
          + Number(await pageB.getByRole('heading', { name: '报名成功' }).isVisible()),
        { message: '两个窗口应恰好有一个显示报名成功', timeout: 15_000 },
      ).toBe(1);

      const successA = await pageA.getByRole('heading', { name: '报名成功' }).isVisible();
      const failedPage = successA ? pageB : pageA;
      await expect(failedPage.locator('#enrollAlert')).toContainText('名额已满');

      const status = await classStatus(adminApi, 'S202');
      expect(status.booked).toBe(30);
      expect(status.records).toBe(30);
      expect(status.remaining).toBe(0);
      expect(status.duplicates).toHaveLength(0);
      expect(status.overallConsistent).toBe(true);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});
