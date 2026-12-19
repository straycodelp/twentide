import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/{src,test}/**/*.test.ts', 'packs/*/{src,test}/**/*.test.ts'],
    environment: 'node',
    // Some tests load whole packs, which takes seconds while every file runs at once.
    testTimeout: 30_000,
  },
});
