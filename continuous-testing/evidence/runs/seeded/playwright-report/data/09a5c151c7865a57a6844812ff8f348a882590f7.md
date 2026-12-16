# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: 10-continuous.spec.ts >> 第十四至十六讲：持续测试新增用例 >> TC_STU_03 [UI][REQ-02] 注册页拒绝 12 开头手机号
- Location: tests\10-continuous.spec.ts:62:7

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('#registerAlert')
Expected: visible
Timeout: 8000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('#registerAlert') with timeout 8000ms
  - waiting for locator('#registerAlert')
    - locator resolved to <div hidden="" class="form-alert" id="registerAlert"></div>
    - unexpected value "hidden"
    - waiting for "http://127.0.0.1:3000/courses.html" navigation to finish...
    - navigated to "http://127.0.0.1:3000/courses.html"

```

```yaml
- banner:
  - link "R 在线培训报名系统 在线培训报名系统 · V2.3.0":
    - /url: /courses.html
    - text: R
    - strong: 在线培训报名系统
    - text: 在线培训报名系统 · V2.3.0
  - navigation "主导航":
    - link "课程中心":
      - /url: /courses.html
    - link "我的报名":
      - /url: /my.html
    - link "通知":
      - /url: /my.html?tab=notifications
  - strong: 测试学生
  - text: ct_mxpv1oasxybw
  - button "退出"
- main:
  - paragraph: 课程中心
  - heading "下午好，测试学生" [level=1]
  - paragraph: 8 门课程 · 12 个开放班次 · 共 169 个剩余名额
  - link "我的报名":
    - /url: /my.html
  - searchbox "搜索课程名称、教师或课程编号"
  - button "全部"
  - button "云计算"
  - button "人工智能"
  - button "前端开发"
  - button "数据分析"
  - button "数据库"
  - button "网络安全"
  - button "软件测试"
  - button "项目管理"
  - button "搜索"
  - text: 共 8 门课程
  - link "C101 可报名 软件测试基础班 面向零基础学员，系统讲解等价类划分、边界值分析、场景法、状态迁移与并发测试，并结合在线报名系统完成完整测试实践。 软件测试 王老师 3 学分 2 个班次 剩余 25 个名额":
    - /url: /course.html?id=1
    - text: C101 可报名
    - heading "软件测试基础班" [level=3]
    - paragraph: 面向零基础学员，系统讲解等价类划分、边界值分析、场景法、状态迁移与并发测试，并结合在线报名系统完成完整测试实践。
    - text: 软件测试 王老师 3 学分
    - strong: "2"
    - text: 个班次 剩余
    - strong: "25"
    - text: 个名额
  - link "C102 可报名 Web 前端开发 从 HTML、CSS 到 JavaScript 与浏览器调试，完成一个可交互的报名页面，掌握前端表单校验与接口联调。 前端开发 李老师 2.5 学分 2 个班次 剩余 36 个名额":
    - /url: /course.html?id=2
    - text: C102 可报名
    - heading "Web 前端开发" [level=3]
    - paragraph: 从 HTML、CSS 到 JavaScript 与浏览器调试，完成一个可交互的报名页面，掌握前端表单校验与接口联调。
    - text: 前端开发 李老师 2.5 学分
    - strong: "2"
    - text: 个班次 剩余
    - strong: "36"
    - text: 个名额
  - link "C103 可报名 数据库原理 讲解关系模型、SQL、索引、事务与锁机制，重点分析并发报名场景下的行锁与数据一致性。 数据库 赵老师 3 学分 1 个班次 剩余 20 个名额":
    - /url: /course.html?id=3
    - text: C103 可报名
    - heading "数据库原理" [level=3]
    - paragraph: 讲解关系模型、SQL、索引、事务与锁机制，重点分析并发报名场景下的行锁与数据一致性。
    - text: 数据库 赵老师 3 学分
    - strong: "1"
    - text: 个班次 剩余
    - strong: "20"
    - text: 个名额
  - link "C104 已满 项目管理 覆盖进度、范围、风险与质量管理工作，结合小组实验练习任务分解、评审与交付。 项目管理 陈老师 2 学分 1 个班次 剩余 0 个名额":
    - /url: /course.html?id=4
    - text: C104 已满
    - heading "项目管理" [level=3]
    - paragraph: 覆盖进度、范围、风险与质量管理工作，结合小组实验练习任务分解、评审与交付。
    - text: 项目管理 陈老师 2 学分
    - strong: "1"
    - text: 个班次 剩余
    - strong: "0"
    - text: 个名额
  - link "C105 可报名 人工智能应用基础 介绍机器学习、提示词工程与智能应用开发，通过案例理解模型调用、数据处理和效果评估的基本方法。 人工智能 周老师 2.5 学分 2 个班次 剩余 35 个名额":
    - /url: /course.html?id=5
    - text: C105 可报名
    - heading "人工智能应用基础" [level=3]
    - paragraph: 介绍机器学习、提示词工程与智能应用开发，通过案例理解模型调用、数据处理和效果评估的基本方法。
    - text: 人工智能 周老师 2.5 学分
    - strong: "2"
    - text: 个班次 剩余
    - strong: "35"
    - text: 个名额
  - link "C106 可报名 网络安全基础 围绕身份认证、访问控制、常见 Web 漏洞与防护展开，结合实验理解安全测试与风险处置流程。 网络安全 吴老师 3 学分 1 个班次 剩余 8 个名额":
    - /url: /course.html?id=6
    - text: C106 可报名
    - heading "网络安全基础" [level=3]
    - paragraph: 围绕身份认证、访问控制、常见 Web 漏洞与防护展开，结合实验理解安全测试与风险处置流程。
    - text: 网络安全 吴老师 3 学分
    - strong: "1"
    - text: 个班次 剩余
    - strong: "8"
    - text: 个名额
  - link "C107 可报名 云计算与运维 讲解云服务模型、容器化部署、监控与故障排查，完成一个小型 Web 应用的部署与运维实践。 云计算 郑老师 2.5 学分 1 个班次 剩余 20 个名额":
    - /url: /course.html?id=7
    - text: C107 可报名
    - heading "云计算与运维" [level=3]
    - paragraph: 讲解云服务模型、容器化部署、监控与故障排查，完成一个小型 Web 应用的部署与运维实践。
    - text: 云计算 郑老师 2.5 学分
    - strong: "1"
    - text: 个班次 剩余
    - strong: "20"
    - text: 个名额
  - link "C108 可报名 数据分析与可视化 从数据清洗、统计分析到可视化表达，使用真实报名数据完成指标设计与图表呈现。 数据分析 孙老师 2 学分 2 个班次 剩余 25 个名额":
    - /url: /course.html?id=8
    - text: C108 可报名
    - heading "数据分析与可视化" [level=3]
    - paragraph: 从数据清洗、统计分析到可视化表达，使用真实报名数据完成指标设计与图表呈现。
    - text: 数据分析 孙老师 2 学分
    - strong: "2"
    - text: 个班次 剩余
    - strong: "25"
    - text: 个名额
