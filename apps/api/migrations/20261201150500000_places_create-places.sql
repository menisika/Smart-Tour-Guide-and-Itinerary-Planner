-- The Place, with the attributes of specification §3.2 (`PLC-1`).
--
-- Identity. `place_id` is issued by the database, once: it comes from a
-- sequence that only moves forward, and a caller cannot supply one (ADR-0030,
-- point 1). A Place that is merged or removed keeps its row, so its
-- identifier is never free to be given again.
--
-- Provenance. Beside every attribute stand two references to change records:
-- `<attribute>_set_by`, the record that set the value, and
-- `<attribute>_confirmed_by`, the record that last confirmed it (ADR-0031,
-- point 4). They are empty until change records exist.
--
-- A Territory is a Place with a boundary; `location` is then a point of it.
CREATE TABLE IF NOT EXISTS places.place (
  place_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- The region the Place lies in. Every Place has one: the base is gathered
  -- for whole regions (ADR-0030, point 14), city or no city.
  region_id text NOT NULL REFERENCES places.region (region_id),
  -- The city the Place belongs to; a Place outside every city has none.
  city_id text REFERENCES places.city (city_id),

  kind_id text NOT NULL REFERENCES places.place_kind (kind_id),
  kind_set_by bigint REFERENCES places.change_record (change_record_id),
  kind_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  -- Seen from outside or visited inside (ADR-0029, point 8).
  experience text NOT NULL,
  experience_set_by bigint REFERENCES places.change_record (change_record_id),
  experience_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  -- At normal pace.
  typical_visit_seconds integer NOT NULL,
  typical_visit_set_by bigint REFERENCES places.change_record (change_record_id),
  typical_visit_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  status text NOT NULL DEFAULT 'unknown',
  status_set_by bigint REFERENCES places.change_record (change_record_id),
  status_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  -- The smallest Territory that contains the Place, if any (`PLC-2`).
  parent_territory_id bigint REFERENCES places.place (place_id),
  parent_territory_set_by bigint REFERENCES places.change_record (change_record_id),
  parent_territory_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  -- The Story is offered by a prompt and never starts by itself (`OUT-3`).
  manual boolean NOT NULL DEFAULT false,
  manual_set_by bigint REFERENCES places.change_record (change_record_id),
  manual_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  -- A Curator's radius for the arrival trigger; empty leaves it to the rules.
  trigger_radius_meters integer,
  trigger_radius_set_by bigint REFERENCES places.change_record (change_record_id),
  trigger_radius_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  -- Kept in the base and shown to nobody.
  hidden boolean NOT NULL DEFAULT false,
  hidden_set_by bigint REFERENCES places.change_record (change_record_id),
  hidden_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  -- A Curator has selected the Place for Routes. It decides for a Venue,
  -- which is a stop only once selected (`PLC-6`).
  curator_selected boolean NOT NULL DEFAULT false,
  curator_selected_set_by bigint REFERENCES places.change_record (change_record_id),
  curator_selected_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  location geometry(Point, 4326) NOT NULL,
  location_set_by bigint REFERENCES places.change_record (change_record_id),
  location_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  boundary geometry(MultiPolygon, 4326),
  boundary_set_by bigint REFERENCES places.change_record (change_record_id),
  boundary_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  CONSTRAINT place_experience_known CHECK (experience IN ('outside', 'inside')),
  CONSTRAINT place_typical_visit_not_negative CHECK (typical_visit_seconds >= 0),
  CONSTRAINT place_status_known CHECK (
    status IN ('open', 'temporarily-closed', 'permanently-closed', 'unknown')
  ),
  CONSTRAINT place_not_its_own_parent CHECK (parent_territory_id <> place_id),
  CONSTRAINT place_trigger_radius_positive CHECK (trigger_radius_meters >= 1),
  CONSTRAINT place_location_on_the_globe CHECK (
    ST_X(location) BETWEEN -180 AND 180 AND ST_Y(location) BETWEEN -90 AND 90
  ),
  CONSTRAINT place_boundary_valid CHECK (ST_IsValid(boundary) AND NOT ST_IsEmpty(boundary))
);

