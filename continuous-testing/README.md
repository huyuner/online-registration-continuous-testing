# 第十四至十六讲 持续测试实验包（在线报名系统 V2.3.0）

本目录是在本组原有 Node.js + MySQL 在线报名系统上完成的持续测试实验交付。参考包 CT-LAB-1.0 的 Java/H2 方案未直接替换本系统；已按指导书要求记录接口/字段差异并完成适配（见 `requirements/REQ-09_需求分析与开发评审.md` 第 6 节）。

## 快速运行

前置：本机 MySQL 已初始化（`npm run init-db`），依赖已安装（根目录 `npm ci`，`e2e` 目录 `npm ci`，并安装 Chromium）。

```bash
# 正确规则轮次（baseline）
npm run seed
CT_VARIANT=baseline npm run ct:verify
node continuous-testing/scripts/ct-archive.mjs baseline

# 植入教学缺陷轮次（预期门禁拒绝，退出码 1）
npm run seed
CT_VARIANT=seeded npm run ct:verify
node continuous-testing/scripts/ct-archive.mjs seeded

# 修复轮次（预期通过）
npm run seed
CT_VARIANT=repaired npm run ct:verify
node continuous-testing/scripts/ct-archive.mjs repaired

# 本地连续执行（等价 CI，一次串行三轮）
node continuous-testing/scripts/ct-local-ci.mjs
```

Windows Git Bash 下可用 `CT_VARIANT=seeded node continuous-testing/scripts/ct-verify.mjs`；PowerShell 使用 `$env:CT_VARIANT='seeded'`。归档目录不可重复，重跑前先备份并删除对应的 `evidence/runs/<轮次>`。

## 目录结构

| 路径 | 内容 |
|---|---|
| `scripts/ct-verify.mjs` | 单元测试 → TypeScript 检查 → Playwright 必测集（`CT_MODE=1`）→ 门禁 → `run-info.json` |
| `scripts/ct-gate.mjs` | 解析 `results.json` 与 `e2e/required-cases.json`，要求必测项齐全、首次通过、无跳过/重试/全局错误，输出 `quality-gate.json` |
| `scripts/ct-archive.mjs` | 将报告、失败截图与 trace、源码快照归档到 `evidence/runs/<轮次>/` |
| `scripts/ct-capture.mjs` | 截取 REQ-09 成功页脱敏、管理员原值、seeded 失败复现截图 |
| `scripts/ct-local-ci.mjs` | 本地串行三轮的 CI 等价脚本 |
| `requirements/` | REQ-09 需求分析与开发评审、源码差异说明，含与参考包差异适配 |
| `templates/` | 标准用例、追溯、执行、缺陷、环境、评审、AI 审核 CSV 与测试设计表 |
| `defects/` | 两张缺陷单（BUG-CT-001、BUG-CT-002） |
| `ai/` | AI 教学拟例输入与审核记录 |
| `metrics/` | 指标计算与口径说明 |
| `ci/` | CI 说明与本地连续执行证据 |
| `evidence/runs/{baseline,seeded,repaired}/` | 三轮原始报告、HTML 报告、失败截图、trace、源码与 `variant.txt` |
| `evidence/screenshots/` | REQ-09 脱敏、管理员原值、seeded 复现、本地化 zh/en 截图 |
| `evidence/logs/` | 本地连续执行日志 |

## 关键适配说明

- **变体机制**：`CT_VARIANT=seeded` 时 `lib/validators.js` 与页面放宽姓名为 1 字符、手机号第二位任意；`baseline` 与 `repaired` 使用正确规则。同一份源码、同样的测试，以环境变量复现三轮。
- **执行隔离**：`CT_MODE=1` 时 Playwright `reuseExistingServer=false`、`retries=0`、`workers=1`；`ct-verify` 通过 `CT_VARIANT` 启动自己的服务；每例前用管理员 `/api/admin/reset` 复位班次，必要时 `npm run seed`。
- **必测清单**：`e2e/required-cases.json` 共 9 项（TC_STU_01～TC_STU_07、TC_LOC_01、TC_LOC_02）；新增/修改用例须同步更新清单，否则门禁拒绝。
- **测试数据**：全部为构造数据（如 `13800000001`、`12000000000`、`A`），不含真实个人信息。
- **远程 CI**：已执行（公开仓库 `https://github.com/huyuner/online-registration-continuous-testing`）；支持 `workflow_dispatch` 选择 `ct_variant=baseline/seeded/repaired`。远程运行编号、提交号、结果与附件见 `ci/ci-evidence.md`。