- contentinfo: 在线培训报名系统 V2.3.0 · 数据存储于 MySQL
```

# Test source

```ts
  1  | import { expect, type Page } from '@playwright/test';
  2  | 
  3  | export type RegistrationInput = {
  4  |   studentNo: string;
  5  |   name: string;
  6  |   phone: string;
  7  |   age?: string;
  8  |   password?: string;
  9  |   confirmPassword?: string;
  10 | };
  11 | 
  12 | /** 注册页面对象；用于 REQ-01 / REQ-02 边界与缺陷对照。 */
  13 | export class RegistrationPage {
  14 |   constructor(readonly page: Page) {}
  15 | 
  16 |   async open() {
  17 |     await this.page.goto('/register.html?fresh=1');
  18 |     await this.page.waitForFunction(() => (window as any).__ctVariantLoaded === true);
  19 |   }
  20 | 
  21 |   async submit(data: RegistrationInput) {
  22 |     await this.page.getByLabel('学号', { exact: true }).fill(data.studentNo);
  23 |     await this.page.getByLabel('姓名', { exact: true }).fill(data.name);
  24 |     await this.page.getByLabel('手机号', { exact: true }).fill(data.phone);
  25 |     await this.page.getByLabel('年龄', { exact: true }).fill(data.age ?? '20');
  26 |     await this.page.getByLabel('密码', { exact: true }).fill(data.password ?? '123456');
  27 |     await this.page.getByLabel('确认密码', { exact: true }).fill(data.confirmPassword ?? data.password ?? '123456');
  28 |     await this.page.getByRole('button', { name: '注册并登录' }).click();
  29 |   }
  30 | 
  31 |   async expectError(text: string) {
> 32 |     await expect(this.page.locator('#registerAlert')).toBeVisible();
     |                                                       ^ Error: expect(locator).toBeVisible() failed
  33 |     await expect(this.page.locator('#registerAlert')).toContainText(text);
  34 |   }
  35 | }
  36 | 
```