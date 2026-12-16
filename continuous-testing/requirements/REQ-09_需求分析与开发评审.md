# REQ-09 需求分析与开发评审（报名成功页手机号脱敏）

## 1. 需求与验收标准

- 报名成功页的短信通知头部显示脱敏手机号，格式为前 3 位 + `****` + 后 4 位（构造样例 `13800000001` → `138****0001`）。
- 成功页 HTML 源码中不得出现完整手机号，不能只靠 CSS 覆盖或前端视觉遮挡。
- 数据库保留原值；管理员报名记录页与教师端仍显示完整手机号，便于业务核对与通知。
- 不改变既有报名接口的成功语义、报名编号生成、名额扣减与重复报名规则。

## 2. 输入、输出与异常

| 项目 | 说明 |
|---|---|
| 输入 | 报名提交中的 `phone`（11 位合法手机号，REQ-02 校验通过）；当前登录学生身份与班次 ID。 |
| 成功输出 | HTTP 201；返回报名编号、班级/时间/地点等报名信息；新增 `phoneMasked` 字段，**不再返回**完整 `phone`。 |
| 学生查询输出 | `GET /api/enrollments/my` 中每条记录的 `phone` 已脱敏为 `138****0001`；响应文本不含完整号码。 |
| 管理员/教师输出 | 管理员报名记录接口、CSV 导出、教师班次名单保持完整手机号，不改变既有页面显示。 |
| 数据库 | `enrollments.phone` 保持原值，不写脱敏字符串；服务端在响应边界格式化。 |
| 异常 | 手机号格式非法时由 REQ-02 的 `requirePhone` 返回 HTTP 400 `VALIDATION_ERROR`，不会进入脱敏流程；`maskPhone` 对非 11 位数字返回 `***` 或空串，防御性兜底。 |
| 兼容性 | 既有旧调用方可能未传 `agreed`：服务端仅在 `body.agreed === false` 时拒绝（提示“请先同意报名须知”），未传或为 true 时保持兼容；新前端显式提交勾选状态。 |

## 3. 数据流与服务端方案

```
浏览器报名表单 (public/course.html)
   │ POST /api/enrollments { classId, phone, age, agreed }
   ▼
server.js 校验 (requirePhone/年龄/班次/重复/名额)
   │ 写库：enrollments.phone = 原值
   ▼
lib/repositories.js 报名事务
   │ 返回结果对象
   ▼
server.js:505 响应层：移除 phone，新增 phoneMasked = maskPhone(fullPhone)
   │
   ├── 学生成功页：public/course.html 使用 data.phoneMasked 渲染 .sms-head
   ├── 学生“我的报名”：GET /api/enrollments/my 返回 phone: maskPhone(row.phone)
   └── 管理员/教师接口：直接返回数据库原值（不经过 maskPhone）
```

核心实现：

- `lib/format.js:20-27` 新增 `maskPhone(phone)`：`/^\d{11}$/` 时返回 `phone.slice(0,3) + '****' + phone.slice(7)`，否则返回 `***` 或空串。
- `server.js:487-505`：保留 `_fullPhone` 用于响应脱敏，响应对象改为 `{ ...safeResult, phoneMasked: maskPhone(_fullPhone) }`（不再包含 `phone`）。
- `server.js:528`：`GET /api/enrollments/my` 返回 `phone: maskPhone(row.phone)`。
- 管理员/教师查询分支保持原字段，未做脱敏。

### 为什么不能用 CSS 遮挡

CSS 仅改变视觉呈现，完整手机号仍存在于 HTTP 响应和 HTML 源码中，用户可通过“查看源代码”、开发者工具或直接读取接口看到原号，不满足“HTML 源码也无完整手机号”的验收条件。因此采用**服务端格式化/响应 DTO**：在学生可见响应中不生成完整号码，原值只保留在数据库和管理员/教师边界。

## 4. 回归范围

