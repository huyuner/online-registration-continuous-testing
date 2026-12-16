import { test as base, expect, type APIRequestContext } from '@playwright/test';
import { loginApi } from './api';

type LabFixtures = {
  /** 管理员接口会话，用于重置班次、修改课程/班次状态、读取数据库一致性。 */
  adminApi: APIRequestContext;
  /** student001 的接口会话，用于接口断言和数据核对。 */
  studentApi: APIRequestContext;
  /** teacher001（王老师，C101）的接口会话，用于教师端权限与数据隔离测试。 */
  teacherApi: APIRequestContext;
};

export const test = base.extend<LabFixtures>({
  adminApi: async ({ playwright }, use) => {
    const context = await loginApi(playwright, 'admin', 'admin123');
    await use(context);
    await context.dispose();
  },
  studentApi: async ({ playwright }, use) => {
    const context = await loginApi(playwright, 'student001', '123456');
    await use(context);
    await context.dispose();
  },
  teacherApi: async ({ playwright }, use) => {
    const context = await loginApi(playwright, 'teacher001', '123456');
    await use(context);
    await context.dispose();
  },
});

export { expect };
