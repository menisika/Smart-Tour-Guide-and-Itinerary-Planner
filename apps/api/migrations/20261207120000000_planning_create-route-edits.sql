-- Editing a saved Route (`EDT-1…5`, `EDT-8`; ADR-0009, point 5, as amended on
-- 6 December 2026; S1.2-02).

-- What the edits of an offered Route are computed with (`routeEditGroundSchema`):
-- its planning problem reduced to its stops and a few spare Places, with the
-- travel times among them, and how the spare Places are shown. A saved
-- version holds it. Null for a Route offered before it was kept: the server
-- fills it in on the first edit of a version saved from such a Route.
ALTER TABLE planning.offered_route ADD COLUMN IF NOT EXISTS travel jsonb;

-- An edit the server computed because it needs the data of the city — a
-- Place added from the map, a Custom Place, a rebuild around the pinned
-- Places — or because the version it was asked on carried nothing to compute
-- with (`routeEditAnswerSchema`). It is kept for the entry "Route version
-- edited" that adopts it by `edit_id`; until then it is nobody's, and it
-- names no person. The Route it gives is the whole of `edited`
-- (`routeEditedSchema`); `base_version_id` and `base_route` are the version it
-- was computed on, as the device sent it, which the adopting entry must name
-- as its parent.
CREATE TABLE IF NOT EXISTS planning.route_edit (
  edit_id uuid PRIMARY KEY,
  base_version_id uuid NOT NULL,
  base_route jsonb NOT NULL,
  edit jsonb NOT NULL,
  edited jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
