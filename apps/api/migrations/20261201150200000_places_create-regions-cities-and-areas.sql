-- Regions, cities and areas of the base of Places (specification §3.2;
-- `PLC-8`, `NFR-21`, `NFR-37`). All of them are rows: a city is added by
-- loading data, and nothing here names one.

-- A calendar of public holidays and moved working days, by its identifier.
-- Cities refer to it (ADR-0029, point 1); its days are added with the
-- resolution of opening hours.
CREATE TABLE IF NOT EXISTS places.holiday_calendar (
  holiday_calendar_id text PRIMARY KEY,
  CONSTRAINT holiday_calendar_id_length CHECK (char_length(holiday_calendar_id) BETWEEN 1 AND 128)
);

-- A country is a region without a parent; a part of a country names the
-- region above it, to any depth.
CREATE TABLE IF NOT EXISTS places.region (
  region_id text PRIMARY KEY,
  parent_region_id text REFERENCES places.region (region_id),
  CONSTRAINT region_id_length CHECK (char_length(region_id) BETWEEN 1 AND 128),
  CONSTRAINT region_not_its_own_parent CHECK (parent_region_id <> region_id)
);

CREATE INDEX IF NOT EXISTS region_parent_idx ON places.region (parent_region_id);

-- Everything about a city that code would otherwise assume (ADR-0029,
-- point 1; ADR-0009, point 10): its boundary, the time zone its opening hours
-- are evaluated in, its holiday calendar, the margin by which its pedestrian
-- graph is cut, and the languages its Places are named in, the local one
-- first. A language is any BCP 47 code (`NFR-26`).
CREATE TABLE IF NOT EXISTS places.city (
  city_id text PRIMARY KEY,
  region_id text NOT NULL REFERENCES places.region (region_id),
  boundary geometry(MultiPolygon, 4326) NOT NULL,
  time_zone text NOT NULL,
  holiday_calendar_id text NOT NULL REFERENCES places.holiday_calendar (holiday_calendar_id),
  graph_margin_meters integer NOT NULL,
  languages text[] NOT NULL,
  CONSTRAINT city_id_length CHECK (char_length(city_id) BETWEEN 1 AND 128),
  CONSTRAINT city_boundary_valid CHECK (ST_IsValid(boundary) AND NOT ST_IsEmpty(boundary)),
  CONSTRAINT city_time_zone_length CHECK (char_length(time_zone) BETWEEN 1 AND 64),
  CONSTRAINT city_graph_margin_not_negative CHECK (graph_margin_meters >= 0),
  CONSTRAINT city_languages_listed CHECK (
    cardinality(languages) >= 1 AND array_position(languages, NULL) IS NULL
  )
);

CREATE INDEX IF NOT EXISTS city_region_idx ON places.city (region_id);
CREATE INDEX IF NOT EXISTS city_boundary_idx ON places.city USING gist (boundary);

-- A part of a region where the work that costs a person's time is opened
-- (ADR-0030, point 15). It usually lies inside a city and need not: an area
-- outside every city has no city, and no rule ties its boundary to a city's.
CREATE TABLE IF NOT EXISTS places.area (
  area_id text PRIMARY KEY,
  region_id text NOT NULL REFERENCES places.region (region_id),
  city_id text REFERENCES places.city (city_id),
  boundary geometry(MultiPolygon, 4326) NOT NULL,
  opened_to_curator boolean NOT NULL DEFAULT false,
  CONSTRAINT area_id_length CHECK (char_length(area_id) BETWEEN 1 AND 128),
  CONSTRAINT area_boundary_valid CHECK (ST_IsValid(boundary) AND NOT ST_IsEmpty(boundary))
);

CREATE INDEX IF NOT EXISTS area_region_idx ON places.area (region_id);
CREATE INDEX IF NOT EXISTS area_city_idx ON places.area (city_id);
CREATE INDEX IF NOT EXISTS area_boundary_idx ON places.area USING gist (boundary);
