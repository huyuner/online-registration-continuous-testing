import { expect, type Page } from '@playwright/test';
import { gotoCourse, openEnrollmentForm } from '../tests/helpers/ui';

/** 报名页面对象：把定位与动作收在页面层，业务断言留在用例中。 */
export class EnrollmentPage {
  constructor(readonly page: Page) {}

  async open(courseCode: string, classCode: string) {
    await gotoCourse(this.page, courseCode);
    await openEnrollmentForm(this.page, classCode);
  }

  async submit(data: { phone: string; age: number; agree?: boolean }) {
    await this.page.locator('#enrollPhone').fill(data.phone);
    await this.page.locator('#enrollAge').fill(String(data.age));
    const checkbox = this.page.locator('#enrollAgree');
    if (data.agree === false) await checkbox.uncheck();
    else await checkbox.check();
    await this.page.locator('#enrollButton').click();
  }

  async expectSuccess() {
    await expect(this.page.getByRole('heading', { name: '报名成功' })).toBeVisible();
    const regNo = (await this.page.locator('#regNoText').innerText()).trim();
    expect(regNo).toMatch(/^REG-[A-Z0-9]+-\d{3,}$/);
    return regNo;
  }

  async expectError(text: string) {
    await expect(this.page.locator('#enrollAlert')).toBeVisible();
    await expect(this.page.locator('#enrollAlert')).toContainText(text);
  }
}