- 既有报名成功流程与报名编号生成、名额扣减。
- 重复报名、满额、时间冲突、取消报名释放名额。
- 管理员报名记录查询与导出、教师端名单权限。
- “我的报名”字段展示。
- 新增同意须知（REQ-06）与本地化组件（REQ-08）用例。
- 全量回归：Chromium E2E 94/94、API 62/62、集成 6/6、数据驱动 32/32、单元测试 38/38。

## 5. 评审节点与记录

| 节点 | 作者 | 评审者 | 结论 |
|---|---|---|---|
| 编码前需求/方案评审 | 胡松垚 | 单天成 | 初稿 CSS 遮挡被否决；改为服务端脱敏 + DTO；明确管理员/教师保持原值 |
| 实现评审 | 胡松垚 | 单天成 | 成功响应移除 `phone`、新增 `phoneMasked`；学生 my 脱敏；管理员/教师不改；兼容 `agreed` 缺省 |
| 用例评审 | 单天成 | 胡松垚 | TC_STU_01/02 直接验证 REQ-09，分别覆盖 UI 与 HTTP；检查 HTML 源码而非只查可见文本 |
| 缺陷修复评审 | 胡松垚 | 单天成 | 见 BUG-CT-001/002，两处根因修复后由非修复者复测关闭 |

## 6. 与参考包 CT-LAB-1.0 的接口/字段差异与适配

| 项目 | 参考包（Java Spring Boot + H2） | 本组自建系统（Node.js + MySQL） | 适配方法 |
|---|---|---|---|
| 页面与提交 | `/register` HTML 表单，GET 拿 Cookie/CSRF，POST 表单，成功 302 | `/register.html` 静态页，`fetch` 提交 JSON 到 `/api/auth/register`，成功 200/201 并跳转课程中心 | Page Object 封装页面动作；HTTP 用例直接调用 JSON 接口，不模拟 CSRF 表单 |
| 身份字段 | 姓名 + 身份证（idCard） | 学号（studentNo）+ 姓名 + 手机号（不收集身份证） | REQ-04“同一身份”映射为学号/手机号约束；用例数据使用构造学号与手机号 |
| 同意须知 | 表单 `agreed` 字段 | `POST /api/enrollments` 的 `agreed`，仅显式 `false` 拒绝 | 兼容旧 API 缺省；前端复选框显式传值；TC_STU_07 同时校验 records/booked |
| 复位接口 | test profile `/test-support/reset|state` | 管理员 `POST /api/admin/reset`；数据库 `npm run seed`（`db/init.js --seed-only`） | 测试前置通过 admin API 复位班次，必要时重灌演示数据；仅本机实验使用 |
| 缺陷变体 | Maven profile / seed 切换 Java 校验规则 | 运行期环境变量 `CT_VARIANT=seeded`，同一份源码切换 `lib/validators.js` 与页面规则 | 三轮使用同一源码，以环境变量复现 seeded/repaired；源码哈希记录于 run-info.json |
| 单元测试 | JUnit 6 项 | Node 内置 `node:test` 38 项 | 单独统计 unit，不混入 9 项必测组合分母 |
| 本地化路径 | 参考包 `/localization.html` 约定 | 新建 `public/localization.html` 独立组件 | 保持独立组件、UTC 基准 `2026-06-01T00:30:00Z`、上海/纽约时间与 390px 检查 |
| 成功页脱敏 | 参考包未实现（由学生开发） | 本组实现 REQ-09：服务端 `phoneMasked`，管理员/教师保持原值 | 新增 TC_STU_01/02；截图与结果归档 |
| 浏览器/执行 | Playwright 17 项必测组合 | Playwright 9 项必测组合（TC_STU_01～07 + TC_LOC_01/02） | 更新 `e2e/required-cases.json` 与 `ct-gate.mjs`，门禁要求全量首次通过 |

> 安全说明：本机数据库只使用课程演示账号 `reg_app / RegApp_2026`；所有测试数据均为构造数据，不含真实个人信息；`/api/perf/*` 仅本机性能实验使用；文档与截图中不包含任何外部敏感信息。
