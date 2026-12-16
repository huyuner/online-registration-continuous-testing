# 在线培训报名系统 V2.2.0

“软件质量与测试”课程实验被测系统。系统采用 **Node.js + MySQL + 原生 Web 前端**，包含学生端与管理员端，覆盖“登录 → 浏览课程 → 查看班次 → 填写报名信息 → 锁定名额 → 生成报名号 → 接收通知”的完整选课流程，并内置并发抢名额测试与数据库一致性检查。

- 学生端：注册、登录、课程中心、课程详情、班次选择、报名、我的报名、取消报名、通知消息
- 管理员端：仪表盘、课程管理、班次管理、报名记录与 CSV 导出、并发测试、数据库状态、审计日志
- 数据层：MySQL 6 张表；事务 + 行锁（`SELECT ... FOR UPDATE`）+ 唯一索引，防止超卖和重复报名

需求基线见 [`docs/需求规格说明书_V2.0.md`](docs/需求规格说明书_V2.0.md)。

---

## 1. 技术栈

| 层次 | 技术 |
|---|---|
| 运行环境 | Node.js 18+（建议 20/22/24 LTS） |
| 数据库 | MySQL 5.7+ / 8.x，InnoDB，utf8mb4 |
| 数据库驱动 | `mysql2/promise` 连接池 |
| 后端 | Node.js 原生 `http` 模块、正则路由、参数化 SQL |
| 认证 | scrypt 加盐密码哈希 + HMAC-SHA256 签名会话 Cookie |
| 前端 | 原生 HTML / CSS / JavaScript，未使用 Vue/React 等框架，无构建步骤 |
| 自动化测试 | Node.js 原生 `fetch`（`tests/api-test.js`）+ Playwright Test（`e2e/`，Chromium/Firefox/WebKit） |

---

## 2. 第一次运行（本机已装 MySQL）

### 2.1 创建数据库和应用账号

在工程目录打开命令行，用 **MySQL 管理员账号**执行一次：

```bash
mysql -u root -p < db/setup.sql
```

回车后输入 root 密码。脚本会创建：

- 数据库 `online_registration`（utf8mb4）
- 应用账号 `reg_app` / `RegApp_2026`（只授权该数据库）

也可以把 `db/setup.sql` 的内容复制到 Navicat / MySQL Workbench 中执行。

### 2.2 安装依赖

```bash
npm install
```

若拿到的分发包里已经带有 `node_modules`，可跳过这一步。

### 2.3 建表并写入演示数据

```bash
npm run init-db
```

> **V2.2.0 升级说明**：表结构新增 `class_sessions.last_reg_seq` 与
> `idx_enroll_class_status` 等索引。从 V2.1.x 升级时必须重新执行
> `npm run init-db`（会重建业务表）；只想重置数据时执行 `npm run seed`。

成功输出示例：

```text
[init] 完成： {"users":42,"courses":8,"classes":12,"enrollments":98}
[init] 演示账号：student001 / 123456；教师：teacher001 / 123456；管理员：admin / admin123
```

> `npm run init-db` 会 **删除并重建全部业务表**；只想重置数据、保留表结构时执行 `npm run seed`。

### 2.4 启动

```bash
npm start
```

或双击 `启动报名系统.bat`（会另开一个 Edge 应用窗口）。启动后访问：

- 登录页：<http://localhost:3000/>
- 学生课程中心：<http://localhost:3000/courses.html>
- 我的报名：<http://localhost:3000/my.html>
- 教师工作台：<http://localhost:3000/teacher.html>
- 管理员后台：<http://localhost:3000/admin>

关闭启动窗口或按 `Ctrl+C` 停止服务。

### 2.5 修改数据库连接

默认读取 `config.js`，也可用环境变量覆盖，无需改代码：

```bash
DB_HOST=127.0.0.1 DB_PORT=3306 DB_USER=reg_app DB_PASSWORD=RegApp_2026 DB_NAME=online_registration PORT=3000 npm start
```

Windows cmd 可使用 `set DB_PASSWORD=...` 后另起一行 `npm start`。

---

## 3. 演示账号

