-- The schema of the identity module, and the one record it keeps of a person
-- (ADR-0019, points 1 and 2; S1.1-07).
--
-- A row appears at the first action the server must remember — a saved Route,
-- a Correction, an answer to an Invitation — and never when a page is opened
-- or a Route is merely asked for: `ensurePerson` of the module writes it in
-- the unit of work of that action.
--
-- The identifier is the one Firebase Authentication gave the user, anonymous
-- or not, and it never changes: registration upgrades the user in place.
-- Whether the person is registered is recorded here and not inferred from
-- Firebase. Nothing else personal is kept in this table.
CREATE SCHEMA IF NOT EXISTS identity;

CREATE TABLE IF NOT EXISTS identity.person (
  person_id text PRIMARY KEY,
  registered boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT person_id_length CHECK (char_length(person_id) BETWEEN 1 AND 128)
);
