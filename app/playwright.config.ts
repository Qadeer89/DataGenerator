import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  workers: 1,
  reporter: [['list']],
  webServer: { command: 'node scripts/serve.mjs', url: 'http://127.0.0.1:4321/generator/', reuseExistingServer: true, env: { PORT: '4321' } },
  use: { baseURL: 'http://127.0.0.1:4321', acceptDownloads: true },
  projects: [
    { name: 'chrome', use: { channel: 'chrome' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
  ],
});
