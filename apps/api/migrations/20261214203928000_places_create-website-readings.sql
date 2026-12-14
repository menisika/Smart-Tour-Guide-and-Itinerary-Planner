-- The website Freshness Check (ADR-0031, points 3, 17, 19; S1.3-08): what it
-- read on the website of a Place, one row per Place and run. No copy of the
-- page is kept (`NFR-17`): only the address, the time, the hash of what was
-- read, the hours its schema.org markup gave and the one fragment around a
-- time range a person reads.
--
-- `outcome` is how the reading went: `read` — the page names the Place or
-- its street; `not-evidence` — it names neither, and the address is proposed
-- for removal; `refused` — the robots file or the server refused the client,
-- and the website is not read again before the next quarter; `gone` — the
-- website no longer exists, and the Place goes to the list of Places to
-- check in person, its status unchanged; `failed` — no answer this time,
-- nothing changes. `why` and `status` say more of a refusal or a failure.
--
-- `state` is what is left for a Curator: `open` — a fragment with no markup,
-- for the Curator to enter the hours it shows or dismiss it; `entered`,
-- `dismissed` — the Curator answered it, `decided_by` and `decided_at` say
-- who and when; `settled` — nothing waits: a confirmation or a Proposed
-- Change was written (`record_id`), or there was nothing to read.
CREATE TABLE IF NOT EXISTS places.website_reading (
  reading_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_key text NOT NULL,
  place_id bigint NOT NULL REFERENCES places.place (place_id),
  address text NOT NULL,
  checked_at timestamptz NOT NULL,
  outcome text NOT NULL,
  why text,
  status integer,
  sha256 text,
  fragment text,
  markup_hours text,
  names_place boolean,
  state text NOT NULL,
  record_id bigint REFERENCES places.change_record (change_record_id),
  decided_at timestamptz,
  decided_by text,
  CONSTRAINT website_reading_once_a_run UNIQUE (run_key, place_id),
  CONSTRAINT website_reading_run_key_length CHECK (char_length(run_key) BETWEEN 1 AND 128),
  CONSTRAINT website_reading_address_length CHECK (char_length(address) BETWEEN 1 AND 2048),
  CONSTRAINT website_reading_outcome_known CHECK (
    outcome IN ('read', 'not-evidence', 'refused', 'gone', 'failed')
  ),
  CONSTRAINT website_reading_why_length CHECK (why IS NULL OR char_length(why) <= 64),
  CONSTRAINT website_reading_sha256_form CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT website_reading_fragment_length CHECK (
    fragment IS NULL OR char_length(fragment) <= 2000
  ),
  CONSTRAINT website_reading_markup_length CHECK (
    markup_hours IS NULL OR char_length(markup_hours) <= 2048
  ),
  CONSTRAINT website_reading_state_known CHECK (
    state IN ('open', 'entered', 'dismissed', 'settled')
  ),
  CONSTRAINT website_reading_decided_by_length CHECK (
    decided_by IS NULL OR char_length(decided_by) BETWEEN 1 AND 128
  )
);

CREATE INDEX IF NOT EXISTS website_reading_place_idx
  ON places.website_reading (place_id, checked_at DESC, reading_id DESC);

CREATE INDEX IF NOT EXISTS website_reading_run_idx ON places.website_reading (run_key);

-- The row of the website Freshness Check in the table of checks (ADR-0031,
-- point 15): once a quarter, in the areas opened to a Curator only, and off
-- until a Curator switches it on in the console.
INSERT INTO places.freshness_check (check_id, every_days, enabled, next_run_at)
VALUES ('website', 91, false, now())
ON CONFLICT (check_id) DO NOTHING;