| 角色 | 账号 | 密码 | 说明 |
|---|---|---|---|
| 学生 | `student001` | `123456` | 张三，手机号 13800000001，年龄 20 |
| 学生 | `student002` | `123456` | 李四，手机号 13800000002，年龄 22 |
| 学生 | `student003` | `123456` | 王五，手机号 13800000003，年龄 19 |
| 教师 | `teacher001` | `123456` | 王老师，任教 C101（班次 S201、S202），只能查看本人班次名单 |
| 教师 | `teacher002` | `123456` | 李老师，任教 C102；用于验证跨教师访问 403 |
| 管理员 | `admin` | `admin123` | 系统管理员 |
| 预置学员 | `seed001` – `seed030` | `123456` | 用于构造 98 条历史报名，姓名按真实感中文姓名生成（如陈思远、林晓彤） |

登录页提供“演示账号一键填入”。

---

## 4. 演示数据与推荐走查顺序

初始数据包含 8 门课程（8 个类别）、12 个班次、98 条历史报名：

| 班次 | 课程 | 时间 | 容量 / 已报 | 用途 |
|---|---|---|---|---|
| S201 | 软件测试基础班 | 周五 18:30–20:30 | 25 / 0 | 正常报名 |
| S202 | 软件测试基础班 | 周六 09:00–11:00 | 30 / 29 | **只剩 1 个名额**，并发抢名额 |
| S203 | Web 前端开发 | 周六 14:00–16:00 | 25 / 6 | 正常报名 |
| S204 | Web 前端开发 | 周日 09:00–11:00 | 20 / 3 | 正常报名 / 取消报名 |
| S205 | 数据库原理 | 周六 09:00–11:00 | 20 / 0 | 与 S202 **时间冲突** |
| S206 | 项目管理 | 周日 14:00–16:00 | 10 / 10 | **满员** |
| S207 | 人工智能应用基础 | 周六 14:00–16:00 | 24 / 8 | 类别筛选：人工智能 |
| S208 | 人工智能应用基础 | 周日 09:00–11:00 | 24 / 5 | 类别筛选：人工智能 |
| S209 | 网络安全基础 | 周日 14:00–16:00 | 20 / 12 | 类别筛选：网络安全 |
| S210 | 云计算与运维 | 周五 18:30–20:30 | 30 / 10 | 类别筛选：云计算 |
| S211 | 数据分析与可视化 | 周六 16:30–18:30 | 20 / 9 | 类别筛选：数据分析 |
| S212 | 数据分析与可视化 | 周日 16:30–18:30 | 20 / 6 | 类别筛选：数据分析 |

学生端走查：

1. `student001 / 123456` 登录；
2. 课程中心搜索、按类别筛选；
3. 进入“软件测试基础班”，选择 S202；
4. 填写手机号、年龄，提交报名，记录生成的报名号；
5. 在“我的报名”查看记录并取消，观察名额释放；
6. 在“通知消息”查看模拟确认短信；
7. 再次提交 S202 验证重复报名、提交 S205 验证时间冲突、提交 S206 验证满员。

管理员端走查：

1. `admin / admin123` 登录；
2. 仪表盘查看课程数、开放班次、报名总数、满员班次、座位使用率；
3. 课程管理 / 班次管理新增、编辑、停用；
4. 报名记录按班次和关键词筛选，导出 CSV；
5. 导航“并发测试”可运行两种演示：双人手动抢名额，或让 100 人批量并发抢 S202 的最后一个名额；查看仅 1 人成功、最终 30/30、无重复；
6. “数据库状态”查看六张表计数、班次容量与报名记录一致性。

---

## 5. 并发控制设计

报名核心逻辑位于 `server.js` 的 `createEnrollment()`：

1. 开启事务；
2. `SELECT ... FROM class_sessions ... WHERE id = ? FOR UPDATE` 锁定目标班次行；
3. 依次校验课程/班次状态、重复报名、剩余容量、时间冲突；
4. 生成班次内递增报名号（如 `REG-S202-030`）；
5. 写入 `enrollments`、`booked + 1`、写入 `notifications` 与 `audit_logs`；
6. 提交事务；任一步失败则回滚。

数据库层还有两道兜底：

