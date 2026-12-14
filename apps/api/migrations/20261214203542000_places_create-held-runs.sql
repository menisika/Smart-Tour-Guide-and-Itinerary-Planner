-- Runs held for a Curator (ADR-0031, point 12; S1.3-08): a run of the
-- gathering that would have closed more Places than the set limit, or changed
-- more than the set share of the Places of an area, applies nothing. Its row
-- here says what it would have done; the alert to the Administrators is an
-- intent of the notification outbox, written in the same transaction. The
-- limits are data (`apps/api/data/run-limits.json`).
--
-- `region_id` is the country the run read, `read` which of its Sources it
-- read (`all`, `map`, `wikidata`) and `check_id` the Freshness Check that ran
-- it, `null` for a gathering started by hand. `source_run_ids` are the lines
-- of the ledger of the run. `state` is `held` while nothing of it is applied,
-- `releasing` once a Curator released it and its job applies it,
-- `released` when it was applied, `discarded` by a Curator, `superseded` by
-- a later run over the same country, which carries what its Sources say now.
--
-- `closures` and `area_changed` count what the run would have written as a
-- change — applied or proposed — of the Places that were in the base before
-- it; `area_places` is how many Places the area held then, and
-- `area_per_mille` the share. `would` holds the counts by sort the console
-- draws: closures, kinds, moves, hours, names, other, created.
CREATE TABLE IF NOT EXISTS places.held_run (
  held_run_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  region_id text NOT NULL REFERENCES places.region (region_id),
  check_id text,
  read text NOT NULL,
  source_run_ids bigint[] NOT NULL DEFAULT '{}',
  state text NOT NULL DEFAULT 'held',
  held_at timestamptz NOT NULL,
  decided_at timestamptz,
  decided_by text,
  released_at timestamptz,
  closures integer NOT NULL,
  closure_limit integer NOT NULL,
  area_id text REFERENCES places.area (area_id),
  area_places integer,
  area_changed integer,
  area_per_mille integer,
  share_limit_per_mille integer NOT NULL,
  share_minimum_places integer NOT NULL,
  over_closures boolean NOT NULL,
  over_share boolean NOT NULL,
  would jsonb NOT NULL,
  notification_id text,
  CONSTRAINT held_run_check_id_length CHECK (
    check_id IS NULL OR char_length(check_id) BETWEEN 1 AND 64
  ),
  CONSTRAINT held_run_read_known CHECK (read IN ('all', 'map', 'wikidata')),
  CONSTRAINT held_run_state_known CHECK (
    state IN ('held', 'releasing', 'released', 'discarded', 'superseded')
  ),
  CONSTRAINT held_run_decided_whole CHECK (
    (state IN ('held', 'superseded')) OR (decided_at IS NOT NULL)
  ),
  CONSTRAINT held_run_decided_by_length CHECK (
    decided_by IS NULL OR char_length(decided_by) BETWEEN 1 AND 128
  ),
  CONSTRAINT held_run_counts_not_negative CHECK (
    closures >= 0 AND closure_limit >= 0 AND share_limit_per_mille BETWEEN 0 AND 1000
    AND share_minimum_places >= 0
    AND coalesce(area_places, 0) >= 0 AND coalesce(area_changed, 0) >= 0
    AND coalesce(area_per_mille, 0) BETWEEN 0 AND 1000
  ),
  CONSTRAINT held_run_area_whole CHECK (
    (area_id IS NULL AND area_places IS NULL AND area_changed IS NULL AND area_per_mille IS NULL)
    OR (area_id IS NOT NULL AND area_places IS NOT NULL AND area_changed IS NOT NULL
        AND area_per_mille IS NOT NULL)
  ),
  CONSTRAINT held_run_over_something CHECK (over_closures OR over_share)
);

CREATE INDEX IF NOT EXISTS held_run_region_idx
  ON places.held_run (region_id, held_run_id DESC);

CREATE INDEX IF NOT EXISTS held_run_state_idx ON places.held_run (state, held_run_id DESC);
