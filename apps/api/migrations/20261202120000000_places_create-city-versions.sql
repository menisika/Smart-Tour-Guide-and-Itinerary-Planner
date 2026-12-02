-- The published versions of a city's data (ADR-0010, point 4; S1.1-06).
--
-- `places.city_version` holds every version ever built, by city and
-- identifier, with its manifest: the blobs of the version by hash, as
-- `cityVersionManifestSchema` of `packages/contracts` writes it. A row is
-- written once and never changed, so that a Route planned on a version can
-- name it for good (`NFR-2`). The identifier is the hash of the rest of the
-- manifest, which the code computes; the files themselves lie in the object
-- store.
CREATE TABLE IF NOT EXISTS places.city_version (
  city_id text NOT NULL REFERENCES places.city (city_id),
  version_id text NOT NULL,
  manifest jsonb NOT NULL,
  built_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (city_id, version_id),
  CONSTRAINT city_version_id_length CHECK (char_length(version_id) BETWEEN 1 AND 128)
);

-- The version of each city that planning must read now: one row per city,
-- and the only thing publishing moves. Building the inputs of an earlier
-- version again publishes that version again, under the identifier it had.
CREATE TABLE IF NOT EXISTS places.published_city_version (
  city_id text PRIMARY KEY REFERENCES places.city (city_id),
  version_id text NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT published_city_version_exists
    FOREIGN KEY (city_id, version_id) REFERENCES places.city_version (city_id, version_id)
);
