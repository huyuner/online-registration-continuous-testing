#!/usr/bin/env node
'use strict';

/**
 * 并发报名用例（TC_CONC_01）独立测试程序
 * ------------------------------------------------------------------
 * 场景：S202 班次容量 30、已报 29（剩 1 个名额），学生 A 与学生 B 同时提交报名。
 * 预期：恰好 1 人成功（201），另 1 人被拒绝（409 CLASS_FULL）；
 *       最终 booked = 30、报名记录 = 30、剩余 0、无重复记录。
 *
 * 特点：
 *   · 真实链路：HTTP 接口 -> Node 服务 -> MySQL 事务 + 行锁，不使用任何模拟数据
 *   · 可重复：每轮开始前调用管理端 /api/admin/reset 把班次恢复到 29/30
 *   · 零依赖：只用 Node 内置模块（fetch / child_process），不装任何包
 *   · 不改动被测项目：只调用其接口，不写它的任何文件
 *
 * 用法：
 *   node 并发报名测试.js                 单轮
 *   node 并发报名测试.js --rounds 5      连续 5 轮，每轮自动重置
 *   node 并发报名测试.js --no-reset      不重置，直接跑（用于演示重复报名）
 *   node 并发报名测试.js --url http://127.0.0.1:3000   使用已启动的服务
 *   node 并发报名测试.js --class S202    指定班次（默认 S202）
 *
 * 退出码：0 = 全部断言通过；1 = 存在失败断言。
 *
 * 集成说明：本文件来自组员编写的“并发测试”文件夹，合并进本项目时只调整了
 * PROJECT_DIR（改为项目根目录），测试步骤、断言和输出保持不变。
 */

const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

// ------------------------------------------------------------------ 参数
function parseArgs(argv) {
  const opt = {
    url: 'http://127.0.0.1:3000',
    rounds: 1,
    reset: true,
    classCode: 'S202',
    userA: 'student001',
    userB: 'student002',
    autoStart: true,
    port: 3111,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url') opt.url = argv[++i].replace(/\/+$/, '');
    else if (a === '--rounds') opt.rounds = Math.max(1, Number(argv[++i]) || 1);
    else if (a === '--class') opt.classCode = argv[++i];
    else if (a === '--userA') opt.userA = argv[++i];
    else if (a === '--userB') opt.userB = argv[++i];
    else if (a === '--port') opt.port = Number(argv[++i]) || 3111;
    else if (a === '--no-reset') opt.reset = false;
    else if (a === '--no-start') opt.autoStart = false;
    else if (a === '--help' || a === '-h') { printUsage(); process.exit(0); }
  }
  return opt;
}

function printUsage() {
  console.log(`
并发报名用例（TC_CONC_01）测试程序

  node 并发报名测试.js [选项]

  --rounds N     连续跑 N 轮（默认 1），每轮自动重置班次状态
  --no-reset     不重置，直接提交（第二轮起会命中 DUPLICATE）
  --class CODE   班次编码（默认 S202）
  --userA NO     学生 A 学号（默认 student001）
  --userB NO     学生 B 学号（默认 student002）
  --url URL      服务地址（默认 http://127.0.0.1:3000）
  --no-start     服务未启动时不自动拉起
  --port N       自动拉起时使用的端口（默认 3111）
`);
}

const OPT = parseArgs(process.argv);

// ------------------------------------------------------------------ 常量
const ADMIN = { studentNo: 'admin', password: 'admin123' };
const PASSWORD = '123456';
const PROJECT_DIR = path.resolve(__dirname, '..', '..');

