import type { JobLaunch } from '../../ports/job-launcher/index.ts';

/**
 * Durable workflows (ADR-0012, points 1–4, 7, 8; ADR-0003, point 2): what a
 * module defines and starts, and nothing of the library beneath. A workflow
 * is a fixed sequence of named steps; each step's result is stored, so that a
 * worker killed in the middle and started again continues after the last
 * step that completed. The API enqueues a workflow under an identifier and
 * starts the worker through the `JobLauncher` port; the worker drains the
 * queues and exits. Nothing polls while there is no work.
 */

/** What a workflow takes as input and a step returns: JSON, which the library stores. */
export type WorkflowJson =
  | null
  | boolean
  | number
  | string
  | readonly WorkflowJson[]
  | { readonly [key: string]: WorkflowJson };

/** The steps of one execution of a workflow. */
export interface WorkflowSteps {
  /**
   * Runs one step once. On a restart a step that completed is not run
   * again: its stored result is returned. Names are unique within an
   * execution and stable across restarts — the same input gives the same
   * names in the same order. A step must be idempotent towards the outside
   * (ADR-0012, point 8): what it writes, it writes so that writing it twice
   * changes nothing.
   */
  run<Result extends WorkflowJson>(name: string, work: () => Promise<Result>): Promise<Result>;
}

/** A durable workflow a module defines, registered with the {@link WorkflowRegistry} when the module starts. */
export interface WorkflowDefinition {
  /** The module that owns it: `places`. Its queue is the module's. */
  readonly module: string;
  /** Its name within the module: `website-check`. */
  readonly workflow: string;
  /** The body: a fixed sequence of `steps.run` calls. It throws to fail the execution. */
  run(input: WorkflowJson, steps: WorkflowSteps): Promise<void>;
}

/** One workflow to start. */
export interface WorkflowStart {
  readonly module: string;
  readonly workflow: string;
  /**
   * What makes two starts one (ADR-0012, point 2): a start with an
   * identifier that was enqueued before — waiting, running or done — is that
   * execution, and enqueues nothing.
   */
  readonly workflowId: string;
  readonly input: WorkflowJson;
}

/** What a start gave. */
export interface WorkflowsStarted {
  /** The identifiers of the executions, in the order of the starts. */
  readonly workflowIds: readonly string[];
  /** The worker's launch, through the `JobLauncher` port. */
  readonly launch: JobLaunch;
}

/**
 * Enqueues workflows and starts the worker (ADR-0012, point 3). The caller
 * holds no connection to the queue after it returns: the client it enqueues
 * through is opened for the call and closed before it resolves.
 */
export interface WorkflowStarter {
  enqueueAndStart(starts: readonly WorkflowStart[]): Promise<WorkflowsStarted>;
}
export const WORKFLOW_STARTER = Symbol('WorkflowStarter');
