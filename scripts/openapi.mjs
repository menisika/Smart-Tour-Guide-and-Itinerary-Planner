#!/usr/bin/env node
// @ts-check
/**
 * Writes the OpenAPI document of the API, generated from `packages/contracts`
 * (ADR-0025, point 2), or checks that the committed one is current:
 *
 *     node scripts/openapi.mjs           (pnpm openapi)       write it
 *     node scripts/openapi.mjs --check   (part of pnpm lint)  fail if it is out of date
 *
 * Node.js reads the TypeScript sources of `contracts` directly, so nothing has
 * to be built first.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { endpoints } from '../packages/contracts/src/index.ts';
import { buildOpenApiDocument } from '../packages/contracts/src/openapi.ts';

const target = fileURLToPath(new URL('../docs/api/openapi.json', import.meta.url));
const generated = `${JSON.stringify(buildOpenApiDocument(endpoints), null, 2)}\n`;

if (process.argv.includes('--check')) {
  let committed = '';
  try {
    committed = readFileSync(target, 'utf8');
  } catch {
    // Missing counts as out of date.
  }
  if (committed !== generated) {
    console.error(
      'docs/api/openapi.json is out of date with the schemas of packages/contracts. Run `pnpm openapi` and commit the result.',
    );
    process.exit(1);
  }
  console.log(
    `OpenAPI: docs/api/openapi.json matches the ${endpoints.length} endpoints of contracts.`,
  );
} else {
  writeFileSync(target, generated);
  console.log(`OpenAPI: wrote docs/api/openapi.json for ${endpoints.length} endpoints.`);
}
