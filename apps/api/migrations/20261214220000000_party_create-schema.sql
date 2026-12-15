-- The schema of the party module (S1.11-01, the parts of S1.10-01 and
-- S1.10-04 a person sees): an Outing as an Organizer plans it, with its Party,
-- its Invitation, the answers of its members, the options planned for them,
-- the votes and the Organizer's choice (`PTY-1…12`; specification §3.5, §4.8).
--
-- Everything a Guest answered hangs on the Outing by a foreign key that
-- cascades: deleting the Outing deletes every answer and every vote with it
-- (`PTY-5`). `organizer_person_id` and `member.person_id` are identifiers of
-- tokens; no foreign key reaches into the schema of the identity module
-- (ADR-0003, point 5).
CREATE SCHEMA IF NOT EXISTS party;

-- An Outing with its Party. What the Organizer planned (`PTY-2`): the city,
-- when, for how long, the meeting point the Route starts and ends at, the
-- mode and the Travel Mode. Then where the Party stands (§3.5): the options
-- last planned for it — the stored Route request and its answer as the
-- planning module gave it, when, for which members, and whether they were
-- offered — and the Organizer's choice, which is a version of a saved Route
-- of the Organizer's collection.
CREATE TABLE IF NOT EXISTS party.outing (
  outing_id uuid PRIMARY KEY,
  organizer_person_id text NOT NULL,
  invitation_token text NOT NULL UNIQUE,
  city_id text NOT NULL,
  start_at bigint NOT NULL,
  duration_seconds integer NOT NULL,
  meeting_latitude double precision NOT NULL,
  meeting_longitude double precision NOT NULL,
  meeting_point_name text,
  mode text NOT NULL,
  travel_mode text NOT NULL,
  options_request_id uuid,
  options_response jsonb,
  options_request jsonb,
  options_planned_at bigint,
  options_offered boolean NOT NULL DEFAULT false,
  chosen_option_number integer,
  chosen_route_id uuid,
  chosen_version_id uuid,
  chosen_at bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT outing_organizer_length CHECK (char_length(organizer_person_id) BETWEEN 1 AND 128),
  CONSTRAINT outing_token_length CHECK (char_length(invitation_token) = 43),
  CONSTRAINT outing_start_not_negative CHECK (start_at >= 0),
  CONSTRAINT outing_duration_positive CHECK (duration_seconds > 0),
  CONSTRAINT outing_mode_known CHECK (mode IN ('guided', 'quiet')),
  CONSTRAINT outing_options_whole CHECK (
    (options_request_id IS NULL) = (options_response IS NULL)
    AND (options_request_id IS NULL) = (options_planned_at IS NULL)
  ),
  CONSTRAINT outing_choice_whole CHECK (
    (chosen_option_number IS NULL) = (chosen_route_id IS NULL)
    AND (chosen_option_number IS NULL) = (chosen_version_id IS NULL)
    AND (chosen_option_number IS NULL) = (chosen_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS outing_by_organizer ON party.outing (organizer_person_id, start_at);

-- An Invitation link the Organizer replaced (`PTY-12`), by the hash of its
-- token: it opens nothing, and says it was replaced. It goes with its Outing.
CREATE TABLE IF NOT EXISTS party.retired_invitation (
  token_hash text PRIMARY KEY,
  outing_id uuid NOT NULL REFERENCES party.outing (outing_id) ON DELETE CASCADE,
  retired_at timestamptz NOT NULL DEFAULT now()
);

-- A member of a Party (`PTY-6`: at most ten): the Organizer, who is a person,
-- and the Participants, who answer with no account and are known by a token
-- of their own, of which the server keeps the hash. `position` is the order
-- they joined in, the Organizer first; `language` is what everything is
-- shown to them in (`I18N-4`).
CREATE TABLE IF NOT EXISTS party.member (
  member_id uuid PRIMARY KEY,
  outing_id uuid NOT NULL REFERENCES party.outing (outing_id) ON DELETE CASCADE,
  position integer NOT NULL,
  role text NOT NULL,
  person_id text,
  token_hash text NOT NULL UNIQUE,
  name text NOT NULL,
  language text NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_role_known CHECK (role IN ('organizer', 'participant')),
  CONSTRAINT member_organizer_is_a_person CHECK (role <> 'organizer' OR person_id IS NOT NULL),
  CONSTRAINT member_name_length CHECK (char_length(name) BETWEEN 1 AND 40),
  CONSTRAINT member_position_in_party UNIQUE (outing_id, position)
);

-- A member's answer to the five questions (`PTY-4`), kept with the Outing
-- and deleted with it (`PTY-5`). The Wish is kept as written; `answered_at`
-- tells an answer that came after the options were planned (`PTY-11`).
CREATE TABLE IF NOT EXISTS party.answer (
  member_id uuid PRIMARY KEY REFERENCES party.member (member_id) ON DELETE CASCADE,
  liked_themes jsonb NOT NULL,
  dealbreakers jsonb NOT NULL,
  pace text NOT NULL,
  wish text,
  answered_at bigint NOT NULL,
  CONSTRAINT answer_wish_length CHECK (wish IS NULL OR char_length(wish) <= 300)
);

-- A member's vote on one option of the options planned (`PTY-10`), named by
-- the stored Route request: a recalculation leaves the old votes behind and
-- they are deleted with it (§4.8, rules).
CREATE TABLE IF NOT EXISTS party.vote (
  member_id uuid NOT NULL REFERENCES party.member (member_id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  option_number integer NOT NULL,
  side text NOT NULL,
  voted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, request_id, option_number),
  CONSTRAINT vote_side_known CHECK (side IN ('for', 'against'))
);
