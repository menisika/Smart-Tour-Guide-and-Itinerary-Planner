-- The names of a city and of an area, one per language (`PLC-8`, `NFR-26`;
-- S1.1-10): what a person reads where a request names the city or the part of
-- it a Route starts in. Which languages a city has is data, as every other
-- language list of the base is; a city or an area without a name in a
-- language is shown by its name in the city's first language.

CREATE TABLE IF NOT EXISTS places.city_name (
  city_id text NOT NULL REFERENCES places.city (city_id),
  locale text NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (city_id, locale),
  CONSTRAINT city_name_locale_is_a_language_tag CHECK (
    locale ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$'
  ),
  CONSTRAINT city_name_length CHECK (char_length(name) BETWEEN 1 AND 256)
);

CREATE TABLE IF NOT EXISTS places.area_name (
  area_id text NOT NULL REFERENCES places.area (area_id),
  locale text NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (area_id, locale),
  CONSTRAINT area_name_locale_is_a_language_tag CHECK (
    locale ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$'
  ),
  CONSTRAINT area_name_length CHECK (char_length(name) BETWEEN 1 AND 256)
);
