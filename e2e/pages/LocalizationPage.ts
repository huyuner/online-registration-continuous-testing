import { expect, type Page } from '@playwright/test';

/** 本地化组件页面对象（REQ-08）。 */
export class LocalizationPage {
  constructor(readonly page: Page) {}

  async open(lang: 'zh-CN' | 'en-US' = 'zh-CN') {
    await this.page.goto(`/localization.html?lang=${lang}`);
    await expect(this.page.getByTestId('utc')).toHaveText('2026-06-01T00:30:00Z');
  }

  async expectTimes() {
    await expect(this.page.getByTestId('shanghai-time')).toHaveText('2026-06-01 08:30');
    await expect(this.page.getByTestId('newyork-time')).toHaveText('05/31/2026 20:30');
  }

  async expectNoHorizontalOverflow() {
    const overflow = await this.page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  }

  async expectButtonsUsable() {
    for (const id of ['lang-zh', 'lang-en']) {
      const button = this.page.getByTestId(id);
      await expect(button).toBeVisible();
      await expect(button).toBeEnabled();
      const box = await button.boundingBox();
      expect(box, `${id} 应有可点击尺寸`).not.toBeNull();
      expect(box!.width).toBeGreaterThan(80);
      expect(box!.height).toBeGreaterThan(36);
    }
  }
}
