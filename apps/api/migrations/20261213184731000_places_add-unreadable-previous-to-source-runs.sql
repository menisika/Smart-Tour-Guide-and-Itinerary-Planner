-- Why a run of a Source could not read the snapshot in force before it
-- (S1.3-03, after its review). A snapshot in force whose object is gone from
-- the private bucket, or that is not a document of records, would otherwise
-- fail every later run of its Source over its area. Such a run fetches in
-- full instead, counts every record as added, and its line keeps the reason
-- here; `NULL` when the snapshot in force was read, or when there was none.
ALTER TABLE places.source_run ADD COLUMN IF NOT EXISTS previous_unreadable text;
