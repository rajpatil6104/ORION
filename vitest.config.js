import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['server/tests/**/*.test.js'],
    testTimeout: 120000,
    hookTimeout: 120000,
  },
});
