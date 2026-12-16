import { test, expect } from './helpers/fixtures';
import { courseCardCount, gotoCourse, loginViaUi, searchCourse, selectCategory } from './helpers/ui';

test.describe('课程浏览与搜索（Web 功能测试）', () => {
  test.beforeEach(async ({ page }) => {
    await loginViaUi(page);
    await expect(page).toHaveURL(/\/courses\.html$/);
  });

  test('[FT-13] 课程中心展示全部 8 门开放课程', async ({ page }) => {
    expect(await courseCardCount(page)).toBe(8);
    await expect(page.locator('#pageSummary')).toContainText('8 门课程');
  });

  test('[FT-14] 按类别筛选课程', async ({ page }) => {
    await selectCategory(page, '人工智能');
    expect(await courseCardCount(page)).toBe(1);
    await expect(page.locator('#courseGrid')).toContainText('人工智能应用基础');

    await selectCategory(page, '全部');
    expect(await courseCardCount(page)).toBe(8);
  });

  for (const keyword of ['软件测试', '王老师', 'C102']) {
    test(`[FT-15] 搜索关键字「${keyword}」返回匹配课程`, async ({ page }) => {
      await searchCourse(page, keyword);
      expect(await courseCardCount(page)).toBe(1);
    });
  }

  test('[FT-16] 无结果时显示空状态并可清空筛选', async ({ page }) => {
    await searchCourse(page, '不存在的课程');
    await expect(page.locator('#emptyState')).toBeVisible();
    expect(await page.locator('#courseGrid .course-card').count()).toBe(0);

    await page.locator('#resetFilter').click();
    await expect(page.locator('#emptyState')).toBeHidden();
    expect(await courseCardCount(page)).toBe(8);
  });

  test('[FT-17] 课程详情展示班次、时间与剩余名额', async ({ page }) => {
    await gotoCourse(page, 'C101');

    await expect(page.locator('article.class-card')).toHaveCount(2);
    const s202 = page.locator('article.class-card', { hasText: 'S202' });
    await expect(s202).toContainText('周六 09:00–11:00');
    await expect(s202).toContainText('余 1 / 30');
    await expect(s202.getByRole('button')).toHaveText('选择此班次');
  });

  test('[FT-18] 满员班次的报名按钮被禁用', async ({ page }) => {
    await gotoCourse(page, 'C104');

    const s206 = page.locator('article.class-card', { hasText: 'S206' });
    await expect(s206).toContainText('已满员');
    await expect(s206.getByRole('button')).toHaveText('已满员');
    await expect(s206.getByRole('button')).toBeDisabled();
  });

  test('[FT-19] 管理员从课程中心可返回管理后台', async ({ page }) => {
    await page.getByRole('button', { name: '退出' }).click();
    await expect(page).toHaveURL(/\/index\.html$/);
    await loginViaUi(page, 'admin', 'admin123');
    await page.goto('/courses.html');

    await expect(page.locator('#heroActions')).toContainText('返回管理后台');
    await expect(page.locator('#pageSummary')).toContainText('管理员预览');
  });
});