CREATE INDEX IF NOT EXISTS place_region_idx ON places.place (region_id);
CREATE INDEX IF NOT EXISTS place_city_idx ON places.place (city_id);
CREATE INDEX IF NOT EXISTS place_parent_territory_idx ON places.place (parent_territory_id);
CREATE INDEX IF NOT EXISTS place_location_idx ON places.place USING gist (location);
CREATE INDEX IF NOT EXISTS place_boundary_idx ON places.place USING gist (boundary);

-- The names of a Place: one row per language, and a language is any BCP 47
-- code — there is no column per language (`I18N-2`, `I18N-3`, `NFR-26`).
-- `origin` says how the name was obtained (ADR-0030, point 4). `is_local`
-- marks the name as it is written where the Place stands; at most one name of
-- a Place carries the mark.
CREATE TABLE IF NOT EXISTS places.place_name (
  place_id bigint NOT NULL REFERENCES places.place (place_id),
  locale text NOT NULL,
  name text NOT NULL,
  origin text NOT NULL,
  is_local boolean NOT NULL DEFAULT false,
  set_by bigint REFERENCES places.change_record (change_record_id),
  confirmed_by bigint REFERENCES places.change_record (change_record_id),
  PRIMARY KEY (place_id, locale),
  CONSTRAINT place_name_locale_is_a_language_tag CHECK (
    locale ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$'
  ),
  CONSTRAINT place_name_length CHECK (char_length(name) BETWEEN 1 AND 512),
  CONSTRAINT place_name_origin_known CHECK (
    origin IN ('source', 'transliterated', 'generated', 'curator')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS place_name_one_local_idx
  ON places.place_name (place_id)
  WHERE is_local;

-- Where a vehicle of a Travel Mode is left (`PLC-9`): stored now, used from
-- S4. One row per Place and Travel Mode, and a Travel Mode is one of three
-- values wherever a field depends on it (`NFR-37`).
CREATE TABLE IF NOT EXISTS places.place_parking (
  place_id bigint NOT NULL REFERENCES places.place (place_id),
  travel_mode text NOT NULL,
  location geometry(Point, 4326) NOT NULL,
  set_by bigint REFERENCES places.change_record (change_record_id),
  confirmed_by bigint REFERENCES places.change_record (change_record_id),
  PRIMARY KEY (place_id, travel_mode),
  CONSTRAINT place_parking_travel_mode_known CHECK (travel_mode IN ('foot', 'bicycle', 'car')),
  CONSTRAINT place_parking_location_on_the_globe CHECK (
    ST_X(location) BETWEEN -180 AND 180 AND ST_Y(location) BETWEEN -90 AND 90
  )
);

-- The themes of a Place (specification §3.2; ADR-0015, point 1): one row per
-- Place and theme, and a theme is any identifier — there is no column per
-- theme, so the list of themes can change without a change of schema. The
-- score is in fixed point, `0…1000`, where 1000 stands for 1 (`SCORE_SCALE` of
-- `packages/contracts`). A theme without a row has no score yet.
CREATE TABLE IF NOT EXISTS places.place_theme_score (
  place_id bigint NOT NULL REFERENCES places.place (place_id),
  theme_id text NOT NULL,
  score integer NOT NULL,
  set_by bigint REFERENCES places.change_record (change_record_id),
  confirmed_by bigint REFERENCES places.change_record (change_record_id),
  PRIMARY KEY (place_id, theme_id),
  CONSTRAINT place_theme_score_theme_id_length CHECK (char_length(theme_id) BETWEEN 1 AND 128),
  CONSTRAINT place_theme_score_in_scale CHECK (score BETWEEN 0 AND 1000)
);