- `enrollments` 的 `UNIQUE(user_id, class_id)` 防止同一用户重复报名；
- `UNIQUE(phone, class_id)` 防止同一手机号重复报名；
- `reg_no` 全局唯一。

管理员端“并发测试”会先把 S202 重置为 29/30，再用 `Promise.all` 同时发起两个报名请求，最后核对：成功人数 = 1、最终人数 = 容量、记录数 = 最终人数、重复用户/手机号 = 0。判定结果会显示 PASS/FAIL。

### 5.1 双窗口手动演示（推荐当面演示）

1. 先双击 `启动报名系统.bat` 启动服务；服务已在运行时跳过。
2. 双击 `启动并发演示.bat`。脚本会自动：
   - 等待服务就绪；
   - 用管理员账号把 S202 重置为 29/30；
   - 用两个**独立的浏览器配置目录**打开 student001（张三）和 student002（李四），两个窗口都停在 S202 报名页。
3. 在两个窗口同时点击“提交报名（抢最后一个名额）”。
4. 预期：一个窗口显示报名成功和报名号（如 `REG-S202-030`），另一个窗口显示 `CLASS_FULL`（名额已满）；刷新后两个窗口都显示 30/30。
5. 再次演示：重新双击 `启动并发演示.bat`，或在“并发测试”页点击“重置 S202 为 29/30”。

> 为什么必须用两个独立窗口：同一浏览器配置下的多个标签页共享 `reg_session` Cookie，第二次登录会覆盖第一个账号。脚本为两个账号使用不同的 `--user-data-dir`，所以两个会话互不影响。

### 5.2 批量并发压测（几十到几百人）

管理员登录后进入导航“并发测试”（`/admin-concurrency.html`）：

- **并发用户数**：2–500，默认 100；
- **生成并下载数据集 CSV**：创建 `load001…loadN` 学生账号，并下载带 UTF-8 BOM 的 CSV，文件名固定为 `并发测试账号数据.csv`；
- **重置并运行 N 人并发**：自动清理这些账号的历史报名、把 S202 重置为 29/30，再让 N 个请求在同一时刻发起；
- **随机提交顺序**：默认打乱请求进入连接池的顺序，因此每轮抢到名额的账号可能不同，更接近真实并发；断言仍然只要求“恰好 1 人成功”；
- 页面会展示成功人数、`CLASS_FULL` 人数、其他失败、最终人数、记录数、重复数、并发阶段耗时、吞吐量、P50/P95 响应时间、请求明细表和 PASS/FAIL 判定；
- **回退到 29/30**：测试结束立即回退，可以反复运行同一套数据。

命令行导出数据集（不连接数据库、不改数据）：

```bash
npm run dataset              # 生成 tests/datasets/并发测试账号数据.csv（100 条）
npm run dataset -- 200       # 生成 200 条，一键运行测试会按 200 人动态压测
```

批量测试的预期结果始终是：**1 人成功，N-1 人收到 `CLASS_FULL`，最终 30/30，记录数 30，重复数 0**。谁抢到是随机的，但不变量是确定的。

### 5.3 独立命令行验证（组员脚本，已集成）

`tests/concurrency-cli/` 是组员编写的独立并发测试程序，不经过浏览器和本项目的页面，直接从命令行走真实 HTTP 接口和 MySQL。集成时只把 `PROJECT_DIR` 调整为项目根目录，测试逻辑与 7 条断言未改。

```bash
npm run concurrency                  # 单轮
npm run concurrency -- --rounds 5    # 连续 5 轮，每轮自动重置
```

- 每轮打印 7 条 PASS/FAIL：1 个 201、1 个 409 `CLASS_FULL`、booked=30、记录数=30、剩余=0、无重复、六表一致；
- 两个请求用 `Promise.all` 对齐起跑，赢家可能是张三也可能是李四，这是真实并发的正常现象；
- 如果 3000 端口没有服务，脚本会自动在 3111 端口拉起 `server.js`，跑完自动关闭；
- 同目录还带有 `数据库核对.sql`，可以在 MySQL 客户端再做一次库内核对。

### 5.4 CSV 数据驱动回归

