// Page tests: each page in jsdom. CI runs them on each PR (D220); by hand:
//   npx vitest run --config vitest.pages.config.ts
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom', // a fake browser DOM for React to render into
    include: ['src/**/*.test.tsx'],
    setupFiles: ['./vitest.pages.setup.ts'],
    // Not Vitest's 5 s: a busy machine passes it with nothing wrong (WB-84).
    testTimeout: 20_000,
    expect: { poll: { timeout: 5_000 } }, // as in the setup file
  },
});
