-- Route Pages (`EDT-7`, `CAT-1`; S1.2-04).
--
-- The address of the Route Page of a Route: an identifier drawn at random by
-- the server — never the Route's own identifier, which a device chose and
-- which is unique for one person only — so that a page is found by its link
-- alone. Every Route has one from the moment the server holds it; the Routes
-- kept before this migration get theirs as it runs, each its own.
ALTER TABLE planning.route ADD COLUMN IF NOT EXISTS page_id uuid NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS route_page_id ON planning.route (page_id);
