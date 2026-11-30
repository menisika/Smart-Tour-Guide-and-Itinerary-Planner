import { defaultClientConditions } from 'vite';
import { defineProject } from 'vitest/config';

/**
 * The console's components, rendered into a DOM. A style sheet is not read
 * here: what a component looks like is checked in a real browser
 * (`vitest.browser.config.ts`).
 */
export default defineProject({
  resolve: {
    conditions: ['@promenade/source', ...defaultClientConditions],
  },
  test: {
    name: 'console',
    root: import.meta.dirname,
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['src/**/*.browser.test.tsx'],
  },
});
