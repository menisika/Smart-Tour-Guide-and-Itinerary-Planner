-- The photographs of Places (S1.11-01, brought forward from S1.4-01; KNW-17,
-- NFR-19; ADR-0011, point 4; ADR-0010, points 3 and 5): the file of Wikimedia
-- Commons that a Place's Wikidata item names as its image (P18), read through
-- the Commons API with its author and licence and kept in the public bucket
-- of the object store at two widths, each under the hash of its content.
--
-- `place_photo_reading` says what the last reading of a Place found, one row
-- per Place: its photograph kept, no image on its item, a file whose licence
-- does not allow reuse — public domain, CC0, CC BY and CC BY-SA do — or one
-- whose author is not stated. A Place with a reading is not read again by the
-- next run, so a run repeated asks its Sources nothing and changes nothing.
CREATE TABLE IF NOT EXISTS places.place_photo_reading (
  place_id bigint PRIMARY KEY REFERENCES places.place (place_id),
  -- The Wikidata item that was read, and the file it named, if any.
  item text NOT NULL,
  file_title text,
  outcome text NOT NULL,
  -- The licence Commons states for the file, kept or not.
  licence text,
  read_at timestamptz NOT NULL,
  CONSTRAINT place_photo_reading_outcome_known CHECK (
    outcome IN ('kept', 'no-image', 'licence-refused', 'no-author')
  )
);

-- A photograph kept: the file, its two widths in the public bucket — `small`
-- for the square of a stop, `large` for the head of a page — its author as
-- plain text, its licence by short name and address, its file page, and when
-- it was read. `rank` 0 is the Place's own image; a Place may have more.
CREATE TABLE IF NOT EXISTS places.place_photo (
  place_id bigint NOT NULL REFERENCES places.place (place_id),
  rank integer NOT NULL DEFAULT 0,
  file_title text NOT NULL,
  small_key text NOT NULL,
  small_sha256 text NOT NULL,
  small_width integer NOT NULL,
  large_key text NOT NULL,
  large_sha256 text NOT NULL,
  large_width integer NOT NULL,
  author text NOT NULL,
  licence text NOT NULL,
  licence_url text,
  file_page text NOT NULL,
  retrieved_at timestamptz NOT NULL,
  PRIMARY KEY (place_id, rank),
  CONSTRAINT place_photo_author_length CHECK (char_length(author) BETWEEN 1 AND 256),
  CONSTRAINT place_photo_licence_length CHECK (char_length(licence) BETWEEN 1 AND 128)
);
