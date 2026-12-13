-- The ledger of runs of the Sources (S1.3-03; ADR-0030, point 10).
--
-- Every run of a Source over an area leaves one line: the Source with the
-- name and class of its licence, the area, how many records it fetched and
-- how many of them were added, altered or removed since the snapshot in force,
-- how many requests it sent and how many of them were throttled or failed,
-- the filtered snapshot it produced and the full copies its records were read
-- from — or, for a run that failed, why. Matching fills the columns of matched
-- and unmatched records from S1.3-04 on. A line is written once and never
-- changed; the snapshot in force for a Source and an area is that of its
-- last line that succeeded (`NFR-11`).
CREATE TABLE IF NOT EXISTS places.source_run (
  run_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id text NOT NULL,
  area_id text NOT NULL,
  licence text NOT NULL,
  licence_class text NOT NULL,
  state text NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL,
  records_fetched integer,
  records_added integer,
  records_altered integer,
  records_removed integer,
  records_matched integer,
  records_unmatched integer,
  requests_sent integer NOT NULL DEFAULT 0,
  requests_throttled integer NOT NULL DEFAULT 0,
  requests_failed integer NOT NULL DEFAULT 0,
  snapshot_id text REFERENCES places.source_snapshot (snapshot_id),
  full_copies text[] NOT NULL DEFAULT '{}',
  failure text,
  CONSTRAINT source_run_source_id_length CHECK (char_length(source_id) BETWEEN 1 AND 64),
  CONSTRAINT source_run_area_id_length CHECK (char_length(area_id) BETWEEN 1 AND 128),
  CONSTRAINT source_run_licence_length CHECK (char_length(licence) BETWEEN 1 AND 128),
  CONSTRAINT source_run_licence_class_known CHECK (licence_class IN ('open', 'restricted')),
  CONSTRAINT source_run_state_known CHECK (state IN ('succeeded', 'failed')),
  CONSTRAINT source_run_finished_after_start CHECK (finished_at >= started_at),
  CONSTRAINT source_run_succeeded_whole CHECK (
    (state = 'succeeded' AND snapshot_id IS NOT NULL AND failure IS NULL
      AND records_fetched IS NOT NULL AND records_added IS NOT NULL
      AND records_altered IS NOT NULL AND records_removed IS NOT NULL)
    OR (state = 'failed' AND snapshot_id IS NULL AND failure IS NOT NULL
      AND records_fetched IS NULL)
  ),
  CONSTRAINT source_run_counts_not_negative CHECK (
    coalesce(records_fetched, 0) >= 0 AND coalesce(records_added, 0) >= 0
    AND coalesce(records_altered, 0) >= 0 AND coalesce(records_removed, 0) >= 0
    AND coalesce(records_matched, 0) >= 0 AND coalesce(records_unmatched, 0) >= 0
    AND requests_sent >= 0 AND requests_throttled >= 0 AND requests_failed >= 0
  ),
  CONSTRAINT source_run_failure_length CHECK (failure IS NULL OR char_length(failure) <= 2048)
);

CREATE INDEX IF NOT EXISTS source_run_source_area_idx
  ON places.source_run (source_id, area_id, finished_at DESC, run_id DESC);

CREATE INDEX IF NOT EXISTS source_run_snapshot_idx ON places.source_run (snapshot_id);

-- Old snapshots are removed by a retention rule (ADR-0030, point 5): the
-- object leaves the private bucket and the record stays, marked, so that the
-- lines of the ledger and the observations that name it still read. A
-- snapshot that a city version, a city's inputs or a run in force names is
-- never removed.
ALTER TABLE places.source_snapshot ADD COLUMN IF NOT EXISTS removed_at timestamptz;
