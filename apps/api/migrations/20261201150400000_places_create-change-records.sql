-- The identity of a change record (ADR-0031, point 1), and nothing else of it
-- yet.
--
-- Every attribute of a Place refers to two change records — the one that set
-- it and the one that last confirmed it (ADR-0031, point 4; `PLC-1`) — and a
-- foreign key can only be declared inside the CREATE TABLE of the table that
-- holds it (ADR-0026: nothing is tightened in place). So the table those keys
-- point at exists from the first release of the Place tables. What a record
-- says — its subject, origin, evidence, time and state — is added by the
-- migration that brings change records to life.
CREATE TABLE IF NOT EXISTS places.change_record (
  change_record_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY
);
