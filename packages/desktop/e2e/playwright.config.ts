import { defineConfig } from '@playwright/test';
import type { DmScreens } from './app.ts';

/** What belongs to the program on a PC: its files, its starts and its window. */
const PROGRAM_ONLY = ['lifecycle', 'menus', 'move', 'resize', 'restore', 'service', 'transfer', 'update', 'upgrade'].map((name) => `**/${name}.spec.ts`);

// One Electron program per test: they share nothing, and a window per test would race for the screen.
export default defineConfig<{ screens: DmScreens }>({
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: './.out',
  workers: 1,
  retries: process.env['CI'] ? 1 : 0,
  timeout: 60_000,
  reporter: [['list']],
  projects: [
    { name: 'program', testIgnore: '**/web.spec.ts' },
    { name: 'browser', testIgnore: PROGRAM_ONLY, use: { screens: 'browser' } },
    { name: 'phone', testIgnore: PROGRAM_ONLY, use: { screens: 'phone' } },
  ],
});
