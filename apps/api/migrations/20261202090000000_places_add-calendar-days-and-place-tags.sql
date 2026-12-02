-- The days of a holiday calendar, and the tags of a Place as its source
-- writes them (S1.1-02; ADR-0029, point 1; ADR-0015, point 1).

-- A calendar holds what the standard parser of opening hours cannot know: the
-- public holidays of the city, and the working days the government moves each
-- year. A rule that names public holidays is expanded into dates from these
-- rows before it is parsed.
CREATE TABLE IF NOT EXISTS places.holiday_calendar_day (
  holiday_calendar_id text NOT NULL REFERENCES places.holiday_calendar (holiday_calendar_id),
  day date NOT NULL,
  -- 'holiday': a public holiday on this date.
  -- 'working-day': a day that would be off and is worked instead.
  kind text NOT NULL,
  PRIMARY KEY (holiday_calendar_id, day),
  CONSTRAINT holiday_calendar_day_kind_known CHECK (kind IN ('holiday', 'working-day'))
);

-- What a source said about the Place, key and value. Not an attribute the
-- base decides: the kind and the others are, and each of those has its pair of
-- change records. Where a tag came from is the source record itself (S1.3-03).
ALTER TABLE places.place ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '{}'::jsonb;
