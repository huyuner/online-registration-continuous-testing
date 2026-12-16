import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { LocalizationPage } from '../pages/LocalizationPage';
import data from '../data/ct-validation.json';

const screenshotDir = path.resolve(__dirname, '../../continuous-testing/evidence/screenshots');
fs.mkdirSync(screenshotDir, { recursive: true });

test.describe('REQ-08 本地化组件', () => {
  test('TC_LOC_01 [UI][REQ-08] zh-CN / Asia/Shanghai 390px 显示与布局', async ({ browser }) => {
    const context = await browser.newContext({
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      viewport: data.viewport,
    });
    const page = await context.newPage();
    try {
      const l10n = new LocalizationPage(page);
      await l10n.open('zh-CN');
      await l10n.expectTimes();
      await l10n.expectNoHorizontalOverflow();
      await l10n.expectButtonsUsable();
      await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
      await page.screenshot({ path: path.join(screenshotDir, 'locale-zh.png'), fullPage: true });
      await page.getByTestId('lang-en').click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'en-US');
      await expect(page.getByTestId('shanghai-time')).toHaveText('2026-06-01 08:30');
      await expect(page.getByTestId('newyork-time')).toHaveText('05/31/2026 20:30');
    } finally {
      await context.close();
    }
  });

  test('TC_LOC_02 [UI][REQ-08] en-US / America/New_York 390px 显示与布局', async ({ browser }) => {
    const context = await browser.newContext({
      locale: 'en-US',
      timezoneId: 'America/New_York',
      viewport: data.viewport,
    });
    const page = await context.newPage();
    try {
      const l10n = new LocalizationPage(page);
      await l10n.open('en-US');
      await l10n.expectTimes();
      await l10n.expectNoHorizontalOverflow();
      await l10n.expectButtonsUsable();
      await expect(page.locator('html')).toHaveAttribute('lang', 'en-US');
      await page.screenshot({ path: path.join(screenshotDir, 'locale-en.png'), fullPage: true });
      await page.getByTestId('lang-zh').click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
      await expect(page.getByTestId('shanghai-time')).toHaveText('2026-06-01 08:30');
      await expect(page.getByTestId('newyork-time')).toHaveText('05/31/2026 20:30');
    } finally {
      await context.close();
    }
  });
});
