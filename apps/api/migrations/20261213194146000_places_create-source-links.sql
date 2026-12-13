-- Which record of which Source is which Place (S1.3-04; ADR-0030, points 1,
-- 7, 13), kept between runs: a Place's identifier is ours and never moves
-- with a Source, so a record that is renamed, moved or deleted keeps the Place
-- it was linked to.
--
-- `linked_by` says how the link was made: the Place was `created` from the
-- record; a Place loaded from a seed was `adopted` by it; an `explicit` link of
-- the map to a Wikidata item whose class fits the kind; a match by `position`
-- and name above the strict threshold; a `repeat` of another record of the
-- same Source that is linked; a Curator's decision (`curator`). `score` is the
-- score of a match, per mille. `gone_since` is when a run of the Source
-- first did not give the record, while it stays gone — the status rules of
-- S1.3-07 read it; a run that gives it again clears it.
CREATE TABLE IF NOT EXISTS places.source_link (
  source_id text NOT NULL,
  record_id text NOT NULL,
  place_id bigint NOT NULL REFERENCES places.place (place_id),
  linked_by text NOT NULL,
  score integer,
  linked_at timestamptz NOT NULL DEFAULT now(),
  run_id bigint REFERENCES places.source_run (run_id),
  gone_since timestamptz,
  PRIMARY KEY (source_id, record_id),
  CONSTRAINT source_link_source_id_length CHECK (char_length(source_id) BETWEEN 1 AND 64),
  CONSTRAINT source_link_record_id_length CHECK (char_length(record_id) BETWEEN 1 AND 256),
  CONSTRAINT source_link_linked_by_known CHECK (
    linked_by IN ('created', 'adopted', 'explicit', 'position-and-name', 'repeat', 'curator')
  ),
  CONSTRAINT source_link_score_per_mille CHECK (score IS NULL OR score BETWEEN 0 AND 1000)
);

CREATE INDEX IF NOT EXISTS source_link_place_idx ON places.source_link (place_id);

-- The queue of doubtful matches (ADR-0030, point 7): a record and a Place
-- whose score lies between the two thresholds, in an area opened to a
-- Curator. Elsewhere such a record stays unmatched and is not queued. A pair
-- a Curator rejected is remembered, so that it is not queued again; one he
-- accepted is a link `curator`. `evidence` is what the Curator decides on:
-- the names of both, the distance, the kind and the classes.
CREATE TABLE IF NOT EXISTS places.doubtful_match (
  source_id text NOT NULL,
  record_id text NOT NULL,
  place_id bigint NOT NULL REFERENCES places.place (place_id),
  area_id text NOT NULL REFERENCES places.area (area_id),
  score integer NOT NULL,
  evidence jsonb NOT NULL,
  state text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  run_id bigint REFERENCES places.source_run (run_id),
  decided_at timestamptz,
  decided_by text,
  PRIMARY KEY (source_id, record_id, place_id),
  CONSTRAINT doubtful_match_score_per_mille CHECK (score BETWEEN 0 AND 1000),
  CONSTRAINT doubtful_match_state_known CHECK (state IN ('open', 'accepted', 'rejected')),
  CONSTRAINT doubtful_match_decided_by_length CHECK (
    decided_by IS NULL OR char_length(decided_by) BETWEEN 1 AND 128
  )
);

CREATE INDEX IF NOT EXISTS doubtful_match_open_idx
  ON places.doubtful_match (area_id, score DESC)
  WHERE state = 'open';

-- A Place that was merged into another, or removed, keeps its row and its
-- identifier, with a marker that says what became of it, so that an old
-- identifier still resolves (ADR-0030, point 2): to the Place it was merged
-- into, or to nothing. Merges and splits are the Curator's (S1.3-05); a job
-- never merges, splits or removes a Place.
ALTER TABLE places.place ADD COLUMN IF NOT EXISTS merged_into_place_id bigint REFERENCES places.place (place_id);
ALTER TABLE places.place ADD COLUMN IF NOT EXISTS removed_at timestamptz;

-- Where the tags of a Place came from, as every other attribute has it
-- (ADR-0031, point 4): the tags are what the map writes of the Place, kept
-- current by change records like the rest.
ALTER TABLE places.place ADD COLUMN IF NOT EXISTS tags_set_by bigint REFERENCES places.change_record (change_record_id);
ALTER TABLE places.place ADD COLUMN IF NOT EXISTS tags_confirmed_by bigint REFERENCES places.change_record (change_record_id);
