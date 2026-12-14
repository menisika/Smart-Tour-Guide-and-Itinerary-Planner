import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Every temporary file a test run makes lies in one folder of its own,
 * removed when the run ends, failed or not: the temporary files of the
 * machine may be its memory, and the suites make thousands of folders —
 * copies of extracts, caches of snapshots, databases of devices, fonts.
 *
 * A global setup of Vitest runs in the main process before any worker is
 * started, so the folder it names in `TMPDIR` is the one `os.tmpdir()`
 * answers in every worker, and in every process a test starts — a phone of
 * the journal suite, the engine of the parity check, a browser.
 *
 * Named in the configurations of `pnpm test`, `pnpm test:integration` and
 * `pnpm test:journal`.
 */
export default function temporaryFolder(): () => void {
  const before = process.env['TMPDIR'];
  const folder = mkdtempSync(join(tmpdir(), 'promenade-test-run-'));
  process.env['TMPDIR'] = folder;
  return () => {
    rmSync(folder, { recursive: true, force: true });
    if (before === undefined) delete process.env['TMPDIR'];
    else process.env['TMPDIR'] = before;
  };
}
