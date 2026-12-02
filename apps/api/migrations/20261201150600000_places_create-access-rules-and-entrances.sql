-- The Access Rules of a Place or Territory: its own, before those of the
-- Territories above it are combined with them (`PLC-3`).
--
-- Opening hours are kept as the source writes them, with a confidence
-- (`PLC-4`): hours that are not written down cannot be known. A price is an
-- amount in the smallest unit of its currency; an empty price is "not known",
-- and a known free entry is an amount of zero. An empty `ticket_required` is
-- "not known".
--
-- Each of the three rules has its two references to change records, as the
-- attributes of the Place have (ADR-0031, point 4).
CREATE TABLE IF NOT EXISTS places.place_access_rules (
  place_id bigint PRIMARY KEY REFERENCES places.place (place_id),

  opening_hours text,
  hours_confidence text NOT NULL DEFAULT 'unknown',
  opening_hours_set_by bigint REFERENCES places.change_record (change_record_id),
  opening_hours_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  price_amount_minor integer,
  price_currency text,
  price_set_by bigint REFERENCES places.change_record (change_record_id),
  price_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  ticket_required boolean,
  ticket_required_set_by bigint REFERENCES places.change_record (change_record_id),
  ticket_required_confirmed_by bigint REFERENCES places.change_record (change_record_id),

  CONSTRAINT place_access_rules_hours_length CHECK (char_length(opening_hours) BETWEEN 1 AND 2048),
  CONSTRAINT place_access_rules_confidence_known CHECK (hours_confidence IN ('known', 'unknown')),
  CONSTRAINT place_access_rules_known_hours_are_written CHECK (
    opening_hours IS NOT NULL OR hours_confidence = 'unknown'
  ),
  CONSTRAINT place_access_rules_price_not_negative CHECK (price_amount_minor >= 0),
  CONSTRAINT place_access_rules_currency_is_a_code CHECK (price_currency ~ '^[A-Z]{3}$'),
  CONSTRAINT place_access_rules_price_is_whole CHECK (
    (price_amount_minor IS NULL) = (price_currency IS NULL)
  )
);

-- An Entrance: a point on the boundary of a Territory through which people
-- get in (`PLC-2`). Its identifier is issued once, as a Place's is.
CREATE TABLE IF NOT EXISTS places.entrance (
  entrance_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  territory_id bigint NOT NULL REFERENCES places.place (place_id),
  location geometry(Point, 4326) NOT NULL,
  set_by bigint REFERENCES places.change_record (change_record_id),
  confirmed_by bigint REFERENCES places.change_record (change_record_id),
  CONSTRAINT entrance_location_on_the_globe CHECK (
    ST_X(location) BETWEEN -180 AND 180 AND ST_Y(location) BETWEEN -90 AND 90
  )
);

CREATE INDEX IF NOT EXISTS entrance_territory_idx ON places.entrance (territory_id);
