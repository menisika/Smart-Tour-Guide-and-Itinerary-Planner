-- The names of a region, one per language (S1.3-08, closing the proposal of
-- S1.1-01): what a person reads where the console counts the Places of a
-- country and of its regions, kept as the names of cities and areas are
-- (20261203120000000). Which languages a region is named in is data: its
-- gathering file or its seed gives them — read from the boundary relation of
-- the map when the file is written, a language it lacks romanised from the
-- local name by the country's official scheme. A region loaded before has
-- none until its data gives them.
CREATE TABLE IF NOT EXISTS places.region_name (
  region_id text NOT NULL REFERENCES places.region (region_id),
  locale text NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (region_id, locale),
  CONSTRAINT region_name_locale_is_a_language_tag CHECK (
    locale ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$'
  ),
  CONSTRAINT region_name_length CHECK (char_length(name) BETWEEN 1 AND 256)
);
