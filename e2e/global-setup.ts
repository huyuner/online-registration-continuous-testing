import { execFileSync } from 'node:child_process';
import path from 'node:path';

/**
 * 每次运行前把 11.5 的演示数据重置为固定基线：
 * 8 门课程、12 个班次、3 个演示学生、30 个预置学员、98 条历史报名。
 *
 * 只有本机地址才重置，避免误清远端测试环境。
 */
export default async function globalSetup() {
  const baseURL = process.env.BASE_URL;
  if (baseURL && !/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(baseURL)) {
    return;
  }

  const projectRoot = path.resolve(__dirname, '..');
  execFileSync(process.execPath, ['db/init.js', '--seed-only'], {
    cwd: projectRoot,
    stdio: 'inherit',
  });
}
