import { fileURLToPath } from 'node:url';

import { defaultClientConditions, defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * `pnpm test:journal` — the exactly-once suite against the API of the compose
 * environment (`src/exactly-once.suite.ts`). It is kept out of `pnpm test`,
 * which must pass with nothing running; there the suite runs against a
 * stand-in of the intake (`src/suite.test.ts`).
 */
const SOURCE_CONDITION = '@promenade/source';

export default defineConfig({
  resolve: { conditions: [SOURCE_CONDITION, ...defaultClientConditions] },
  ssr: { resolve: { conditions: [SOURCE_CONDITION, ...defaultServerConditions] } },
  test: {
    name: 'journal-suite',
    root: import.meta.dirname,
    include: ['src/**/*.suite.ts'],
    // Every temporary file of the run in one folder, removed when it ends.
    globalSetup: [fileURLToPath(new URL('../../vitest.temporary-folder.ts', import.meta.url))],
    // Two hundred scripts, with the API killed and started again in some.
    testTimeout: 45 * 60_000,
    hookTimeout: 180_000,
  },
});
