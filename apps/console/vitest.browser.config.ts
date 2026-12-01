import { playwright } from '@vitest/browser-playwright';
import { defaultClientConditions } from 'vite';
import { defineProject } from 'vitest/config';

/**
 * The components page of the console in a real browser, for the automated
 * accessibility check (ADR-0007, point 6): with its style sheets, its faces
 * and the layout a browser computes. It runs in the Chrome of the machine,
 * headless; `CHROME_CHANNEL` names another channel that Playwright knows.
 */
export default defineProject({
  resolve: {
    conditions: ['@promenade/source', ...defaultClientConditions],
  },
  optimizeDeps: {
    include: ['axe-core', 'react', 'react-dom/client', 'react/jsx-dev-runtime'],
  },
  test: {
    name: 'console-browser',
    root: import.meta.dirname,
    include: ['src/**/*.browser.test.tsx'],
    testTimeout: 120_000,
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({
        launchOptions: { channel: process.env['CHROME_CHANNEL'] ?? 'chrome' },
      }),
      instances: [{ browser: 'chromium' }],
      viewport: { width: 1600, height: 1000 },
      // With a cold cache on a busy machine the page is not ready within the default minute.
      connectTimeout: 180_000,
      screenshotFailures: false,
    },
  },
});
