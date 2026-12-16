# 缺陷单 BUG-CT-002

| 项目 | 内容 |
|---|---|
| 缺陷编号 | BUG-CT-002 |
| 标题 | 12 开头非法手机号被注册页与注册接口接受（手机号规则放宽为任意第二位） |
| 关联需求 | REQ-02：手机号 11 位，首位 1、第二位 3—9 |
| 关联用例 | TC_STU_03（UI，注册页）、TC_STU_05（HTTP，注册接口） |
| 发现版本 / 环境 | V2.3.0-seeded；Windows 11、Node 24.15.0、Playwright 1.64.1 / Chromium 156.0.8078.4、MySQL 5.7.29；`CT_VARIANT=seeded`；workers=1、retries=0 |
| 前置条件 | 已执行 `npm run seed`；服务以 `CT_VARIANT=seeded` 启动；数据均为构造数据 |
| 测试数据 | `phone=12000000000`（首位 1、第二位 2 的无效等价类，11 位）；`name=测试学生`；`studentNo=ct_p_<时间戳>`（UI）/ 动态 `ct_`（HTTP）；`age=20`；`password=123456` |
| 复现步骤 | 1. 打开 `/register.html`，填写上述数据并点击“注册并登录”；2. 观察是否提示手机号错误、是否跳转；3. 直接 `POST /api/auth/register` 提交 12 开头手机号；4. 检查 HTTP 状态码与响应 `code`。 |
| 预期结果 | UI 停留在 `/register.html`，`#registerAlert` 显示“手机号必须为 1 开头的 11 位数字”；HTTP 返回 400，`code=VALIDATION_ERROR`；不创建账号。 |
| 实际结果 | UI 未出现错误提示并跳转到 `/courses.html`；HTTP 返回 201 并创建账号。 |
| 根因定位 | `lib/validators.js:14` 在 seeded 变体下 `PHONE_PATTERN = /^1\d{10}$/`，放宽为第二位任意数字（正确规则 `/^1[3-9]\d{9}$/`）；`public/register.html:127` 与 `public/course.html:223` 同步使用错误规则。 |
| 严重程度 | 严重（S2）：联系方式校验失效，可能创建虚假账号并导致通知无法送达 |
| 修复优先级 | 高（P1）：核心规则，立即修复并回归 |
| 状态 / 负责人 | 已关闭；修复者胡松垚，复测与关闭者单天成（非修复者） |
| 修复差异 | `lib/validators.js`：seeded 分支由 `/^1\d{10}$/` 恢复为 `/^1[3-9]\d{9}$/`；`public/register.html` 与 `public/course.html` 的 `phonePattern` 同步恢复为 `/^1[3-9]\d{9}$/`。未修改任何测试期望，未加 skip 或 retry。 |
| 复测过程与证据 | 1. 失败轮（seeded）：`continuous-testing/evidence/runs/seeded/reports/results.json` 中 TC_STU_03 等待 `#registerAlert` 超时并跳转 `/courses.html`、TC_STU_05 期望 400 实收 201；截图 `continuous-testing/evidence/runs/seeded/test-results/10-continuous-第十四至十六讲：持续测试-e7822-03-UI-REQ-02-注册页拒绝-12-开头手机号-chromium/test-failed-1.png`；对应 `trace.zip`；业务复现截图 `continuous-testing/evidence/screenshots/seeded-12phone.png`。2. 修复轮（repaired）：`CT_VARIANT=repaired npm run ct:verify`，TC_STU_03、TC_STU_05 首次通过，9/9 必测项通过，unit 38/38，门禁通过；证据 `continuous-testing/evidence/runs/repaired/`。3. 全量回归：Chromium E2E 94/94 通过，API 62/62、集成 6/6、数据驱动 32/32 通过。 |
| 结论 | 预期满足且回归通过，单天成关闭缺陷。 |
