-- The schema of the journal module, and the one number it keeps per stream of
-- a device: the high-water mark of ADR-0017, point 2 (S1.2-01).
--
-- A device numbers the entries of each stream 1, 2, 3… The intake applies the
-- entries above the mark in order, in the transaction that advances it, and
-- ignores anything at or below it: sending again is always safe, and the
-- server keeps one number per stream instead of a growing set of identifiers.
--
-- The mark belongs to a person as well as to a device and a stream. The device
-- chooses its own identifier, so two persons could present the same one; and a
-- person who signs in on a device another person used starts there from
-- nothing. `person_id` is the identifier of the token — a Guest's stays the
-- same when the Guest registers (ADR-0019, point 2) — and no foreign key
-- reaches into the schema of the identity module (ADR-0003, point 5).
CREATE SCHEMA IF NOT EXISTS journal;

CREATE TABLE IF NOT EXISTS journal.stream_mark (
  person_id text NOT NULL,
  device_id uuid NOT NULL,
  stream text NOT NULL,
  -- The sequence number of the last entry of the stream applied; 0 before any.
  applied_through bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (person_id, device_id, stream),
  CONSTRAINT stream_mark_person_id_length CHECK (char_length(person_id) BETWEEN 1 AND 128),
  CONSTRAINT stream_mark_stream_length CHECK (char_length(stream) BETWEEN 1 AND 128),
  CONSTRAINT stream_mark_applied_through_not_negative CHECK (applied_through >= 0)
);
