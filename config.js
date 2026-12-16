'use strict';

/**
 * 全局配置。
 * 数据库默认使用专用应用账号 reg_app，避免在项目中保存 root 凭据。
 * 可通过环境变量覆盖，便于组员在不同机器上运行。
 */
module.exports = {
  port: Number(process.env.PORT || 3000),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'reg_app',
    password: process.env.DB_PASSWORD || 'RegApp_2026',
    database: process.env.DB_NAME || 'online_registration',
    charset: 'utf8mb4',
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_POOL_SIZE || 10),
    queueLimit: 0,
    dateStrings: true
  },
  session: {
    cookieName: 'reg_session',
    // 实验环境固定密钥；生产环境应从环境变量注入并定期轮换。
    secret: process.env.SESSION_SECRET || 'online-registration-lab-2026-secret',
    ttlSeconds: 8 * 60 * 60
  },
  /**
   * 性能实验接口（/api/perf/*）。
   * 默认关闭，必须显式 PERF_MODE=1 才启用；接口只接受本机回环地址，
   * 避免实验用的重置/直报接口被误暴露到真实环境。
   */
  perf: {
    enabled: process.env.PERF_MODE === '1',
    maxCapacity: 100000,
    courseCode: 'PERF101',
    classCode: 'PERF101-01',
    // 优化对照开关：1 时回到“每次报名查询 MAX(报名号序号)”的 V2.2.0 基线实现。
    legacySequence: process.env.PERF_LEGACY_SEQUENCE === '1'
  },
  /**
   * 第十四至十六讲持续测试实验开关。
   * baseline/repaired 使用正确规则；seeded 仅用于教学植入两处缺陷：
   * 姓名最短 1 字符、手机号第二位放宽为任意数字。
   */
  ct: {
    variant: process.env.CT_VARIANT === 'seeded' ? 'seeded' : 'baseline'
  },
  version: '2.3.0'
};
