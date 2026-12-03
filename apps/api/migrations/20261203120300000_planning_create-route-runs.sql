-- How long a Route request took, and named runs of Route requests (S1.1-10).
--
-- Every request the module answers keeps its timings, in whole milliseconds:
-- turning it into planning problems in its own thread (the searches of the
-- graph, the reach, the matrix of the candidates), the planner's runs in the
-- pool with the wait for a thread, and the whole. A request stored before
-- timings were kept has none.
ALTER TABLE planning.route_request ADD COLUMN IF NOT EXISTS prepare_millis integer;
ALTER TABLE planning.route_request ADD COLUMN IF NOT EXISTS plan_millis integer;
ALTER TABLE planning.route_request ADD COLUMN IF NOT EXISTS total_millis integer;

-- A run: the Route requests of one file of data, sent through the planning
-- module by a job of the server, so that a service page draws them and two
-- runs of the same file are compared after a change of configuration. `name`
-- is the file's.
CREATE TABLE IF NOT EXISTS planning.route_run (
  run_id uuid PRIMARY KEY,
  name text NOT NULL,
  city_id text NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL,
  CONSTRAINT route_run_name_length CHECK (char_length(name) BETWEEN 1 AND 128),
  CONSTRAINT route_run_city_id_length CHECK (char_length(city_id) BETWEEN 1 AND 128)
);

CREATE INDEX IF NOT EXISTS route_run_name_idx ON planning.route_run (name, started_at DESC);

-- One request of a run, in the order of the file, with the answer as it was
-- given — the reason and the ways out of a request nothing fits included —
-- or the code it was refused with. An answered request is also a row of
-- `planning.route_request`, which holds its timings.
CREATE TABLE IF NOT EXISTS planning.route_run_entry (
  run_id uuid NOT NULL REFERENCES planning.route_run (run_id),
  position integer NOT NULL,
  label text NOT NULL,
  request jsonb NOT NULL,
  request_id uuid REFERENCES planning.route_request (request_id),
  response jsonb,
  error_code text,
  PRIMARY KEY (run_id, position),
  CONSTRAINT route_run_entry_position_not_negative CHECK (position >= 0),
  CONSTRAINT route_run_entry_label_length CHECK (char_length(label) BETWEEN 1 AND 256),
  CONSTRAINT route_run_entry_answered_or_refused CHECK (
    (response IS NOT NULL AND request_id IS NOT NULL AND error_code IS NULL)
    OR (response IS NULL AND request_id IS NULL AND error_code IS NOT NULL)
  )
);
