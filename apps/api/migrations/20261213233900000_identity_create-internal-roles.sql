-- The internal roles (`ACC-7`; ADR-0019, point 6), granted per person in our
-- database. One person may hold several; a Moderator exists from S1 and has no
-- powers until S2. The database is authoritative: the API reads a person's
-- roles from here on every request to the console, and mirrors them into the
-- person's token only to shape what the console shows.
--
-- A grant is a row; taking a role away marks its row revoked and keeps it, so
-- that who held what, and when, can still be read. A person holds a role while
-- a row of it is not revoked, and at most one such row exists per person and
-- role.
--
-- `granted_by` and `revoked_by` name the person of the internal role who did
-- it, or are empty for the owner's one-off job that grants the first roles
-- (S1.3-05), which acts on no one's token.
CREATE TABLE IF NOT EXISTS identity.internal_role (
  grant_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  person_id text NOT NULL REFERENCES identity.person (person_id),
  role text NOT NULL,
  granted_by text,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_by text,
  revoked_at timestamptz,
  CONSTRAINT internal_role_known CHECK (role IN ('curator', 'moderator', 'administrator')),
  CONSTRAINT internal_role_granted_by_length CHECK (
    granted_by IS NULL OR char_length(granted_by) BETWEEN 1 AND 128
  ),
  CONSTRAINT internal_role_revoked_by_length CHECK (
    revoked_by IS NULL OR char_length(revoked_by) BETWEEN 1 AND 128
  ),
  CONSTRAINT internal_role_revoked_after_granted CHECK (
    revoked_at IS NULL OR revoked_at >= granted_at
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS internal_role_held_idx
  ON identity.internal_role (person_id, role)
  WHERE revoked_at IS NULL;
