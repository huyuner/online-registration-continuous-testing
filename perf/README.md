# 在线报名系统性能测试实验（第十一至十三讲）

本目录把老师下发的 JMeter 性能测试包融合到本组 **Node.js + MySQL 在线报名系统 V2.2.0** 中：
保留老师的“查询 / 正常报名 / 名额已满”三类场景与 JMeter 脚本结构，改为压测我们自己的
`/api/perf/*` 接口，并使用真实 MySQL 事务报名链路，而不是 Java 示例系统的 H2 内存库。

## 1. 目录

```text
perf/
├─ jmeter/
│  ├─ query.jmx           查询场景（GET /api/perf/query/courses）
│  ├─ success.jmx         正常报名（POST /api/perf/enroll，唯一学生 CSV）
│  ├─ full.jmx            名额已满（capacity=0，预期 HTTP 409 CLASS_FULL）
│  ├─ lastseat.jmx        末位名额争抢（capacity=1，50 人抢 1 个，201/409 联合断言）
│  └─ students.csv        100,000 条唯一学生数据（脚本生成）
├─ results/               每次运行的 JTL、HTML 报告、resource 监控、metrics.json
├─ 启动性能测试服务.bat
├─ 运行性能测试套件.bat
├─ 安装JMeter.bat
└─ README.md
```

## 2. 专用性能接口（仅本机、仅实验模式）

服务默认 **不启用** 这些接口。双击项目根目录的“启动报名系统.bat”会默认带 `PERF_MODE=1`；
也可以显式设置 `PERF_MODE=1`，且请求来自回环地址：

```bash
# Windows cmd
set PERF_MODE=1
node server.js

# Git Bash / PowerShell
PERF_MODE=1 npm start
```

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/perf/reset` | 复位专用班次 `PERF101-01`：删除报名、设置容量、booked=0 |
| GET | `/api/perf/check` | 一致性核查：records / currentPeople / capacity / duplicates / consistent |
| POST | `/api/perf/enroll` | 无 Cookie 报名入口，供 JMeter 使用；内部仍走真实事务报名 |
| GET | `/api/perf/query/courses` | 与正式 `/api/courses` 共用同一段课程查询 SQL |
| GET | `/api/perf/metrics` | 进程/系统 CPU、RSS、堆、事件循环延迟、连接池、InnoDB 行锁 |

性能班次使用独立课程 `PERF101`，不会修改 S201～S212 的演示数据。

## 3. 数据

`students.csv` 字段：`studentNo,name,phone,age`

- 学号 `perf000001…` 唯一；
- 姓名确定性生成，不含真实个人信息；
- 手机号 `13` + 9 位序号，11 位且唯一，满足 `UNIQUE(phone, class_id)`；
- 默认 100,000 条，JMeter `Recycle=false / Stop thread on EOF=true`，耗尽即停。

重新生成：

```bash
node scripts/generate-perf-data.js 100000
```

## 4. 运行

### 4.1 准备

1. 初始化数据库：`npm run init-db`（V2.2.0 表结构含 `class_sessions.last_reg_seq`）。
2. 安装 JMeter 5.6+：双击 `安装JMeter.bat`，或自行下载后把 `jmeter.bat` 路径传给脚本。
3. 启动服务：直接双击项目根目录“启动报名系统.bat”（已默认带 `PERF_MODE=1`），
   或双击本目录 `启动性能测试服务.bat`。正式环境请用 `npm start`（不带 PERF_MODE）。

### 4.2 一键套件

```bash
node scripts/run-perf-suite.js \
  --jmeter "D:/apache-jmeter-5.6.3/bin/jmeter.bat" \
  --label main --rounds 2
```

或双击 `运行性能测试套件.bat`（会依次查找 `perf/tools/apache-jmeter-5.6.3`、
`../_tools/jmeter/apache-jmeter-5.6.3` 与 `JMETER_HOME`）。脚本会逐场景：

1. `POST /api/perf/reset` 复位容量；
2. `GET /api/perf/check` 记录基线；
3. 每秒采样 `/api/perf/metrics` 与 `/api/perf/check` 到 `monitor.csv`；
4. 非 GUI 运行 JMeter，输出 JTL 与 HTML Dashboard；
5. 结束后再次 check，解析 JTL 写 `metrics.json`；
6. 汇总 `summary.csv / summary.json`。

### 4.3 单独运行

```bash
cd perf/jmeter
jmeter -n -t query.jmx  -Jport=3000 -Jthreads=5  -Jramp=3 -Jduration=30 -Jthink_ms=100 -l query.jtl
jmeter -n -t success.jmx -Jport=3000 -Jthreads=20 -Jramp=3 -Jduration=30 -Jthink_ms=100 -l success.jtl
jmeter -n -t full.jmx    -Jport=3000 -Jthreads=10 -Jramp=3 -Jduration=15 -Jthink_ms=100 -l full.jtl
```

运行前先复位：`curl -X POST http://127.0.0.1:3000/api/perf/reset -H "Content-Type: application/json" -d "{\"capacity\":100000}"`；
full 场景容量设为 0。

