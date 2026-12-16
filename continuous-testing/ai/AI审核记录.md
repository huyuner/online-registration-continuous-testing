# AI 输出审核记录（第十四至十六讲）

## 1. 来源与边界

- 任务：审核一条与“注册页拒绝 1 字姓名（REQ-01）”相关的候选自动化测试，找出至少 4 个问题并人工改写为可运行、可追溯的 Playwright 用例。
- 输出来源：使用参考包 `examples/ai-candidate.txt` 的教学拟例，**不是真实 AI 工具调用**，没有购买或登录任何外部服务；本地副本保存于 [continuous-testing/ai/ai-candidate.txt](ai-candidate.txt)。
- 审核方式：先按“需求和输入 / 定位和等待 / 业务断言 / 可追溯与责任”四个维度逐项标注问题，再由单天成改写、胡松垚交叉评审，最后用三轮执行结果验证。

## 2. 候选脚本原文

```js
await page.goto('/register');
await page.locator('input').first().fill('甲');
await page.getByText('提交').click();
await page.waitForTimeout(1000);
expect(await page.title()).toBeTruthy();
```

## 3. 发现的问题（6 项，超出最低 4 项要求）

| 序号 | 审核维度 | 问题 | 依据 |
|---|---|---|---|
| 1 | 需求和输入 | 路径 `/register` 与本系统实际注册页 `/register.html` 不符；只填了姓名字段，缺少学号、手机号、年龄、密码等必填项，无法构成一次有效的注册表单提交。 | 参考包为 Spring 表单路由，本组为原生静态页面 + JSON API，存在接口/页面差异；用例前置数据不完整。 |
| 2 | 定位和等待 | `page.locator('input').first()` 依赖 DOM 顺序，页面字段调整后会指向错误元素；应使用稳定 ID（`#name`）或 Page Object。 | 指导书“定位和等待”维度；脆弱定位会降低框架可维护性。 |
| 3 | 定位和等待 | `page.getByText('提交')` 与实际按钮文案“注册并登录”不符，且会匹配任意包含该文本的元素；应使用 `#registerButton` 或 `getByRole('button', { name: '注册并登录' })`。 | `public/register.html` 中按钮为 `id="registerButton"`，文案为“注册并登录”。 |
| 4 | 定位和等待 | `page.waitForTimeout(1000)` 是固定休眠，既可能等待不足产生偶发失败，也会拖慢测试；应等待可观察状态（`expect(locator).toBeVisible()`、`expect(page).toHaveURL(...)`）。 | 指导书要求“避免固定休眠”。 |
| 5 | 业务断言 | `expect(await page.title()).toBeTruthy()` 只检查页面标题非空，完全没有验证“1 字姓名被拒绝”的业务结果：错误提示、停留页面、未创建账号均未检查。 | REQ-01：姓名非空且长度 2—20；预期提示“姓名需为 2–20 个字符”。 |
| 6 | 可追溯与责任 | 未关联需求编号和唯一用例编号，未加入必测清单，未说明测试数据隔离、失败截图与 trace 证据留存，也没有人工修改记录。 | 指导书要求标题包含 `TC_STU_编号`、加入 `required-cases.json`，并保留评审与运行证据。 |

## 4. 人工改写

### 4.1 UI 层（TC_STU_06）

将候选脚本改写为 Page Object 驱动的独立用例，数据集中到 `e2e/data/ct-validation.json`：

```ts
test('TC_STU_06 [UI][REQ-01] 注册页拒绝 1 字姓名', async ({ page }) => {
  const registration = new RegistrationPage(page);
  await registration.open();
  await registration.submit({
    studentNo: uniqueStudentNo('ct_'),
    name: data.invalidName,          // 构造边界值：1 字符 "A"
    phone: validPhone('ui-name'),    // 合法 139 开头 11 位
    age: '20',
  });
  await registration.expectError('姓名需为 2–20 个字符'); // 等待 #registerAlert 可见
  await expect(page).toHaveURL(/register\.html/);
});
```

改写要点：

- 页面定位封装到 `e2e/pages/RegistrationPage.ts`（`#studentNo`、`#name`、`#phone`、`#age`、`#password`、`#confirmPassword`、`#registerButton`、`#registerAlert`），测试只表达业务动作。
- 由固定休眠改为显式等待错误提示可见，并额外断言 URL 仍停留在注册页。
- 学号动态生成避免重复；数据均为构造数据。

### 4.2 HTTP 层补充（TC_STU_04）

同一根因同时在接口层验证，防止仅前端校验而服务端放行：

```ts
test('TC_STU_04 [HTTP][REQ-01] 注册接口拒绝 1 字姓名', async ({ request }) => {
  const studentNo = uniqueStudentNo('ct_');
  const response = await request.post('/api/auth/register', {
    data: { studentNo, name: data.invalidName, phone: validPhone(studentNo), age: 20, password: '123456' },
  });
  expect(response.status()).toBe(400);
  expect((await response.json()).code).toBe('VALIDATION_ERROR');
});
```

## 5. 交叉评审与验证证据

- 评审者：胡松垚；确认改写符合 REQ-01，并且断言同时覆盖 UI 提示与 HTTP 状态码。
- 正确规则轮次（baseline / repaired）：`TC_STU_04`、`TC_STU_06` 均首次通过，见 `continuous-testing/evidence/runs/repaired/reports/results.json`。
- 植入缺陷轮次（seeded）：同一用例失败——HTTP 返回 201、UI 跳转课程中心且错误提示不可见，见 `continuous-testing/evidence/runs/seeded/reports/results.json`、`continuous-testing/evidence/runs/seeded/test-results/` 下截图与 trace。
- 结论：候选脚本不能直接作为验收用例；人工改写后既验证了需求，也在缺陷变体中真实暴露了问题。