`tests/datasets/数据驱动报名用例.csv` 用一张表描述 32 条报名用例，字段包括 `case_id`、`req_id`、`category`、`action`、`student_no`、`class_code`、`booked_before`、`pre_enroll`、`pre_class`、`pre_booked`、`pre_phone`、`phone`、`age`、`setup`、`expected_status`、`expected_code`、`expected_booked`、`expected_notify`、`expected_reg`。

- 每条用例自带前置报名人数、输入和预期结果；执行前按 `booked_before` 重置班级，结束后把各班级原始报名人数还原，避免污染演示数据；
- 覆盖 REQ-01～REQ-10 的正常、边界、异常与权限路径，断言 HTTP 状态、业务错误码、`booked`、报名记录数、通知状态和报名编号；
- 行数、班级与预期值都在 CSV 中维护，新增场景通常不需要改执行器。

```bash
npm run test:data      # 单独执行 CSV 数据驱动用例
npm run ci             # 作为第 5 道质量门禁执行
```

---

## 6. 接口一览

所有接口均为 JSON（CSV 导出除外），失败时返回 `{ success: false, code, message }`。

### 认证

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/register` | 学生注册并自动登录 |
| POST | `/api/auth/login` | 登录 |
| POST | `/api/auth/logout` | 退出 |
| GET | `/api/auth/me` | 当前登录用户 |

### 学生端

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/courses?keyword=&category=` | 课程列表（含班次数、剩余名额） |
| GET | `/api/courses/:id` | 课程详情、班次及可报名状态 |
| GET | `/api/classes/:id/eligibility` | 单个班次可报名校验 |
| POST | `/api/enrollments` | 提交报名 `{classId, phone, age}` |
| GET | `/api/enrollments/my` | 我的报名 |
| DELETE | `/api/enrollments/:id` | 取消报名（本人或管理员） |
| GET | `/api/notifications/my` | 我的通知 |

### 管理员端

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/admin/stats` | 仪表盘统计 |
| GET/POST | `/api/admin/courses` | 课程列表 / 新增 |
| PUT/DELETE | `/api/admin/courses/:id` | 修改 / 停用课程 |
| GET/POST | `/api/admin/classes` | 班次列表 / 新增 |
| PUT/DELETE | `/api/admin/classes/:id` | 修改 / 删除班次 |
| GET | `/api/admin/enrollments` | 报名记录（班次、关键词） |
| GET | `/api/admin/enrollments.csv` | 导出 CSV（UTF-8 BOM） |
| POST | `/api/admin/reset` | 重置班次人数（normal / full / empty） |
| POST | `/api/admin/concurrent-test` | 双人并发抢名额测试 |
| POST | `/api/admin/concurrency/dataset` | 生成 `load001…loadN` 数据集并返回 CSV |
| POST | `/api/admin/concurrency/load-test` | 批量并发抢名额（2–500 人，自动重置） |
| GET | `/api/admin/db-status` | 六张表计数与一致性检查 |
| GET | `/api/admin/audit-logs` | 最近审计日志 |

### 常见业务错误码

| HTTP | code | 含义 |
|---|---|---|
| 400 | `VALIDATION_ERROR` | 参数校验失败（手机号、年龄、时间格式等） |
| 401 | `INVALID_CREDENTIALS` | 学号或密码错误 |
| 403 | `FORBIDDEN` | 权限不足（学生访问后台、取消他人报名等） |
| 409 | `DUPLICATE` | 已报名该班次 |
| 409 | `CLASS_FULL` | 班次已满 |
| 409 | `TIME_CONFLICT` | 与已报名班次时间冲突 |
| 409 | `DUPLICATE_STUDENT_NO` | 学号已注册 |
| 409 | `CAPACITY_TOO_SMALL` | 班次容量小于已报名人数 |

---

## 7. 自动化接口测试

确保数据库已初始化且服务正在运行，另开终端执行：

```bash
npm test
```

覆盖 62 项断言：健康检查、注册/登录、课程浏览、正常报名、重复报名、满员、时间冲突、参数校验、取消报名与归属校验、学生/管理员权限、管理端课程与班次 CRUD、CSV 导出、双人并发抢名额、批量并发与数据集、随机提交顺序、数据库一致性、审计日志。

测试结束会自动：

- 把 S202 恢复为 29/30；
- 删除测试账号与测试课程。

### 7.1 Playwright 端到端测试（实验九/十）

`e2e/` 是独立的 Playwright Test + TypeScript 测试工程，覆盖 Web 功能、权限、接口契约、并发/幂等、兼容性与缺陷回归，共 85 个用例，默认在 Chromium / Firefox / WebKit 三个浏览器上执行。

```bash
cd e2e
npm install                  # 首次
npx playwright install       # 首次，下载三个浏览器
npm test                     # 三浏览器全量
npm run test:chromium        # 只跑 Chromium
npm run test:defects         # 只跑缺陷回归（BUG-01～BUG-03）
npm run test:regression      # 只跑 @regression P0 用例
npm run report               # 打开 HTML 报告
```

运行前 `global-setup.ts` 会执行 `node db/init.js --seed-only`，把数据恢复到 42 用户 / 8 课程 / 12 班次 / 98 报名的基线；用例内部通过管理员重置接口隔离班次状态，无需手工清库。

或在项目根目录双击 `运行E2E测试.bat`（只跑 Chromium，适合课堂演示）。

### 7.2 JMeter 性能测试（实验十一～十三）

V2.2.0 新增性能实验接口与 JMeter 套件，详见 [`perf/README.md`](perf/README.md) 与
[`docs/性能测试实验方案_V1.0.md`](docs/性能测试实验方案_V1.0.md)。

```bash
# 1. 生成 100,000 条唯一学生数据
npm run perf:data

