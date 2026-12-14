import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Where the integration tests find the spatial extension of DuckDB: the
 * folder the configuration names when it is set, otherwise DuckDB's own, so
 * that the extension is fetched once per machine and not at every run — the
 * temporary files of a run are removed when it ends (`vitest.temporary-folder.ts`).
 */
export const duckdbExtensionDir =
  process.env['DUCKDB_EXTENSION_DIR'] ?? join(homedir(), '.duckdb', 'extensions');
