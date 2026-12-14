-- A Key Place (ADR-0030, points 17 and 20; the glossary): a Place on the list a
-- Curator keeps for its city, seeded from how often its articles are read and
-- from its heritage category. Being on the list is an attribute of the Place
-- like any other, kept current by change records (ADR-0031, point 1): the
-- seeding is a rule that derives it, and a Curator adds a Place or takes one
-- off as an edit, which the rule never undoes (ADR-0030, point 3).
--
-- `key_place` says how the Place got on the list — `views`, `heritage` or
-- `curator` —, and is empty for a Place that is not on it. Beside it, as beside
-- every attribute, the record that set it and the one that last confirmed it.
ALTER TABLE places.place ADD COLUMN IF NOT EXISTS key_place text CHECK (
  key_place IN ('views', 'heritage', 'curator')
);
ALTER TABLE places.place ADD COLUMN IF NOT EXISTS key_place_set_by bigint REFERENCES places.change_record (change_record_id);
ALTER TABLE places.place ADD COLUMN IF NOT EXISTS key_place_confirmed_by bigint REFERENCES places.change_record (change_record_id);

CREATE INDEX IF NOT EXISTS place_key_place_idx
  ON places.place (city_id)
  WHERE key_place IS NOT NULL;
