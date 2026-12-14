-- The schema of the notifications module and its outbox (ADR-0020, points 1,
-- 4 and 5; S1.3-08).
--
-- An intent to notify is a row written in the transaction of the change that
-- causes it, so a change that is rolled back notifies nobody. It is delivered
-- through the `Notifier` port right after that transaction commits, and, when
-- its channel failed or it is due later, by the hourly tick.
--
-- `kind` is one of `notificationKinds` of `packages/contracts`; `recipient`
-- and `payload` are the intent's, by the schema of its kind — what happened
-- and where to look, never a position and never another person's text.
-- `due_at` is when it may be sent; `attempts`, `last_attempt_at` and
-- `last_failure` say what became of the sendings that failed. `claimed_until`
-- is set while one process sends it, so that a tick and a request, or two
-- ticks, never send it twice; a claim left by a process that died expires.
-- `delivered_at` is set once the channel took it; `abandoned_at` once it has
-- failed so often that it is no longer tried.
CREATE SCHEMA IF NOT EXISTS notifications;

CREATE TABLE IF NOT EXISTS notifications.outbox (
  notification_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL,
  recipient jsonb NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  due_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  last_attempt_at timestamptz,
  last_failure text,
  claimed_until timestamptz,
  delivered_at timestamptz,
  abandoned_at timestamptz,
  CONSTRAINT outbox_kind_length CHECK (char_length(kind) BETWEEN 1 AND 64),
  CONSTRAINT outbox_attempts_counted CHECK (attempts >= 0),
  CONSTRAINT outbox_failure_length CHECK (
    last_failure IS NULL OR char_length(last_failure) BETWEEN 1 AND 2000
  ),
  CONSTRAINT outbox_ends_once CHECK (delivered_at IS NULL OR abandoned_at IS NULL)
);

-- What the hourly tick and a request look for: the entries not yet delivered, by when they are due.
CREATE INDEX IF NOT EXISTS outbox_waiting_idx
  ON notifications.outbox (due_at, notification_id)
  WHERE delivered_at IS NULL AND abandoned_at IS NULL;
