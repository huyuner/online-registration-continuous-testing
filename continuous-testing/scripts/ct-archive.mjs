import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');
process.chdir(root);

const name = process.argv[2];
if (!name || !/^[a-zA-Z0-9_-]+$/.test(name)) {
  throw new Error('用法：node continuous-testing/scripts/ct-archive.mjs baseline|seeded|repaired');
}
const dest = `continuous-testing/evidence/runs/${name}`;
if (fs.existsSync(dest)) throw new Error(`归档已存在：${dest}，请使用新名称避免覆盖`);
fs.mkdirSync(dest, { recursive: true });

const copies = [
  ['continuous-testing/reports', 'reports'],
  ['e2e/test-results', 'test-results'],
  ['e2e/playwright-report', 'playwright-report'],
];
for (const [src, target] of copies) {
  if (fs.existsSync(src)) fs.cpSync(src, path.join(dest, target), { recursive: true });
}

const sources = [
  'lib/validators.js',
  'lib/format.js',
  'server.js',
  'public/app.js',
  'public/register.html',
  'public/course.html',
  'public/localization.html',
  'e2e/tests/10-continuous.spec.ts',
  'e2e/tests/11-localization.spec.ts',
  'e2e/pages/EnrollmentPage.ts',
  'e2e/pages/RegistrationPage.ts',
  'e2e/pages/LocalizationPage.ts',
  'e2e/required-cases.json',
  'e2e/data/ct-validation.json',
];
fs.mkdirSync(path.join(dest, 'source'), { recursive: true });
for (const file of sources) {
  if (fs.existsSync(file)) {
    const target = path.join(dest, 'source', file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(file, target);
  }
}

const infoPath = path.join(dest, 'reports/run-info.json');
if (fs.existsSync(infoPath)) {
  const info = JSON.parse(fs.readFileSync(infoPath, 'utf8'));
  fs.writeFileSync(path.join(dest, 'variant.txt'), `${info.variant}\n`, 'utf8');
}
console.log(`已归档 ${dest}`);
