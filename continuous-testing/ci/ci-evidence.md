# 持续集成与质量门禁证据（第十四至十六讲）

## 1. 结论与限制

- **远程 CI：未执行。** 本组项目目录不是 Git 仓库，也未推送到具备 Actions 权限的远程仓库，因此没有云端运行编号、提交号与 Actions 附件。
- **本地连续执行：已执行并通过预期判定。** 使用与 `.github/workflows/quality.yml` 等价的步骤，在本机依次运行 baseline → seeded → repaired 三轮，验证了“正确规则通过、植入缺陷被门禁拒绝、修复后再次通过”的闭环。
- 本地结果不表述为云端运行；教师可要求补验。流水线只做构建、测试、门禁与证据保存，**没有自动部署**，自动通过也不等于生产发布授权。

## 2. 已编写的流水线配置

文件：`在线报名系统11.25/.github/workflows/quality.yml`

| 环节 | 配置内容 | 对应证据 |
|---|---|---|
| 触发 | `push`、`pull_request`、`workflow_dispatch` | 可手动触发 |
| 环境与依赖 | Ubuntu runner；MySQL 8.0 service（`online_registration`）；Node 22 + npm cache；安装根依赖与 e2e 依赖；安装 Chromium 及系统依赖 | workflow 日志 |
| 初始化与执行 | `npm run init-db`；`node continuous-testing/scripts/ct-verify.mjs`（`CT_VARIANT=baseline`） | 本地 `ct-verify` 等价 |
| 自动门禁 | `ct-gate.mjs` 要求清单中的 9 项全部存在且首次通过，无跳过/重试/全局错误；失败返回非 0，不忽略错误 | `quality-gate.json`；缺失项负向验证见 `evidence/logs/gate-missing-case.txt`（仅含 TC_STU_01 时 exit 1，报告缺少其余 8 项） |
| 证据保存 | `if: always()` 上传 `continuous-testing/reports/`、`e2e/test-results/`、`e2e/playwright-report/`，保留 14 天 | 本地 `evidence/runs/` 归档 |

> 差异说明：参考包为 JDK 17 + Maven + H2；本组为 Node.js + MySQL，因此 workflow 用 MySQL service 与 `npm run init-db` 替代 Java 构建和 H2 复位。测试数据与账号均为课程演示用构造数据。

## 3. 本地连续执行记录

执行脚本：`continuous-testing/scripts/ct-local-ci.mjs`  
原始终端记录：`continuous-testing/evidence/logs/local-ci.txt`  
执行时间：2026-12-16T08:21:03Z 起；环境：Windows 11、Node v24.15.0、24 逻辑 CPU、MySQL 5.7.29、Playwright 1.64.1 / Chromium 156。

| 轮次 | 命令（等价 CI 步骤） | 退出码 | 结果 | 门禁 | 证据 |
|---|---|---|---|---|---|
| baseline | `node db/init.js --seed-only` → `CT_VARIANT=baseline node continuous-testing/scripts/ct-verify.mjs` | 0 | unit 38/38；tsc 通过；Playwright 9/9 首次通过 | pass | `evidence/runs/baseline/` |
| seeded | 同上，`CT_VARIANT=seeded` | 1（预期） | unit 38/38；tsc 通过；Playwright 5/9，4 失败 | reject（预期） | `evidence/runs/seeded/` |
| repaired | 同上，`CT_VARIANT=repaired` | 0 | unit 38/38；tsc 通过；Playwright 9/9 首次通过 | pass | `evidence/runs/repaired/` |

最终输出：`LOCAL_CI_RESULT=PASS (seeded gate rejection is the expected quality-gate outcome)`。

## 4. 门禁与人工决策

- 自动门禁只检查“范围内必测项齐全 + 首次通过 + 无跳过/重试/全局错误”，不能自动关闭缺陷。
- seeded 轮 4 条失败归并为 2 张缺陷单（BUG-CT-001、BUG-CT-002），由非修复者单天成复测关闭。
- 人工门禁复核：需求覆盖 9/9、未关闭严重缺陷 0、测试通过 repaired 9/9、残余风险（仅覆盖本地组件本地化，未覆盖跨节点并发、生产容量、整站翻译等）已列入报告；结论为“建议进入下一阶段验证（课程范围内），不作为生产发布授权”。
- 未执行部分：远程 Actions 运行、JDK/Maven 参考包构建（本组系统不使用 Java）、学校 MeterSphere 平台录入与导出（无平台环境时以 CSV 等价记录，见 `continuous-testing/templates/`）。