// ------------------------------------------------------------------ 工具
const C = {
  reset: '\x1b[0m', dim: '\x1b[2m', bold: '\x1b[1m',
  red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m',
  blue: '\x1b[36m', gray: '\x1b[90m',
};
const c = (s, k) => `${C[k]}${s}${C.reset}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (s, n) => {
  const w = [...String(s)].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
  return String(s) + ' '.repeat(Math.max(0, n - w));
};

/** 发一个 JSON 请求，返回 { status, body, cookie } */
async function httpJson(method, urlPath, { body, cookie } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(OPT.url + urlPath, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  let setCookie = '';
  if (typeof res.headers.getSetCookie === 'function') {
    const list = res.headers.getSetCookie();
    if (list && list.length) setCookie = list[0];
  }
  if (!setCookie) setCookie = res.headers.get('set-cookie') || '';
  const m = /([^=;]+=[^;]*)/.exec(setCookie);
  return { status: res.status, body: json, cookie: m ? m[1] : '' };
}

async function login(studentNo, password) {
  const r = await httpJson('POST', '/api/auth/login', { body: { studentNo, password } });
  if (r.status !== 200) {
    throw new Error(`登录失败 ${studentNo}：HTTP ${r.status} ${r.body && r.body.message ? r.body.message : ''}`);
  }
  return { cookie: r.cookie, user: r.body.user };
}

// ------------------------------------------------------------------ 服务管理
let childServer = null;

async function health() {
  try {
    const r = await httpJson('GET', '/api/health');
    return r.status === 200 && r.body && r.body.database === 'connected';
  } catch { return false; }
}

async function ensureServer() {
  if (await health()) {
    console.log(c(`[服务] 已连接 ${OPT.url}`, 'green'));
    return;
  }
  if (!OPT.autoStart) throw new Error(`服务 ${OPT.url} 不可用，且未开启自动启动`);
  if (!fs.existsSync(path.join(PROJECT_DIR, 'server.js'))) {
    throw new Error(`找不到被测项目：${PROJECT_DIR}`);
  }
  OPT.url = `http://127.0.0.1:${OPT.port}`;
  console.log(c(`[服务] 未检测到运行中的服务，正在启动 server.js（端口 ${OPT.port}）…`, 'yellow'));
  childServer = spawn(process.execPath, ['server.js'], {
    cwd: PROJECT_DIR,
    env: { ...process.env, PORT: String(OPT.port) },
    stdio: 'ignore',
  });
  childServer.on('exit', (code) => {
    if (code !== 0 && code !== null) console.log(c(`[服务] 子进程退出，code=${code}`, 'red'));
  });
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    if (await health()) {
      console.log(c(`[服务] 启动成功 ${OPT.url}`, 'green'));
      return;
    }
  }
  throw new Error('服务启动超时（10 秒内未通过健康检查），请确认 MySQL 已启动');
}

function stopServer() {
  if (childServer && !childServer.killed) {
    try { childServer.kill(); } catch { /* ignore */ }
    childServer = null;
  }
}

// ------------------------------------------------------------------ 单轮执行
async function runRound(round, ctx) {
  const { adminCookie, a, b } = ctx;
  const t0 = Date.now();
  const mark = () => Date.now() - t0;

  console.log('');
  console.log(c(`═══ 第 ${round} 轮 ═══`, 'bold'));

  // ---- 1. 重置到 29/30 ----
  let resetInfo = null;
  if (OPT.reset) {
    const r = await httpJson('POST', '/api/admin/reset', {
      cookie: adminCookie,
      body: { classCode: OPT.classCode, mode: 'normal' },
    });
    if (r.status !== 200) throw new Error(`重置失败：HTTP ${r.status} ${JSON.stringify(r.body)}`);
    resetInfo = r.body;
    console.log(`  ${c('①', 'blue')} 重置班次 ${c(resetInfo.classCode, 'bold')} -> `
      + `${resetInfo.booked}/${resetInfo.capacity}（剩余 ${resetInfo.remaining}）  ${c(`+${mark()}ms`, 'gray')}`);
  } else {
    console.log(`  ${c('①', 'blue')} 跳过重置（--no-reset）`);
  }

  const classId = resetInfo ? resetInfo.classId : await findClassId(adminCookie);

  // ---- 2. 报名前状态 ----
  const before = await httpJson('GET', `/api/classes/${classId}/eligibility`, { cookie: a.cookie });
  const bClass = before.body.class;
  console.log(`  ${c('②', 'blue')} 报名前：booked=${c(bClass.booked, 'bold')} / capacity=${bClass.capacity}`
    + `，剩余 ${c(bClass.remaining, bClass.remaining > 0 ? 'green' : 'red')}`
    + `，A 可报名=${before.body.eligibility.eligible ? '是' : '否(' + before.body.eligibility.code + ')'}  ${c(`+${mark()}ms`, 'gray')}`);

  // ---- 3. 两人同时提交 ----
  const startAt = Date.now() + 80;   // 对齐起跑线，确保真正并发
  const fire = async (who, sess, phone, age) => {
    const wait = startAt - Date.now();
    if (wait > 0) await sleep(wait);
    const t = Date.now();
    const r = await httpJson('POST', '/api/enrollments', {
      cookie: sess.cookie,
      body: { classId, phone, age },
    });
    return {
      who,
      studentNo: sess.user.studentNo,
      name: sess.user.name,
      status: r.status,
      code: (r.body && (r.body.code || (r.body.success ? 'OK' : 'UNKNOWN'))) || 'UNKNOWN',
      message: (r.body && r.body.message) || '',
      regNo: (r.body && r.body.regNo) || '',
      booked: r.body && r.body.booked,
      remaining: r.body && r.body.remaining,
      cost: Date.now() - t,
      at: t - t0,
    };
  };

  const results = await Promise.all([
    fire('A', a, a.user.phone, a.user.age),
    fire('B', b, b.user.phone, b.user.age),
  ]);
  console.log(`  ${c('③', 'blue')} 两人同时提交报名  ${c(`+${mark()}ms`, 'gray')}`);
  for (const r of results) {
    const ok = r.status === 201;
    console.log(`      ${ok ? c('✔', 'green') : c('✘', 'red')} ${r.studentNo}(${r.name})  `
      + `HTTP ${c(r.status, ok ? 'green' : 'red')}  ${c(r.code, ok ? 'green' : 'yellow')}`
      + `  ${r.cost}ms${r.regNo ? '  ' + r.regNo : ''}`
      + `${r.message ? c('  ' + r.message, 'gray') : ''}`);
  }

  // ---- 4. 数据库核对 ----
  const db = await httpJson('GET', '/api/admin/db-status', { cookie: adminCookie });
  const row = db.body.classes.find((x) => x.id === classId);
  console.log(`  ${c('④', 'blue')} 数据库核对：booked=${c(row.booked, 'bold')}  `
    + `报名记录=${c(row.records, 'bold')}  剩余=${c(row.remaining, row.remaining >= 0 ? 'green' : 'red')}  `
    + `重复记录=${db.body.duplicates.length}  ${c(`+${mark()}ms`, 'gray')}`);

  // ---- 5. 断言 ----
  const ok201 = results.filter((r) => r.status === 201).length;
  const ok409 = results.filter((r) => r.status === 409 && r.code === 'CLASS_FULL').length;
  const checks = [
    ['恰好 1 人报名成功（201）', ok201 === 1, `实际 ${ok201}`],
    ['恰好 1 人被拒绝且业务码为 CLASS_FULL', ok409 === 1,
      `实际 ${results.filter((r) => r.status === 409).map((r) => r.code).join(',') || '无'}`],
    ['最终 booked 等于容量 30', row.booked === row.capacity, `booked=${row.booked} capacity=${row.capacity}`],
    ['报名记录数与 booked 一致', row.records === row.booked, `records=${row.records} booked=${row.booked}`],
    ['剩余名额为 0（未超卖）', row.remaining === 0, `remaining=${row.remaining}`],
    ['无重复用户/手机号记录', db.body.duplicates.length === 0, `${db.body.duplicates.length} 条`],
    ['六表一致性判定通过', db.body.consistent === true, `consistent=${db.body.consistent}`],
  ];
  let allPass = true;
  console.log('');
  for (const [name, pass, detail] of checks) {
    if (!pass) allPass = false;
    console.log(`  ${pass ? c('PASS', 'green') : c('FAIL', 'red')}  ${pad(name, 40)} ${c(detail, 'gray')}`);
  }
  console.log('');
  console.log(`  本轮结论：${allPass ? c('通过', 'green') : c('不通过', 'red')}`
    + `　耗时 ${Date.now() - t0}ms`);

  return { allPass, results, row };
}

