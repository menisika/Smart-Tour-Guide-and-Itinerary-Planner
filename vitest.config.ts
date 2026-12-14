import { fileURLToPath } from 'node:url';

import { defaultClientConditions, defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * One `pnpm test` for the whole workspace.
 *
 * Workspace packages are resolved to their TypeScript sources through the
 * `@promenade/source` export condition, so no build is needed before testing.
 */
const SOURCE_CONDITION = '@promenade/source';

export default defineConfig({
  resolve: {
    conditions: [SOURCE_CONDITION, ...defaultClientConditions],
  },
  ssr: {
    resolve: {
      conditions: [SOURCE_CONDITION, ...defaultServerConditions],
    },
  },
  test: {
    // Every temporary file of the run in one folder, removed when it ends.
    globalSetup: [fileURLToPath(new URL('./vitest.temporary-folder.ts', import.meta.url))],
    projects: [
      {
        extends: true,
        test: {
          name: 'packages',
          include: ['packages/*/src/**/*.test.ts'],
          // Property tests of the planner, the verifier and the contract run a
          // thousand cases each; beside the other projects on a busy machine
          // the default five seconds are not enough, and a hang still fails.
          testTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'tools',
          include: ['tools/*/src/**/*.test.{ts,js}'],
          // The architecture tests start ESLint and dependency-cruiser, and the
          // suites that gate the planner plan thousands of problems: beside the
          // other projects on a busy machine one of them takes a minute. The
          // same holds for the set-up of a file, which runs dependency-cruiser
          // over the fixture of violations once for all its tests.
          testTimeout: 180_000,
          hookTimeout: 180_000,
        },
      },
      // The Expo application: its screens are rendered as the web renders them.
      'apps/mobile/vitest.config.mts',
      // The components page in a real browser, for the accessibility check.
      'apps/mobile/vitest.browser.config.mts',
      // The console: its components in a DOM, and its components page in a real browser.
      'apps/console/vitest.config.ts',
      'apps/console/vitest.browser.config.ts',
      // The API needs a transformer that emits decorator metadata for NestJS.
      'apps/api/vitest.config.ts',
    ],
  },
});
