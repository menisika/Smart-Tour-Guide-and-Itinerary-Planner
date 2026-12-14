-- What a change record says (S1.3-04; ADR-0031, points 1–7; `PLC-12`,
-- `PLC-13`). The table exists since the Place tables with its identifier
-- alone, because every attribute of a Place refers to it; these are its
-- columns. No row was written before them, and every one is nullable or has a
-- default, so the image that is still running is unaffected.
--
-- A record is only ever added. What it says — its Place, subject, origin and
-- evidence — never changes; only its state moves on, once, from `proposed`,
-- with when and by whom. The code of the places module is the one writer and
-- keeps to that (`internal/changes`).
--
-- `subject` is the change as `changeSubjectSchema` of `packages/contracts`
-- writes it: an attribute from one value to another, or a Place created,
-- closed, reopened, merged or split, or an attribute confirmed. `attribute`
-- repeats the attribute it changes or confirms, so that the records of one
-- attribute are found by an index; `null` for the other subjects.
--
-- `origin` and `evidence` are `changeOriginSchema` and `changeEvidenceSchema`:
-- a Source with its record and revision or date, a Freshness Check with the
-- address, time, hash and fragment it read, a Correction by its identifier
-- alone — no text and no author —, a Curator with an optional note.
-- `origin_key` names the origin as one text — `source:<Source>`, `curator`,
-- `correction`, `freshness-check:<check>`, `derived:<rule>`, `preparation` —
-- so that "the last value this origin said of this attribute" is one lookup
-- (ADR-0031, point 6).
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS place_id bigint REFERENCES places.place (place_id);
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS subject_kind text CHECK (
  subject_kind IN ('attribute', 'created', 'closed', 'reopened', 'merged', 'split', 'confirmed')
);
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS attribute text CHECK (
  char_length(attribute) BETWEEN 1 AND 160
);
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS subject jsonb;
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS origin jsonb;
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS origin_key text CHECK (
  char_length(origin_key) BETWEEN 1 AND 160
);
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS evidence jsonb;
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS state text CHECK (
  state IN ('proposed', 'applied', 'accepted', 'rejected', 'superseded')
);
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS decided_at timestamptz;
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS decided_by text CHECK (
  char_length(decided_by) BETWEEN 1 AND 128
);
-- The record this one undoes: undoing is a new record that restores the value before it (point 5).
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS undoes bigint REFERENCES places.change_record (change_record_id);
-- The newer record of the same origin, or the Curator's own value, that superseded a proposal.
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS superseded_by bigint REFERENCES places.change_record (change_record_id);
-- The run of a Source that wrote it: Proposed Changes are grouped by Place and by run (point 13).
ALTER TABLE places.change_record ADD COLUMN IF NOT EXISTS run_id bigint REFERENCES places.source_run (run_id);

CREATE INDEX IF NOT EXISTS change_record_place_idx
  ON places.change_record (place_id, change_record_id);

CREATE INDEX IF NOT EXISTS change_record_attribute_origin_idx
  ON places.change_record (place_id, attribute, origin_key, change_record_id);

CREATE INDEX IF NOT EXISTS change_record_proposed_idx
  ON places.change_record (place_id, change_record_id)
  WHERE state = 'proposed';

CREATE INDEX IF NOT EXISTS change_record_run_idx ON places.change_record (run_id);
