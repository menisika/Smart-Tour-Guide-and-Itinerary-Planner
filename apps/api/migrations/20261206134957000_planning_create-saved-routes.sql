-- Saved Routes: a Route of a person, its versions, and the personal collection
-- (specification §3.4 and §4.6; `EDT-6`, `EDT-8`; ADR-0017, point 4; S1.2-01).
--
-- A Route and each of its versions are named by identifiers the device that
-- made them created, so every key here begins with the person: identifiers
-- chosen by devices are unique for one person, not across persons, and a
-- Route of another person is one that does not exist. `person_id` is the
-- identifier of the token; no foreign key reaches into the schema of the
-- identity module (ADR-0003, point 5).

-- The Places an offered Route names, and where its Breaks are taken, as the
-- answer showed them (`routePlaceSchema`): a saved version holds them, so
-- that a map draws it on any device without asking the version of the city.
-- Null for a request answered before they were kept.
ALTER TABLE planning.offered_route ADD COLUMN IF NOT EXISTS places jsonb;
ALTER TABLE planning.offered_route ADD COLUMN IF NOT EXISTS breaks jsonb;

-- A Route of a person. Times are those of the device, in whole seconds since
-- the Unix epoch:
--
-- - `saved_at` — when its first version was made;
-- - `name` and `named_at` — the name the person gave it and when; the name
--   with the latest `named_at` stands, whatever order renames arrive in;
-- - `deleted_at` — when the person deleted it. A deleted Route stays deleted
--   and keeps its versions; nothing brings it back to the collection.
CREATE TABLE IF NOT EXISTS planning.route (
  person_id text NOT NULL,
  route_id uuid NOT NULL,
  saved_at bigint NOT NULL,
  name text,
  named_at bigint,
  deleted_at bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (person_id, route_id),
  CONSTRAINT route_person_id_length CHECK (char_length(person_id) BETWEEN 1 AND 128),
  CONSTRAINT route_name_length CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 100),
  CONSTRAINT route_saved_at_not_negative CHECK (saved_at >= 0),
  CONSTRAINT route_named_at_not_negative CHECK (named_at IS NULL OR named_at >= 0),
  CONSTRAINT route_deleted_at_not_negative CHECK (deleted_at IS NULL OR deleted_at >= 0)
);

-- A version of a Route (`routeVersionSchema`), never changed and never
-- removed: an edit is a new version that names its parent, and two devices
-- that diverge from one version leave two versions (ADR-0017, point 4).
-- `created_at` is the clock of the device that made it, which the current
-- version is chosen by. `summary` is what the collection shows of it
-- (`routeVersionSummarySchema`), kept beside the whole so that the collection
-- is listed without reading every walking line.
CREATE TABLE IF NOT EXISTS planning.route_version (
  person_id text NOT NULL,
  version_id uuid NOT NULL,
  route_id uuid NOT NULL,
  parent_version_id uuid,
  created_at bigint NOT NULL,
  -- The stored request the version's parameters come from, and the option of
  -- it that was saved; a version made by an edit keeps the request of its
  -- parent and has no option (S1.2-02).
  request_id uuid NOT NULL REFERENCES planning.route_request (request_id),
  option_number integer,
  summary jsonb NOT NULL,
  version jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (person_id, version_id),
  CONSTRAINT route_version_in_route UNIQUE (person_id, route_id, version_id),
  CONSTRAINT route_version_route
    FOREIGN KEY (person_id, route_id) REFERENCES planning.route (person_id, route_id),
  -- The parent is a version of the same Route of the same person.
  CONSTRAINT route_version_parent
    FOREIGN KEY (person_id, route_id, parent_version_id)
    REFERENCES planning.route_version (person_id, route_id, version_id),
  CONSTRAINT route_version_created_at_not_negative CHECK (created_at >= 0),
  CONSTRAINT route_version_option_number_not_negative
    CHECK (option_number IS NULL OR option_number >= 0)
);

-- The personal collection (`EDT-6`): the Routes a person has saved and not
-- deleted. Deleting a Route removes its row here and keeps the Route and its
-- versions, and the Outings that used it (§4.6).
CREATE TABLE IF NOT EXISTS planning.saved_route (
  person_id text NOT NULL,
  route_id uuid NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (person_id, route_id),
  CONSTRAINT saved_route_route
    FOREIGN KEY (person_id, route_id) REFERENCES planning.route (person_id, route_id)
);
