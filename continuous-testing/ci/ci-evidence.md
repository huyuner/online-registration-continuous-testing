# 持续集成与质量门禁证据（第十四至十六讲）

## 1. 结论

- 远程 GitHub Actions **已执行并通过/按预期拦截**：公开仓库 `https://github.com/huyuner/online-registration-continuous-testing`，分支 `main`，工作流 `Registration continuous testing quality gate`（`.github/workflows/quality.yml`）。
- 手工触发支持 `ct_variant=baseline/seeded/repaired`；push/PR 默认 `baseline`。
- 远程连续三轮结果：baseline **成功**（9/9，门禁通过）、seeded **失败（预期）**（5/9，4 失败，门禁拒绝，exit 1）、repaired **成功**（9/9，门禁通过）；每轮都上传了 `continuous-testing-evidence` 附件，日志与附件已保存至 `continuous-testing/evidence/logs/`、`continuous-testing/evidence/ci-remote/`。
- 流水线只做依赖安装、MySQL 初始化、测试、门禁与证据上传，**没有自动部署**；自动通过不等于生产发布授权。

## 2. 远程 GitHub Actions 运行记录

仓库：`https://github.com/huyuner/online-registration-continuous-testing`（**公开仓库**，教师可直接打开链接核验；运行列表截图见 `evidence/screenshots/github-actions-runs.png`）

| 轮次/说明 | 触发方式 | 提交 | Run ID | 运行 URL | 结果 | 附件 |
|---|---|---|---|---|---|---|
| baseline（首次 push 验证） | push | `42056dd` | `49754508461` | https://github.com/huyuner/online-registration-continuous-testing/actions/runs/49754508461 | success（1m22s） | `continuous-testing-evidence`（已下载到 `ci-remote/artifact-49754508461/`） |
| baseline（支持 variant 后复跑） | push | `679f821` | `49755080617` | https://github.com/huyuner/online-registration-continuous-testing/actions/runs/49755080617 | success（约 1m29s） | `continuous-testing-evidence`（已保存运行日志与元数据） |
| seeded（植入 2 处缺陷） | workflow_dispatch | `679f821` | `49755395214` | https://github.com/huyuner/online-registration-continuous-testing/actions/runs/49755395214 | **failure（预期）**：5/9，4 失败，gate exit 1 | `continuous-testing-evidence`（11.5 MB，已下载到 `ci-remote/artifact-49755395214/`，含失败截图/trace） |
| repaired（修复后回归） | workflow_dispatch | `679f821` | `49755947322` | https://github.com/huyuner/online-registration-continuous-testing/actions/runs/49755947322 | success（约 1m24s）：9/9，gate exit 0 | `continuous-testing-evidence`（已下载到 `ci-remote/artifact-49755947322/`） |

远程环境：`ubuntu-latest`、Node `v22.23.5`、MySQL 8.0 service、Playwright Chromium；`workers=1`、`retries=0`。

### 远程产物核对

- `ci-remote/artifact-49755395214/continuous-testing/reports/quality-gate.json`：`total=9, planned=9, firstPass=5, failed=4, pass=false`，`reasons=["存在失败、跳过、重试或非首次通过的用例"]`。
- `ci-remote/artifact-49755947322/continuous-testing/reports/quality-gate.json`：`total=9, planned=9, firstPass=9, failed=0, pass=true`。
- 远程 `run-info.json`：`node=v22.23.5`、`os=linux 7.0.0-1020-azure`；seeded `variant=seeded, unitPass=true, playwrightExit=1, gateExit=1`；repaired `variant=repaired, unitPass=true, playwrightExit=0, gateExit=0`。
- 原始日志：`evidence/logs/github-actions-run-49754508461.log`、`run-49755080617.log`、`run-49755395214.log`、`run-49755947322.log`；元数据：`evidence/ci-remote/run-<id>.json`。

## 3. 已编写的流水线配置（`.github/workflows/quality.yml`）

| 环节 | 配置内容 | 对应证据 |
|---|---|---|
| 触发 | `push`、`pull_request`、`workflow_dispatch`（可选 `ct_variant`：baseline / seeded / repaired） | 远程运行记录 |
| 环境与依赖 | Ubuntu runner；MySQL 8.0 service（`DB_*` 环境变量注入，`reg_app` 仅本机课程演示）；Node 22 + npm cache；根目录与 `e2e` 分别 `npm ci`；安装 Chromium 及系统依赖 | 远程 job 日志 |
| 初始化与执行 | `npm run init-db`；`node continuous-testing/scripts/ct-verify.mjs` | 远程 `reports/` 与日志 |
| 自动门禁 | `ct-gate.mjs` 要求清单中的 9 项全部存在且首次通过，无跳过/重试/全局错误；失败返回非 0，不忽略错误 | `quality-gate.json`；缺失项负向验证见 `evidence/logs/gate-missing-case.txt`（仅含 TC_STU_01 时 exit 1，报告缺少其余 8 项） |
| 证据保存 | `if: always()` 上传 `continuous-testing/reports/`、`e2e/test-results/`、`e2e/playwright-report/`，保留 14 天 | 远程 `continuous-testing-evidence` 附件已下载 |

> 差异说明：参考包为 JDK 17 + Maven + H2；本组为 Node.js + MySQL，因此 workflow 用 MySQL service 与 `npm run init-db` 替代 Java 构建和 H2 复位。测试数据与账号均为课程演示用构造数据。

## 4. 本地连续执行记录（补充）

执行脚本：`continuous-testing/scripts/ct-local-ci.mjs`  
原始终端记录：`continuous-testing/evidence/logs/local-ci.txt`  
执行时间：2026-12-16T08:21:03Z 起；环境：Windows 11、Node v24.15.0、24 逻辑 CPU、MySQL 5.7.29、Playwright 1.64.1 / Chromium 156。

| 轮次 | 命令（等价 CI 步骤） | 退出码 | 结果 | 门禁 | 证据 |
|---|---|---|---|---|---|
| baseline | `node db/init.js --seed-only` → `CT_VARIANT=baseline node continuous-testing/scripts/ct-verify.mjs` | 0 | unit 38/38；tsc 通过；Playwright 9/9 首次通过 | pass | `evidence/runs/baseline/` |
| seeded | 同上，`CT_VARIANT=seeded` | 1（预期） | unit 38/38；tsc 通过；Playwright 5/9，4 失败 | reject（预期） | `evidence/runs/seeded/` |
| repaired | 同上，`CT_VARIANT=repaired` | 0 | unit 38/38；tsc 通过；Playwright 9/9 首次通过 | pass | `evidence/runs/repaired/` |

最终输出：`LOCAL_CI_RESULT=PASS (seeded gate rejection is the expected quality-gate outcome)`。

## 5. 门禁与人工决策

- 自动门禁只检查“范围内必测项齐全 + 首次通过 + 无跳过/重试/全局错误”，不能自动关闭缺陷。
- seeded 轮 4 条失败归并为 2 张缺陷单（BUG-CT-001、BUG-CT-002），由非修复者单天成复测关闭。
- 人工门禁复核：需求覆盖 9/9、未关闭严重缺陷 0、测试通过 repaired 9/9、残余风险（仅覆盖本地组件本地化，未覆盖跨节点并发、生产容量、整站翻译等）已列入报告；结论为“建议进入下一阶段验证（课程范围内），不作为生产发布授权”。
- 未执行部分：学校 MeterSphere 平台录入与导出（无平台账号时以 CSV 等价记录，见 `continuous-testing/templates/`）；参考包 Java/JUnit/Maven 构建（本组系统不使用 Java）。
