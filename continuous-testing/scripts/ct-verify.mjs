import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');
process.chdir(root);

const rawVariant = process.env.CT_VARIANT;
const variant = rawVariant === 'seeded' ? 'seeded' : rawVariant === 'repaired' ? 'repaired' : 'baseline';
const reports = 'continuous-testing/reports';
const e2e = path.join(root, 'e2e');
fs.mkdirSync(reports, { recursive: true });
for (const file of ['results.json', 'quality-gate.json', 'unit.log', 'typecheck.log', 'playwright.log']) {
  const p = path.join(reports, file);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

function writeLog(name, result) {
  fs.writeFileSync(path.join(reports, name), `${result.stdout ?? ''}${result.stderr ?? ''}`, 'utf8');
}

const started = new Date().toISOString();
const unit = spawnSync('npm', ['run', 'test:unit'], { shell: true, encoding: 'utf8' });
writeLog('unit.log', unit);
const unitPass = unit.status === 0;

const tsc = spawnSync(process.execPath, [path.join(e2e, 'node_modules/typescript/bin/tsc'), '--noEmit'], {
  cwd: e2e,
  encoding: 'utf8',
});
writeLog('typecheck.log', tsc);
const tscPass = tsc.status === 0;

const playwright = spawnSync(
  process.execPath,
  [
    path.join(e2e, 'node_modules/@playwright/test/cli.js'),
    'test',
    'tests/10-continuous.spec.ts',
    'tests/11-localization.spec.ts',
    '--project=chromium',
  ],
  {
    cwd: e2e,
    encoding: 'utf8',
    env: { ...process.env, CT_MODE: '1', CT_VARIANT: variant },
  },
);
writeLog('playwright.log', playwright);

const resultsPath = path.join(e2e, 'test-results/results.json');
if (fs.existsSync(resultsPath)) {
  fs.copyFileSync(resultsPath, path.join(reports, 'results.json'));
}

const gate = spawnSync(process.execPath, ['continuous-testing/scripts/ct-gate.mjs'], { encoding: 'utf8' });
console.log(gate.stdout ?? '');
if (gate.stderr) console.error(gate.stderr);

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
const sourceFiles = [
  'lib/validators.js',
  'lib/format.js',
  'server.js',
  'public/app.js',
  'public/register.html',
  'public/course.html',
  'public/localization.html',
];
const hashes = {};
for (const file of sourceFiles) hashes[file] = sha256(file);

fs.writeFileSync(path.join(reports, 'run-info.json'), JSON.stringify({
  started,
  node: process.version,
  os: `${os.platform()} ${os.release()}`,
  variant,
  unitPass,
  typecheckPass: tscPass,
  playwrightExit: playwright.status,
  gateExit: gate.status,
  workers: 1,
  retries: 0,
  requiredCases: JSON.parse(fs.readFileSync('e2e/required-cases.json', 'utf8')).length,
  sourceSha256: hashes,
}, null, 2));

const pass = unitPass && tscPass && playwright.status === 0 && gate.status === 0;
console.log(JSON.stringify({ variant, unitPass, typecheckPass: tscPass, playwrightExit: playwright.status, gateExit: gate.status, pass }, null, 2));
process.exit(pass ? 0 : 1);
