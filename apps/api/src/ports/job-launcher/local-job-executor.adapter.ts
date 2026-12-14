import { spawn } from 'node:child_process';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  commandOf,
  type JobExecution,
  type JobExecutor,
  JobLaunchError,
  LAUNCH_ID_VARIABLE,
} from './job-launcher.port.ts';

/** What the local executor runs: an executable and the entry point it is given. */
export interface LocalCommand {
  readonly executable: string;
  /** The file the executable runs, before the target's own arguments. */
  readonly entryPoint: string;
}

/**
 * The entry point of this build — `dist/entrypoint.js` in the image —, run
 * by the Node.js that runs the API.
 */
export function thisEntryPoint(): LocalCommand {
  const extension = extname(fileURLToPath(import.meta.url));
  return {
    executable: process.execPath,
    entryPoint: fileURLToPath(new URL(`../../entrypoint${extension}`, import.meta.url)),
  };
}

/**
 * The executor of the local environment (S1.3-07): a child process of the
 * API's own container that runs the same image's entry point — `worker`, or
 * `job <name> [args]` — with the API's environment and the launch in
 * `PROMENADE_LAUNCH_ID`. The child is detached and let go once it has
 * started: the API never waits for it (ADR-0024, rule 2), it outlives the
 * request that started it, and it records its own end. Its output goes where
 * the API's goes, to the container's log.
 *
 * Why not a container of its own: starting one needs the container engine's
 * socket inside the API's container, which would hand the API every project
 * of the machine. A child process runs the same build artefact, the
 * `NFR-33` the local environment promises, with nothing more opened.
 */
export class LocalJobExecutor implements JobExecutor {
  constructor(private readonly command: LocalCommand = thisEntryPoint()) {}

  execute(execution: JobExecution): Promise<void> {
    return new Promise((resolve, reject) => {
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(
          this.command.executable,
          [this.command.entryPoint, ...commandOf(execution.target)],
          {
            detached: true,
            stdio: ['ignore', 'inherit', 'inherit'],
            env: { ...process.env, [LAUNCH_ID_VARIABLE]: execution.launchId },
          },
        );
      } catch (error) {
        reject(new JobLaunchError(`The process could not be started: ${messageOf(error)}`));
        return;
      }
      child.once('error', (error) => {
        reject(new JobLaunchError(`The process could not be started: ${error.message}`));
      });
      child.once('spawn', () => {
        // A child that fails later is its own to record; it must not bring the API down.
        child.on('error', () => undefined);
        // Let go: the API's event loop does not wait for the child, nor does its request.
        child.unref();
        resolve();
      });
    });
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
