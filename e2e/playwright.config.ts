import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:3000';
const ctMode = process.env.CT_MODE === '1';
const ctVariant = process.env.CT_VARIANT === 'seeded' ? 'seeded' : 'baseline';
const serverEnv = Object.fromEntries(
  Object.entries(process.env).filter(([, value]) => value !== undefined),
) as Record<string, string>;

export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: ctMode ? 0 : (process.env.CI ? 2 : 0),
  timeout: 60_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  expect: { timeout: 8_000 },
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: process.env.BASE_URL ? undefined : {
    command: 'node server.js',
    cwd: '..',
    url: `${baseURL}/api/health`,
    reuseExistingServer: ctMode ? false : !process.env.CI,
    env: { ...serverEnv, CT_VARIANT: ctVariant },
    timeout: 30_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