async function findClassId(adminCookie) {
  const r = await httpJson('GET', '/api/admin/classes', { cookie: adminCookie });
  const list = (r.body && r.body.classes) || [];
  const hit = list.find((x) => x.class_code === OPT.classCode);
  if (!hit) throw new Error(`找不到班次 ${OPT.classCode}`);
  return hit.id;
}

// ------------------------------------------------------------------ 主流程
(async function main() {
  console.log('');
  console.log(c('┌────────────────────────────────────────────────────────────┐', 'blue'));
  console.log(c('│  并发报名用例 TC_CONC_01 · 两人抢最后 1 个名额              │', 'blue'));
  console.log(c('└────────────────────────────────────────────────────────────┘', 'blue'));
  console.log(`  被测班次：${OPT.classCode}　学生 A：${OPT.userA}　学生 B：${OPT.userB}`
    + `　轮次：${OPT.rounds}　重置：${OPT.reset ? '是' : '否'}`);

  let exitCode = 0;
  try {
    await ensureServer();

    const admin = await login(ADMIN.studentNo, ADMIN.password);
    const a = await login(OPT.userA, PASSWORD);
    const b = await login(OPT.userB, PASSWORD);
    console.log(c(`[账号] admin / ${OPT.userA} / ${OPT.userB} 登录成功`, 'green'));

    const ctx = { adminCookie: admin.cookie, a, b };
    const summary = [];
    for (let i = 1; i <= OPT.rounds; i++) {
      const r = await runRound(i, ctx);
      summary.push(r.allPass);
      if (!r.allPass) exitCode = 1;
      if (i < OPT.rounds) await sleep(300);
    }

    if (OPT.rounds > 1) {
      const passN = summary.filter(Boolean).length;
      console.log('');
      console.log(c(`多轮汇总：${passN}/${OPT.rounds} 轮通过`, passN === OPT.rounds ? 'green' : 'red'));
    }
    console.log('');
    console.log(exitCode === 0
      ? c('结果：全部断言通过 —— 并发报名未出现超卖，行锁生效。', 'green')
      : c('结果：存在失败断言，请检查服务端事务与行锁实现。', 'red'));
    console.log('');
  } catch (err) {
    exitCode = 1;
    console.log('');
    console.log(c('执行失败：' + err.message, 'red'));
    console.log('');
  } finally {
    stopServer();
    process.exit(exitCode);
  }
})();
