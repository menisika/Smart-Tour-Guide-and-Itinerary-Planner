-- The audit log (`ACC-8`; ADR-0019, point 7): every action taken with an
-- internal role — who, what, when, on what, with the before and after of the
-- fields it changed where they are small — written in the transaction of the
-- change it describes. It is append-only: a row is inserted and never updated
-- or deleted.
--
-- `actor_kind` says who acted: a `person` holding an internal role, named by
-- `actor_person_id`, or the owner's one-off `job` that grants the first roles,
-- named by `actor_job`. `action` is one of `auditActions` of
-- `packages/contracts`; `entity_type` and `entity_id` say what it was done
-- to. `changes` holds, by field, `{ "before": …, "after": … }`.
CREATE TABLE IF NOT EXISTS identity.audit_entry (
  audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor_kind text NOT NULL,
  actor_person_id text,
  actor_job text,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  changes jsonb,
  CONSTRAINT audit_entry_actor_known CHECK (
    (actor_kind = 'person' AND actor_person_id IS NOT NULL AND actor_job IS NULL)
    OR (actor_kind = 'job' AND actor_job IS NOT NULL AND actor_person_id IS NULL)
  ),
  CONSTRAINT audit_entry_actor_person_length CHECK (
    actor_person_id IS NULL OR char_length(actor_person_id) BETWEEN 1 AND 128
  ),
  CONSTRAINT audit_entry_actor_job_length CHECK (
    actor_job IS NULL OR char_length(actor_job) BETWEEN 1 AND 64
  ),
  CONSTRAINT audit_entry_action_length CHECK (char_length(action) BETWEEN 1 AND 64),
  CONSTRAINT audit_entry_entity_type_length CHECK (char_length(entity_type) BETWEEN 1 AND 32),
  CONSTRAINT audit_entry_entity_id_length CHECK (char_length(entity_id) BETWEEN 1 AND 128)
);

CREATE INDEX IF NOT EXISTS audit_entry_entity_idx
  ON identity.audit_entry (entity_type, entity_id, audit_id);

CREATE INDEX IF NOT EXISTS audit_entry_actor_idx
  ON identity.audit_entry (actor_person_id, audit_id);

-- Append-only, for every role that can reach the table. The application's
-- role is given no right to change or remove a row; and because the role of
-- the local environment is the owner and a superuser, whom grants do not bind,
-- a trigger refuses an update, a delete and a truncate whoever sends them.
REVOKE UPDATE, DELETE, TRUNCATE ON identity.audit_entry FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON identity.audit_entry FROM CURRENT_USER;

CREATE OR REPLACE FUNCTION identity.refuse_audit_change() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  RAISE EXCEPTION 'The audit log is append-only: % of identity.audit_entry is refused.', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE OR REPLACE TRIGGER audit_entry_append_only
  BEFORE UPDATE OR DELETE ON identity.audit_entry
  FOR EACH ROW EXECUTE FUNCTION identity.refuse_audit_change();

CREATE OR REPLACE TRIGGER audit_entry_never_truncated
  BEFORE TRUNCATE ON identity.audit_entry
  FOR EACH STATEMENT EXECUTE FUNCTION identity.refuse_audit_change();
