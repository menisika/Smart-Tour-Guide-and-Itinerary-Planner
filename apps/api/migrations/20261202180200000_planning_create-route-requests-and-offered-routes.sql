-- What the planning module stores of a Route request and of every Route it
-- offered in answer (specification §3.4; `RTE-8`, `RTE-12`, `RTE-19`;
-- S1.1-07): enough to explain the Route and to rebuild the same option.
--
-- `planning.route_request` is one request as it was answered. A Route is a
-- function of the request, the version of the city's data, the versions of the
-- scores, the planner configuration and the option number (ADR-0006,
-- point 2): all of them are here or in the row of the Route. So are the
-- numbers the module turned the request into a planning problem with — the
-- weight of a liked theme, the paces, the length of a Break — in `settings`:
-- they are no part of a request or of the planner configuration, and a Route
-- changes with them.
--
-- No column says who asked. A Route asked for is not yet a Route kept: whose
-- it is arrives with the collection of saved Routes (S1.2-02). `request`
-- holds the start and the finish as they were sent — a point picked on the
-- map, or the centre of the cell a position was coarsened to (invariant 8 of
-- §3.6) — and never a finer position.
CREATE TABLE IF NOT EXISTS planning.route_request (
  request_id uuid PRIMARY KEY,
  city_id text NOT NULL,
  city_version_id text NOT NULL,
  score_versions jsonb NOT NULL,
  planner_config_id text NOT NULL,
  -- The request as the endpoint validated it (`routeRequestSchema`).
  request jsonb NOT NULL,
  -- The settings of the planning module the request was planned with.
  settings jsonb NOT NULL,
  -- When the Party leaves the start, in whole seconds since the Unix epoch:
  -- the instant of the request, or the server's clock for "now".
  start_at bigint NOT NULL,
  -- How the request was answered: `options`, `infeasible`, `no-further-option`.
  outcome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT route_request_city_id_length CHECK (char_length(city_id) BETWEEN 1 AND 128),
  CONSTRAINT route_request_city_version_id_length
    CHECK (char_length(city_version_id) BETWEEN 1 AND 128),
  CONSTRAINT route_request_planner_config_id_length
    CHECK (char_length(planner_config_id) BETWEEN 1 AND 128),
  CONSTRAINT route_request_start_at_not_negative CHECK (start_at >= 0),
  CONSTRAINT route_request_outcome
    CHECK (outcome IN ('options', 'infeasible', 'no-further-option'))
);

CREATE INDEX IF NOT EXISTS route_request_created_at ON planning.route_request (created_at);

-- A Route offered in answer to a request: the option with its number, as the
-- planner returned it and the verifier accepted it (`plannedRouteSchema`), and
-- the walking line of each of its legs (`RTE-19`). `checked_at` is when the
-- status and the hours of its Places were re-checked (`RTE-12`).
CREATE TABLE IF NOT EXISTS planning.offered_route (
  request_id uuid NOT NULL REFERENCES planning.route_request (request_id),
  option_number integer NOT NULL,
  route jsonb NOT NULL,
  leg_lines jsonb NOT NULL,
  checked_at timestamptz NOT NULL,
  PRIMARY KEY (request_id, option_number),
  CONSTRAINT offered_route_option_number_not_negative CHECK (option_number >= 0)
);