### 4.4 脚本与断言配置一览

| 配置 | query.jmx | success.jmx | full.jmx |
|---|---|---|---|
| 方法/路径 | `GET /api/perf/query/courses` | `POST /api/perf/enroll` | `POST /api/perf/enroll` |
| 请求体 | 无 | `{"studentNo","name","phone","age"}` | 同 success |
| 线程/爬坡/时长 | `${__P(threads,5)}` / `${__P(ramp,2)}` / `${__P(duration,10)}` | 同左 | 同左 |
| 思考时间 | `${__P(think_ms,100)}` | 同左 | 同左 |
| CSV | 无 | `students.csv`，UTF-8，`ignoreFirstLine=true`，`recycle=false`，`stopThread=true`，`shareMode.all` | 同 success |
| 断言 | HTTP 200 且 `success=true` 且 `courses!=null` | HTTP 201 且 `success=true` 且 `message=报名成功` | HTTP 409 且 `success=false` 且 `code=CLASS_FULL` 且 message 含“名额已满” |
| 超时 | connect 5 s / response 10 s | 同左 | 同左 |
| 采样标签 | `GET_perf_courses` | `POST_perf_enroll` | `POST_expected_full` |

说明：`full.jmx` 的断言通过表示“预期拒绝处理正确”，不是报名成功；其成功报名 TPS 必须为 0。

### 4.5 进阶场景（压力/峰值、长稳、末位名额）

```bash
# 突发峰值：1 秒爬坡到 100 用户
node scripts/run-perf-suite.js --jmeter "..." --label advanced --rounds 1 --only peak-100

# 末位名额：50 人抢 1 个名额，期望 1 个 201 + 49 个 409 CLASS_FULL
node scripts/run-perf-suite.js --jmeter "..." --label lastseat --rounds 1 --only lastseat-50

# 长稳：10 用户持续 10 分钟（600 s）
node scripts/run-perf-suite.js --jmeter "..." --label soak --rounds 1 --only soak-10
```

`lastseat.jmx` 的线程组 `loops=1`，50 个线程各发一次请求；断言同时接受
“201 报名成功”和“409 CLASS_FULL”，再由 `/api/perf/check` 核对最终只有 1 条记录。
`analyze-jtl.js` 对 `lastseat` 场景按响应码分别统计 201 成功与 409 预期拒绝。

## 5. 指标口径

| 指标 | 口径 |
|---|---|
| 稳定窗口 | 第一条样本时间 + Ramp-Up 秒 ～ 最后一条样本结束 |
| P95 | 窗口内断言通过样本按最近秩法 `ceil(0.95×n)` 取值 |
| 请求吞吐量 | 窗口内全部样本数 ÷ 窗口秒数 |
| 成功报名 TPS | 窗口内成功报名数 ÷ 窗口秒数；full 场景为 0 |
| 非预期错误率 | 断言失败样本数 ÷ 全部样本数 |

**full 场景**：HTTP 409 + `CLASS_FULL` + “名额已满”经断言后标记为 JMeter 通过，
它表示“预期拒绝处理正确”，不是报名成功，不能计入成功报名 TPS。

## 6. 优化对照

V2.2.0 把报名号序号生成从“每次报名 `MAX(SUBSTRING_INDEX(reg_no,'-',-1))` 扫描”
改为班次行内 `last_reg_seq` 高水位（班次行已被 `SELECT ... FOR UPDATE` 锁定）。

```bash
# 优化前（V2.1.1 逻辑）
set PERF_LEGACY_SEQUENCE=1
node server.js

# 优化后（V2.2.0 默认）
node server.js
```

用相同数据、线程、爬坡、时长、思考时间分别运行 `success-20 / success-50` 并对比。

## 7. 安全边界

- `/api/perf/*` 默认关闭，只允许回环地址；
- 复位会删除 `PERF101-01` 班次的全部报名，**不要**对真实业务库启用；
- 测试数据为构造数据，不含真实个人信息；
- 不把 MySQL root 密码写入任何脚本、报告或截图。
