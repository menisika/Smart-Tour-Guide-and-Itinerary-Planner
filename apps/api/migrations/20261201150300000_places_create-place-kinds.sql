-- The kinds of Place, as data (specification §3.2; `PLC-5`; ADR-0031,
-- point 22). A new kind is a new row.
--
-- `route_role` is what a Place of the kind may be in a Route: a stop, the
-- start or the finish only, or shown near a Route without being part of it.
-- `default_experience` is whether such a Place is seen from outside or visited
-- inside unless a Curator says otherwise (ADR-0029, point 8).
-- `excluded_by_default` keeps the kind out of Routes unless a person asks for
-- it.
CREATE TABLE IF NOT EXISTS places.place_kind (
  kind_id text PRIMARY KEY,
  route_role text NOT NULL,
  default_experience text NOT NULL,
  excluded_by_default boolean NOT NULL DEFAULT false,
  CONSTRAINT place_kind_id_length CHECK (char_length(kind_id) BETWEEN 1 AND 128),
  CONSTRAINT place_kind_route_role_known CHECK (
    route_role IN ('stop', 'start-or-finish', 'near-route')
  ),
  CONSTRAINT place_kind_default_experience_known CHECK (
    default_experience IN ('outside', 'inside')
  )
);

-- The kinds the base keeps today: the same rows as `placeKinds` of
-- `packages/contracts`, which an integration test compares with this table.
INSERT INTO places.place_kind (kind_id, route_role, default_experience, excluded_by_default)
VALUES
  ('sight', 'stop', 'outside', false),
  ('nature', 'stop', 'outside', false),
  ('venue', 'stop', 'inside', false),
  ('market', 'stop', 'inside', false),
  ('memorial-plaque', 'stop', 'outside', true),
  ('lodging', 'start-or-finish', 'inside', false),
  ('entertainment', 'stop', 'inside', false),
  ('entertainment-by-session', 'near-route', 'inside', false)
ON CONFLICT (kind_id) DO NOTHING;
