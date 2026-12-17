import { defineConfig } from '@playwright/test';

// One Electron program per test: they share nothing, and a window per test would race for the screen.
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: './.out',
  workers: 1,
  retries: process.env['CI'] ? 1 : 0,
  timeout: 60_000,
  reporter: [['list']],
});
