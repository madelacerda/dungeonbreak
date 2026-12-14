import { defineConfig } from '@playwright/test';

const CLIENT_PORT = process.env.E2E_CLIENT_PORT ?? '3201';
const SERVER_PORT = process.env.E2E_SERVER_PORT ?? '2601';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${CLIENT_PORT}`,
    // Uses the locally installed Google Chrome so no browser download is needed. Set E2E_CHANNEL= to use Playwright's Chromium.
    channel: process.env.E2E_CHANNEL ?? 'chrome',
    viewport: { width: 1280, height: 760 },
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] },
  },
  webServer: {
    command: 'node scripts/dev.mjs',
    url: `http://localhost:${CLIENT_PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { CLIENT_PORT, SERVER_PORT, DB_FILE: ':memory:', DEV_BYPASS_LOCK: '1' },
  },
});
