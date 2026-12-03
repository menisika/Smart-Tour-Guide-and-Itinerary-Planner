-- The popularity of a Place as a composite of Sources (ADR-0015, point 7, as
-- amended on 3 December 2026; `NFR-39`; S1.1-10).
--
-- `places.popularity_config` is the configuration, as versioned rows: which
-- Sources are on, their weights and what each covers, the values of the
-- significance markers, the prior `p0`, `k` and `s`. A row is written once and
-- never changed; a change is a new row, and the one in force is marked. The
-- shape of `settings` is the code's (`internal/popularity`), checked when it
-- is read.
CREATE TABLE IF NOT EXISTS places.popularity_config (
  config_id text PRIMARY KEY,
  settings jsonb NOT NULL,
  in_force boolean NOT NULL DEFAULT false,
  -- Why this row was written: the calibration it came from, or "starting values".
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT popularity_config_id_length CHECK (char_length(config_id) BETWEEN 1 AND 128)
);

CREATE UNIQUE INDEX IF NOT EXISTS popularity_config_one_in_force_idx
  ON places.popularity_config (in_force)
  WHERE in_force;

-- What an open Source says of a Place: one row per Source, Place and period.
-- `found` is false for a Place the Source covers and was looked for in, and
-- does not have — which counts as least popular — while a Place with no row
-- is unknown to the Source and counts as nothing. `record` is the Source's
-- own identifier of what was matched (a Wikidata item, a listing); `match`
-- says how (`link` through an identifier the base holds, `tag`, `name`), and
-- `match_score` how sure a match by name and distance is.
CREATE TABLE IF NOT EXISTS places.popularity_observation (
  source_id text NOT NULL,
  place_id bigint NOT NULL REFERENCES places.place (place_id),
  period text NOT NULL,
  found boolean NOT NULL,
  value double precision,
  record text,
  match text NOT NULL,
  match_score real,
  snapshot_id text REFERENCES places.source_snapshot (snapshot_id),
  licence_class text NOT NULL DEFAULT 'open',
  observed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_id, place_id, period),
  CONSTRAINT popularity_observation_source_id_length CHECK (char_length(source_id) BETWEEN 1 AND 64),
  CONSTRAINT popularity_observation_period_length CHECK (char_length(period) BETWEEN 1 AND 32),
  CONSTRAINT popularity_observation_value_when_found CHECK (found = (value IS NOT NULL)),
  CONSTRAINT popularity_observation_match_known CHECK (match IN ('link', 'tag', 'name')),
  CONSTRAINT popularity_observation_match_score_range CHECK (
    match_score IS NULL OR match_score BETWEEN 0 AND 1
  ),
  CONSTRAINT popularity_observation_is_open CHECK (licence_class = 'open')
);

CREATE INDEX IF NOT EXISTS popularity_observation_place_idx
  ON places.popularity_observation (place_id);

-- The same for a restricted Source, kept apart so that the data of a Source
-- is removed Source by Source and never mixes with the open base (ADR-0015,
-- point 7; ADR-0011, point 13).
CREATE TABLE IF NOT EXISTS places.restricted_popularity_observation (
  source_id text NOT NULL,
  place_id bigint NOT NULL REFERENCES places.place (place_id),
  period text NOT NULL,
  found boolean NOT NULL,
  value double precision,
  record text,
  match text NOT NULL,
  match_score real,
  snapshot_id text REFERENCES places.source_snapshot (snapshot_id),
  licence_class text NOT NULL DEFAULT 'restricted',
  observed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_id, place_id, period),
  CONSTRAINT restricted_popularity_observation_source_id_length CHECK (
    char_length(source_id) BETWEEN 1 AND 64
  ),
  CONSTRAINT restricted_popularity_observation_period_length CHECK (
    char_length(period) BETWEEN 1 AND 32
  ),
  CONSTRAINT restricted_popularity_observation_value_when_found CHECK (found = (value IS NOT NULL)),
  CONSTRAINT restricted_popularity_observation_match_known CHECK (match IN ('link', 'tag', 'name')),
  CONSTRAINT restricted_popularity_observation_match_score_range CHECK (
    match_score IS NULL OR match_score BETWEEN 0 AND 1
  ),
  CONSTRAINT restricted_popularity_observation_is_restricted CHECK (licence_class = 'restricted')
);

CREATE INDEX IF NOT EXISTS restricted_popularity_observation_place_idx
  ON places.restricted_popularity_observation (place_id);

-- One composition of the values of a city under one configuration: which
-- Sources took part, each with the snapshot it read and whether it was fresh
-- or kept from an earlier run because it failed (`NFR-11`), and whether a
-- restricted Source was among them. The city build reads the latest finished
-- run of a city.
CREATE TABLE IF NOT EXISTS places.popularity_run (
  run_id uuid PRIMARY KEY,
  city_id text NOT NULL REFERENCES places.city (city_id),
  config_id text NOT NULL REFERENCES places.popularity_config (config_id),
  sources jsonb NOT NULL,
  restricted boolean NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS popularity_run_city_idx
  ON places.popularity_run (city_id, finished_at DESC);

-- The value of each Place in a run, an integer from 0 to 10 000, with the
-- part of each Source in it (`parts`: the percentile it gave, its weight,
-- whether it was a marker), and the attention and significance it was joined
-- from.
CREATE TABLE IF NOT EXISTS places.place_popularity (
  run_id uuid NOT NULL REFERENCES places.popularity_run (run_id),
  place_id bigint NOT NULL REFERENCES places.place (place_id),
  value integer NOT NULL,
  attention real NOT NULL,
  significance real NOT NULL,
  parts jsonb NOT NULL,
  PRIMARY KEY (run_id, place_id),
  CONSTRAINT place_popularity_value_range CHECK (value BETWEEN 0 AND 10000),
  CONSTRAINT place_popularity_attention_range CHECK (attention BETWEEN 0 AND 1),
  CONSTRAINT place_popularity_significance_range CHECK (significance BETWEEN 0 AND 1)
);

CREATE INDEX IF NOT EXISTS place_popularity_place_idx ON places.place_popularity (place_id);
