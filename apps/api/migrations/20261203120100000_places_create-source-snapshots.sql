-- What was fetched from outside, and what a city is built from (S1.1-10;
-- ADR-0031, point 16; ADR-0010, point 5).
--
-- `places.source_snapshot` is one file as a Source gave it at one moment: the
-- extract of a country, the open file of page views, the answers of Wikidata
-- to one run, or a file made here from one of them, such as a seed. A file
-- that is kept lies in the private bucket under the hash of its content, and
-- a folder on a machine is only a cache filled again from there. A file read
-- where it is and not kept — the build of the world map, of which a city
-- takes a cut by range requests — has no hash and no object; its address and
-- the upstream date pin it.
--
-- The identifier is a function of the Source and of the content (or of the
-- upstream date of a file that is not kept), so that fetching the same file
-- again finds the same record, and a version built from it the same
-- identifier. An address never carries a key or a token: those travel in a
-- header, from the configuration.
CREATE TABLE IF NOT EXISTS places.source_snapshot (
  snapshot_id text PRIMARY KEY,
  source_id text NOT NULL,
  address text NOT NULL,
  -- The day the Source says the file is of, and the checksum it publishes, when it does.
  upstream_date date,
  upstream_checksum text,
  sha256 text,
  bucket text,
  object_key text,
  size bigint,
  media_type text,
  -- `open` or `restricted` (ADR-0015, point 7): a restricted file never
  -- leaves the local environment until the configuration records the rights.
  licence_class text NOT NULL DEFAULT 'open',
  fetched_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT source_snapshot_id_length CHECK (char_length(snapshot_id) BETWEEN 1 AND 128),
  CONSTRAINT source_snapshot_source_id_length CHECK (char_length(source_id) BETWEEN 1 AND 64),
  CONSTRAINT source_snapshot_address_length CHECK (char_length(address) BETWEEN 1 AND 2048),
  CONSTRAINT source_snapshot_sha256_is_hex CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT source_snapshot_kept_whole CHECK (
    (sha256 IS NULL AND bucket IS NULL AND object_key IS NULL AND size IS NULL AND media_type IS NULL)
    OR (sha256 IS NOT NULL AND bucket IS NOT NULL AND object_key IS NOT NULL
        AND size IS NOT NULL AND media_type IS NOT NULL)
  ),
  CONSTRAINT source_snapshot_bucket_known CHECK (bucket IS NULL OR bucket IN ('public', 'private')),
  CONSTRAINT source_snapshot_size_not_negative CHECK (size IS NULL OR size >= 0),
  CONSTRAINT source_snapshot_licence_class_known CHECK (licence_class IN ('open', 'restricted'))
);

CREATE INDEX IF NOT EXISTS source_snapshot_source_idx
  ON places.source_snapshot (source_id, fetched_at DESC);

-- What a city is built from now, by role: `extract`, `seed`, `map`. A role is
-- an open identifier. A build reads these rows, names them in the manifest of
-- the version, and takes the streets and the map from them; a city with no
-- row of a role is built from what the configuration names for every city —
-- the fixed town from the files beside the code.
CREATE TABLE IF NOT EXISTS places.city_input (
  city_id text NOT NULL REFERENCES places.city (city_id),
  role text NOT NULL,
  snapshot_id text NOT NULL REFERENCES places.source_snapshot (snapshot_id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (city_id, role),
  CONSTRAINT city_input_role_length CHECK (char_length(role) BETWEEN 1 AND 64)
);

CREATE INDEX IF NOT EXISTS city_input_snapshot_idx ON places.city_input (snapshot_id);
