import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');
process.chdir(root);

const reasons = [];
let tests = [];
let errors = [];
try {
  const report = JSON.parse(fs.readFileSync('continuous-testing/reports/results.json', 'utf8'));
  errors = report.errors ?? [];
  function visit(s) {
    for (const spec of s.specs ?? []) {
      for (const t of spec.tests ?? []) {
        tests.push({
          id: spec.title.match(/TC_[A-Z0-9_]+/)?.[0],
          title: spec.title,
          project: t.projectName,
          status: t.status,
          first: t.results?.[0]?.status,
          attempts: t.results?.length ?? 0,
        });
      }
    }
    for (const x of s.suites ?? []) visit(x);
  }
  for (const s of report.suites ?? []) visit(s);
} catch {
  reasons.push('缺少或无法读取本轮 JSON 结果');
}

const required = JSON.parse(fs.readFileSync('e2e/required-cases.json', 'utf8'));
const key = (x) => `${x.project}/${x.id}`;

for (const x of required) {
  const found = tests.filter((t) => t.project === x.project && t.id === x.id);
  if (found.length !== 1) reasons.push(`${x.project}/${x.id} 缺失或重复`);
}
if (new Set(required.map(key)).size !== required.length) reasons.push('必测清单存在重复项');
for (const t of tests) {
  if (!required.some((x) => key(x) === key(t))) reasons.push('用例未登记到必测清单：' + key(t));
}

const failed = tests.filter((t) => t.status === 'unexpected').length;
const skipped = tests.filter((t) => t.status === 'skipped').length;
const flaky = tests.filter((t) => t.status === 'flaky').length;
const firstPass = tests.filter((t) => t.first === 'passed').length;
if (!tests.length) reasons.push('没有测试结果');
if (tests.some((t) => t.status !== 'expected' || t.first !== 'passed' || t.attempts !== 1)) {
  reasons.push('存在失败、跳过、重试或非首次通过的用例');
}
if (errors.length) reasons.push('运行器存在全局错误');

const result = {
  pass: reasons.length === 0,
  scope: '自动化门禁，不代替人工缺陷与风险审核',
  total: tests.length,
  planned: required.length,
  required: required.length,
  firstPass,
  firstPassRate: required.length ? firstPass / required.length : null,
  failed,
  skipped,
  flaky,
  globalErrors: errors.length,
  reasons,
  tests,
};

fs.mkdirSync('continuous-testing/reports', { recursive: true });
fs.writeFileSync('continuous-testing/reports/quality-gate.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify({ ...result, tests: undefined }, null, 2));
process.exit(result.pass ? 0 : 1);
