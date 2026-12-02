import { fileURLToPath } from 'node:url';

import { defaultClientConditions, defaultServerConditions } from 'vite';
import { defineProject } from 'vitest/config';

/**
 * The Expo application under test is its web target: `react-native` is
 * `react-native-web`, as Metro resolves it for the browser, and a file with a
 * `.web` twin gives way to the twin. A test of screens asks for a DOM with
 * `// @vitest-environment jsdom`; the tests of the device's data layer run in
 * Node.js, against the SQLite built into it.
 */
/** `react-native-web`, with the names a library asks of `react-native` and the web does not have. */
const REACT_NATIVE = fileURLToPath(
  new URL('./test/react-native-for-libraries.js', import.meta.url),
);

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
    // The ES-module build of a library is the one with a web twin of each file.
    mainFields: ['browser', 'module', 'main'],
    extensions: ['.web.tsx', '.web.ts', '.tsx', '.ts', '.web.js', '.mjs', '.js', '.json'],
  },
  // A test without a DOM runs in Node.js, where Vite resolves as a server
  // does: it reads the workspace packages from their sources too, so that a
  // checkout that was never built can run it.
  ssr: {
    resolve: { conditions: ['@promenade/source', ...defaultServerConditions] },
  },
  oxc: {
    jsx: { runtime: 'automatic' },
  },
  test: {
    name: 'mobile',
    // A library for React Native is read through the same aliases as our own
    // code; left to Node.js, it would load its build for a phone.
    server: { deps: { inline: [/react-native-svg/] } },
    root: import.meta.dirname,
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['src/**/*.browser.test.tsx'],
    // A test that draws every component in every state and theme takes
    // seconds by itself; beside the suites that gate the planner it took more
    // than the default five.
    testTimeout: 60_000,
  },
});
