import { fileURLToPath } from 'node:url';

import { playwright } from '@vitest/browser-playwright';
import { defaultClientConditions } from 'vite';
import { defineProject } from 'vitest/config';

/**
 * The components page in a real browser (ADR-0007, point 6): the automated
 * accessibility check needs the layout and the colours a browser computes,
 * which a DOM without a renderer does not have. It runs in the Chrome of the
 * machine, headless; nothing is downloaded. `CHROME_CHANNEL` names another
 * channel that Playwright knows (`chrome-beta`, `msedge`, `chromium`).
 */
/** `react-native-web`, with the names a library asks of `react-native` and the web does not have. */
const REACT_NATIVE = fileURLToPath(
  new URL('./test/react-native-for-libraries.js', import.meta.url),
);
const WEB_FIRST = ['.web.tsx', '.web.ts', '.tsx', '.ts', '.web.js', '.mjs', '.js', '.json'];

export default defineProject({
  resolve: {
    alias: [
      { find: /^react-native$/, replacement: REACT_NATIVE },
      {
        find: '@react-native/assets-registry/registry',
        replacement: fileURLToPath(new URL('./test/assets-registry.js', import.meta.url)),
      },
    ],
    conditions: ['@promenade/source', ...defaultClientConditions],
    extensions: WEB_FIRST,
  },
  oxc: {
    jsx: { runtime: 'automatic' },
  },
  define: {
    __DEV__: 'true',
    'process.env.EXPO_OS': '"web"',
  },
  optimizeDeps: {
    include: ['react-native-web', 'react-native-svg', 'axe-core', 'react', 'react-dom/client'],
    // A library for React Native keeps its web build in files with a `.web`
    // twin, as Metro expects; the bundler of dependencies is told the same.
    rolldownOptions: {
      resolve: {
        extensions: WEB_FIRST,
      },
    },
  },
  test: {
    name: 'mobile-browser',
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
      viewport: { width: 1280, height: 900 },
      screenshotFailures: false,
    },
  },
});