# 2. 以性能实验模式启动（接口仅本机可用）
PERF_MODE=1 npm start          # Windows cmd: set PERF_MODE=1 && npm start
# 或直接双击“启动报名系统.bat”（已默认带 PERF_MODE=1）

# 3. 另开终端运行套件（需 JMeter 5.6+）
npm run perf:suite -- --jmeter "D:/apache-jmeter-5.6.3/bin/jmeter.bat" --label main --rounds 2
```

| 接口 | 说明 |
|---|---|
| `POST /api/perf/reset` | 复位专用班次 PERF101-01，设置容量 |
| `GET /api/perf/check` | records / currentPeople / capacity / duplicates / consistent |
| `POST /api/perf/enroll` | 无 Cookie 报名入口，内部仍走真实事务报名 |
| `GET /api/perf/query/courses` | 与 `/api/courses` 共用查询 SQL |
| `GET /api/perf/metrics` | CPU、内存、事件循环、连接池、InnoDB 行锁 |
| `GET /api/perf/summary` | 管理端性能面板读取最近一次套件结果 |

管理端导航新增“08 性能测试”，可打开 `/perf.html` 查看班次状态、复位操作与最近结果。
`PERF_MODE=1` 只是实验开关，默认关闭且只接受本机回环请求，不能用于生产。

---

## 8. 目录结构

```text
在线报名系统/
├─ server.js                 HTTP 服务、路由、认证、报名事务、管理接口
├─ config.js                 端口、数据库、会话配置（支持环境变量）
├─ package.json
├─ db/
│  ├─ setup.sql              创建数据库与 reg_app 账号（用 root 执行一次）
│  ├─ schema.sql             6 张业务表
│  ├─ seed.js                演示数据、班次重置
│  ├─ dataset.js             load 账号生成、清理与 CSV 构造
│  └─ init.js                建表 + 写入演示数据
├─ lib/
│  ├─ db.js                  mysql2 连接池
│  └─ auth.js                scrypt 密码哈希、HMAC 会话签名
├─ public/                   登录、注册、课程中心、课程详情、我的报名、管理后台
│  ├─ admin-concurrency.html 并发测试台（双人演示 / 批量压测 / 回退）
│  ├─ demo-login.html        演示账号自动登录（供两个独立窗口使用）
│  ├─ demo-course.html       S202 抢最后名额演示页
│  └─ concurrency-demo.css   并发演示页独立样式
├─ scripts/
│  ├─ open-concurrency-demo.ps1  打开两个独立账号窗口
│  └─ generate-dataset.js        导出学生数据集 CSV
├─ tests/
│  ├─ api-test.js            接口回归测试
│  ├─ concurrency-cli/       组员编写的独立并发测试（已适配项目路径）
│  └─ datasets/              各层测试数据与说明（含并发测试账号数据.csv）
├─ e2e/                      Playwright 端到端测试工程（实验九/十）
│  ├─ playwright.config.ts   三浏览器、globalSetup、报告配置
│  ├─ global-setup.ts        每次运行前重置种子数据
│  ├─ tests/                 FT/API/REG/BUG 用例与 helpers
├─ perf/                     JMeter 性能实验（实验十一～十三）
│  ├─ jmeter/                query.jmx / success.jmx / full.jmx / students.csv
│  ├─ results/               每轮 JTL、HTML Dashboard、monitor.csv、metrics.json
│  └─ README.md              性能实验说明
├─ lib/perf.js               性能实验接口与资源指标
├─ lib/course-query.js       正式/性能接口共用的课程查询
├─ public/perf.html          管理端性能测试台
├─ docs/需求规格说明书_V2.0.md
├─ docs/性能测试实验方案_V1.0.md
├─ evidence/                 并发测试证据、截图说明
├─ start.bat / 启动报名系统.bat
├─ 启动并发演示.bat           一键重置 S202 并打开两个演示窗口
├─ open-ui.ps1               用 Edge 应用窗口打开界面
└─ legacy/                   V1.0 SQLite 版本留档（不参与 V2.0 运行）
```

---

## 9. 发给组员如何运行

对方电脑需要：

1. **Node.js 18+**；
2. **MySQL 5.7+ / 8.x**，且知道 root 密码（仅第一次建库用）。

> 每台电脑使用自己的 MySQL。`config.js` 保持默认的 `127.0.0.1` 就是连接本机数据库，不要把 `DB_HOST` 改成组长的 IP，也不需要向组长索取 MySQL root 密码。组员可以直接看项目根目录的 `组员先看_运行说明.txt`。

步骤：

```bash
# 1. 解压后进入目录
cd 在线报名系统

