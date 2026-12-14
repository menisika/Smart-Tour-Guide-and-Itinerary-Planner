-- The hourly tick and the launches of the worker and the batch jobs
-- (ADR-0024, rules 2 and 3; ADR-0003, points 2 and 3; S1.3-07). They belong to
-- the platform layer of the API, so they lie in schema `platform`.

-- One row per hour that had its tick, keyed by the start of the hour in UTC.
-- The tick claims its hour before it does anything, so a call repeated or
-- late in the same hour does nothing a second time.
CREATE TABLE IF NOT EXISTS platform.hourly_tick (
  hour_start timestamptz PRIMARY KEY,
  ticked_at timestamptz NOT NULL
);

-- A task registered with the tick at an interval (hourly, daily, weekly,
-- monthly): when it was last dispatched — run in the tick's request, or its
-- job launched — and the last failure to dispatch it. A task is due again
-- once its period has turned since it was last dispatched; a failure leaves
-- it due, so the next tick tries again.
CREATE TABLE IF NOT EXISTS platform.scheduled_task (
  task_id text PRIMARY KEY,
  last_dispatched_at timestamptz,
  last_launch_id uuid,
  last_failure_at timestamptz,
  last_failure text,
  CONSTRAINT scheduled_task_id_length CHECK (char_length(task_id) BETWEEN 1 AND 256),
  CONSTRAINT scheduled_task_failure_length CHECK (
    last_failure IS NULL OR char_length(last_failure) <= 2000
  )
);

-- Every launch of the worker or of a job, under the key two starts are told
-- to be one by: a start with a key that a launch within the window holds
-- launches nothing (`IdempotentJobLauncher`). The execution records its own
-- start and end here, under the launch it finds in its environment; the API
-- never waits for it (ADR-0024, rule 2).
CREATE TABLE IF NOT EXISTS platform.job_launch (
  launch_id uuid PRIMARY KEY,
  idempotency_key text NOT NULL,
  target jsonb NOT NULL,
  state text NOT NULL DEFAULT 'requested',
  requested_at timestamptz NOT NULL,
  started_at timestamptz,
  finished_at timestamptz,
  exit_code integer,
  failure text,
  CONSTRAINT job_launch_key_length CHECK (char_length(idempotency_key) BETWEEN 1 AND 256),
  CONSTRAINT job_launch_state_known CHECK (
    state IN ('requested', 'launch-failed', 'started', 'succeeded', 'failed')
  ),
  CONSTRAINT job_launch_exit_code_byte CHECK (exit_code IS NULL OR exit_code BETWEEN 0 AND 255),
  CONSTRAINT job_launch_failure_length CHECK (failure IS NULL OR char_length(failure) <= 2000)
);

CREATE INDEX IF NOT EXISTS job_launch_key_idx
  ON platform.job_launch (idempotency_key, requested_at DESC);
