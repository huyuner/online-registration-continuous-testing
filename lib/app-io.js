'use strict';

/**
 * 应用层 I/O 计数器（V2.2.0）。
 *
 * 网络：统计本进程 HTTP 服务的 socket 收发字节（请求进入 + 响应输出）。
 * 磁盘：统计应用主动读取的静态资源字节；业务数据写入 MySQL，属于数据库层，
 *       不在 Node 进程磁盘计数内，报告需明确这一边界。
 *
 * 每次 snapshot() 返回自上次采样以来的增量与字节/秒速率，供 /api/perf/metrics 使用。
 */

const totals = {
  netRx: 0,
  netTx: 0,
  diskRead: 0,
  diskWrite: 0
};

let last = { ...totals };
let lastAt = process.hrtime.bigint();

function recordNetwork(rxBytes, txBytes) {
  totals.netRx += Math.max(0, Number(rxBytes) || 0);
  totals.netTx += Math.max(0, Number(txBytes) || 0);
}

function recordDiskRead(bytes) {
  totals.diskRead += Math.max(0, Number(bytes) || 0);
}

function recordDiskWrite(bytes) {
  totals.diskWrite += Math.max(0, Number(bytes) || 0);
}

function snapshot() {
  const now = process.hrtime.bigint();
  const elapsedMs = Math.max(1, Number(now - lastAt) / 1e6);
  const delta = {
    netRx: totals.netRx - last.netRx,
    netTx: totals.netTx - last.netTx,
    diskRead: totals.diskRead - last.diskRead,
    diskWrite: totals.diskWrite - last.diskWrite
  };
  const rates = {};
  for (const key of Object.keys(delta)) {
    rates[key] = Number((delta[key] / elapsedMs * 1000).toFixed(2));
  }
  last = { ...totals };
  lastAt = now;
  return {
    totals: { ...totals },
    delta,
    rates,
    unit: 'bytes'
  };
}

module.exports = {
  recordNetwork,
  recordDiskRead,
  recordDiskWrite,
  snapshot
};
