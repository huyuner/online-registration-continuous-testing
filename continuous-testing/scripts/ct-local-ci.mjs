import { spawnSync } from 'node:child_process';
import os from 'node:os';

const root = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
process.chdir(decodeURIComponent(root));

function run(cmd, args, env = {}) {
  const result = spawnSync(cmd, args, {
    cwd: process.cwd(),
    env: { ...process.env, ...env },
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return result.status ?? 1;
}

console.log('== Registration Continuous Testing - local CI simulation ==');
console.log(`time=${new Date().toISOString()} node=${process.version} os=${os.platform()} ${os.release()} cpus=${os.cpus().length}`);
console.log('remote=NOT_EXECUTED reason=no repository permission / not pushed; workflow=.github/workflows/quality.yml');

const rounds = [
  { variant: 'baseline', expected: 0 },
  { variant: 'seeded', expected: 1 },
  { variant: 'repaired', expected: 0 },
];
let ok = true;
for (const { variant, expected } of rounds) {
  console.log(`\n--- round=${variant} ---`);
  run(process.execPath, ['db/init.js', '--seed-only']);
  const status = run(process.execPath, ['continuous-testing/scripts/ct-verify.mjs'], { CT_VARIANT: variant });
  const matched = status === expected;
  if (!matched) ok = false;
  console.log(`ROUND ${variant}: exit=${status} expected=${expected} ${matched ? 'OK' : 'MISMATCH'}`);
}
console.log(`\nLOCAL_CI_RESULT=${ok ? 'PASS' : 'FAIL'} (seeded gate rejection is the expected quality-gate outcome)`);
process.exit(ok ? 0 : 1);
