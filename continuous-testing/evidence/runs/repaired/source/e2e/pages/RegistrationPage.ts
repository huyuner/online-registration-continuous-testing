import { expect, type Page } from '@playwright/test';

export type RegistrationInput = {
  studentNo: string;
  name: string;
  phone: string;
  age?: string;
  password?: string;
  confirmPassword?: string;
};

/** 注册页面对象；用于 REQ-01 / REQ-02 边界与缺陷对照。 */
export class RegistrationPage {
  constructor(readonly page: Page) {}

  async open() {
    await this.page.goto('/register.html?fresh=1');
    await this.page.waitForFunction(() => (window as any).__ctVariantLoaded === true);
  }

  async submit(data: RegistrationInput) {
    await this.page.getByLabel('学号', { exact: true }).fill(data.studentNo);
    await this.page.getByLabel('姓名', { exact: true }).fill(data.name);
    await this.page.getByLabel('手机号', { exact: true }).fill(data.phone);
    await this.page.getByLabel('年龄', { exact: true }).fill(data.age ?? '20');
    await this.page.getByLabel('密码', { exact: true }).fill(data.password ?? '123456');
    await this.page.getByLabel('确认密码', { exact: true }).fill(data.confirmPassword ?? data.password ?? '123456');
    await this.page.getByRole('button', { name: '注册并登录' }).click();
  }

  async expectError(text: string) {
    await expect(this.page.locator('#registerAlert')).toBeVisible();
    await expect(this.page.locator('#registerAlert')).toContainText(text);
  }
}