# 2. 建库、建应用账号（只需一次，输入 MySQL root 密码）
mysql -u root -p < db/setup.sql

# 3. 安装依赖（分发包已带 node_modules 时跳过）
npm install

# 4. 建表 + 演示数据
npm run init-db

# 5. 启动
npm start
```

浏览器打开 <http://localhost:3000/>，用 `student001 / 123456` 或 `admin / admin123` 登录。

常见问题：

- **`ECONNREFUSED 127.0.0.1:3306`**：MySQL 服务未启动，先在“服务”中启动 MySQL。
- **`ER_ACCESS_DENIED_ERROR`**：没有执行 `db/setup.sql`，或 `config.js`/环境变量中的密码与数据库账号不一致。
- **`ER_BAD_DB_ERROR`**：数据库未创建，重新执行 `db/setup.sql`。
- **3000 端口被占用**：`set PORT=3001 && npm start`，然后访问 <http://localhost:3001/>。
- **页面能打开但接口 500**：查看启动窗口的报错；通常是数据库未初始化，执行 `npm run init-db`。

---

## 10. 版本说明

| 版本 | 说明 |
|---|---|
| V1.0 | SQLite 单页最小系统，仅用于三条容量测试 |
| V2.0 | MySQL + 用户端/管理员端 + 完整选课报名流程 + 并发与一致性测试 |
| V2.1.0 | 管理员端完善、CSV 导出、审计日志、班次重置与并发演示工具 |
| V2.1.1 | 实验九/十缺陷修复：编辑已停用课程/班次不再自动恢复开放；登录 `next` 参数拒绝站外跳转；CSV 导出中和公式注入前缀；新增教师端角色（本人班次名单与 CSV 导出）；Playwright 端到端测试 85 例 × 3 浏览器 |
| V2.2.0 | 实验十一～十三：新增 `/api/perf/*` 实验接口、JMeter 三场景套件、100,000 条唯一数据、JTL 分析与资源监控、 `last_reg_seq` 报名号优化（可开关对照）、管理端性能测试台；新增 `idx_enroll_class_status` 等索引 |

V1.0 的 SQLite 代码与证据保留在 `legacy/` 和 `evidence/` 中，V2.0 运行时不再依赖 SQLite。
