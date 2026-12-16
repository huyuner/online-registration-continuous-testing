# 缺陷单 BUG-CT-001

| 项目 | 内容 |
|---|---|
| 缺陷编号 | BUG-CT-001 |
| 标题 | 1 字姓名被注册接口与注册页接受（姓名最小长度退化为 1） |
| 关联需求 | REQ-01：姓名非空，长度 2—20 |
| 关联用例 | TC_STU_06（UI，注册页）、TC_STU_04（HTTP，注册接口） |
| 发现版本 / 环境 | V2.3.0-seeded；Windows 11、Node 24.15.0、Playwright 1.64.1 / Chromium 156.0.8078.4、MySQL 5.7.29；`CT_VARIANT=seeded`；workers=1、retries=0 |
| 前置条件 | 已执行 `npm run seed`；服务以 `CT_VARIANT=seeded` 启动；注册页可访问；数据均为构造数据 |
| 测试数据 | `name=A`（1 字符，长度边界下侧）；`studentNo=ct_a_<时间戳>`（UI）/ 动态 `ct_`（HTTP）；`phone=139...`（合法 11 位）；`age=20`；`password=123456` |
| 复现步骤 | 1. 打开 `/register.html`，填写上述数据并点击“注册并登录”；2. 观察页面是否提示错误、是否跳转；3. 直接 `POST /api/auth/register` 提交 1 字姓名；4. 检查 HTTP 状态码与响应 `code`。 |
| 预期结果 | UI 停留在 `/register.html`，`#registerAlert` 显示“姓名需为 2–20 个字符”；HTTP 返回 400，`code=VALIDATION_ERROR`；不创建账号。 |
| 实际结果 | UI 未出现错误提示并跳转到 `/courses.html`，登录用户名为 A；HTTP 返回 201 并创建账号。 |
| 根因定位 | `lib/validators.js:12-13` 在 seeded 变体下 `NAME_MIN = 1`；`server.js:343` 注册时使用该值；`public/register.html:125-126` 在 seeded 下 `nameMin = 1`。与期望的最小长度 2 不一致。 |
| 严重程度 | 严重（S2）：核心数据校验规则失效，允许不符合姓名规则的账号进入系统 |
| 修复优先级 | 高（P1）：核心规则，立即修复并回归 |
| 状态 / 负责人 | 已关闭；修复者胡松垚，复测与关闭者单天成（非修复者） |
| 修复差异 | `lib/validators.js`：`NAME_MIN = CT_SEEDED ? 1 : 2;` 中 seeded 分支由 1 恢复为 2，repaired/baseline 均取 2；`public/register.html`：`const nameMin = seeded ? 1 : 2;` 同步恢复为 2。未修改任何测试期望，未加 skip 或 retry。 |
| 复测过程与证据 | 1. 失败轮（seeded）：`continuous-testing/evidence/runs/seeded/reports/results.json` 中 TC_STU_04 期望 400 实收 201、TC_STU_06 等待 `#registerAlert` 可见超时；截图 `continuous-testing/evidence/runs/seeded/test-results/10-continuous-第十四至十六讲：持续测试-4810f-TU-06-UI-REQ-01-注册页拒绝-1-字姓名-chromium/test-failed-1.png`；对应 `trace.zip`；业务复现截图 `continuous-testing/evidence/screenshots/seeded-1char-name.png`。2. 修复轮（repaired）：`CT_VARIANT=repaired npm run ct:verify`，TC_STU_04、TC_STU_06 首次通过，9/9 必测项通过，unit 38/38，门禁通过；证据 `continuous-testing/evidence/runs/repaired/`。3. 全量回归：Chromium E2E 94/94 通过，API 62/62、集成 6/6、数据驱动 32/32 通过。 |
| 结论 | 预期满足且回归通过，单天成关闭缺陷。 |
