-- Freshness Checks (ADR-0031, point 15; ADR-0011, point 6; S1.3-07): a
-- scheduled look at whether the base is still true, as rows of a table —
-- what, how often, last run, next run, on or off. The hourly tick launches
-- every row that is on and due as the job `freshness-check <check>`; a
-- Curator may start one by hand. No Freshness Check has a schedule of its own.
--
-- `every_days` is the interval; `next_run_at` moves on by it when the check
-- is launched, so a check is never launched twice in one interval. A check
-- that failed is due again a day later, not a whole interval later.
CREATE TABLE IF NOT EXISTS places.freshness_check (
  check_id text PRIMARY KEY,
  every_days integer NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  next_run_at timestamptz NOT NULL,
  last_launched_at timestamptz,
  last_launch_id uuid,
  last_run_at timestamptz,
  last_outcome text,
  last_failure text,
  CONSTRAINT freshness_check_id_length CHECK (char_length(check_id) BETWEEN 1 AND 64),
  CONSTRAINT freshness_check_every_positive CHECK (every_days BETWEEN 1 AND 366),
  CONSTRAINT freshness_check_outcome_known CHECK (
    last_outcome IS NULL OR last_outcome IN ('succeeded', 'failed', 'launch-failed')
  ),
  CONSTRAINT freshness_check_failure_length CHECK (
    last_failure IS NULL OR char_length(last_failure) <= 2000
  )
);

-- The rows of ADR-0031, point 15, with its starting intervals: the map and
-- Wikidata weekly, the Sources of popularity monthly. The state heritage bank
-- comes with its connector (S1.4-02), the website with its check (S1.3-08).
-- Each is due at the first tick after it is added.
INSERT INTO places.freshness_check (check_id, every_days, next_run_at)
VALUES ('map', 7, now()), ('wikidata', 7, now()), ('popularity', 30, now())
ON CONFLICT (check_id) DO NOTHING;

-- Two origins that disagree on an attribute of a Place where no Curator looks
-- (ADR-0031, point 11): the current value stays, and the disagreement is
-- counted here for the freshness of the area (S1.4-09). A row stands while
-- the origin says its value; it goes once the origin agrees, or its value is
-- applied or proposed.
CREATE TABLE IF NOT EXISTS places.disagreement (
  place_id bigint NOT NULL REFERENCES places.place (place_id),
  attribute text NOT NULL,
  origin_key text NOT NULL,
  offered jsonb,
  first_seen_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  run_id bigint REFERENCES places.source_run (run_id),
  PRIMARY KEY (place_id, attribute, origin_key),
  CONSTRAINT disagreement_attribute_length CHECK (char_length(attribute) BETWEEN 1 AND 160),
  CONSTRAINT disagreement_origin_key_length CHECK (char_length(origin_key) BETWEEN 1 AND 160)
);

-- What a version of a city was built from, part by part (S1.3-07): a hash of
-- the inputs of each network and of the map. A build whose inputs of a part
-- are those of the version it follows reuses that part's files instead of
-- making them again — the map of a pinned build of the world map cannot be
-- cut again once its build is gone. `null` for a version built before.
ALTER TABLE places.city_version ADD COLUMN IF NOT EXISTS part_keys jsonb;

-- A version that nothing refers to any more and that is not the published
-- one is removed by the retention of versions: its files leave the buckets,
-- unless a kept version lists them, and its row stays, marked, so that what
-- names it still reads.
ALTER TABLE places.city_version ADD COLUMN IF NOT EXISTS removed_at timestamptz;
