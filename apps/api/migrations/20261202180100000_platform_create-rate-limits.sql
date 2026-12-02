-- The limits of requests and the count of the costly ones (ADR-0028; S1.1-07).
-- Both belong to the platform layer of the API, so they lie in schema
-- `platform`.
CREATE SCHEMA IF NOT EXISTS platform;

-- A limit an Administrator changed without a release: at most `max_requests`
-- in every `window_seconds`, for one class of endpoints. A class with no row
-- here has the limit of the configuration the API started with. The guard of
-- the cheap endpoints and the counter of the costly ones both read this table.
CREATE TABLE IF NOT EXISTS platform.rate_limit (
  limit_id text PRIMARY KEY,
  max_requests integer NOT NULL,
  window_seconds integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rate_limit_id_length CHECK (char_length(limit_id) BETWEEN 1 AND 64),
  CONSTRAINT rate_limit_max_requests_positive CHECK (max_requests > 0),
  CONSTRAINT rate_limit_window_positive CHECK (window_seconds > 0)
);

-- How many costly requests of a class one key made in one window. The row is
-- written in the transaction that does the work (ADR-0028, point 3), so a
-- request that was rolled back did not count, and the row lock of the
-- increment makes the count exact under concurrent requests.
--
-- The key is the person's identifier, or — where there is none yet — the
-- network address cut to a coarse prefix (point 1). A full network address is
-- never written here.
CREATE TABLE IF NOT EXISTS platform.costly_request_count (
  limit_id text NOT NULL,
  key_kind text NOT NULL,
  key_value text NOT NULL,
  window_start timestamptz NOT NULL,
  requests integer NOT NULL,
  PRIMARY KEY (limit_id, key_kind, key_value, window_start),
  CONSTRAINT costly_request_count_key_kind CHECK (key_kind IN ('person', 'network')),
  CONSTRAINT costly_request_count_key_length CHECK (char_length(key_value) BETWEEN 1 AND 128),
  CONSTRAINT costly_request_count_positive CHECK (requests > 0)
);

-- Windows that ended are removed by their age.
CREATE INDEX IF NOT EXISTS costly_request_count_window_start
  ON platform.costly_request_count (window_start);
