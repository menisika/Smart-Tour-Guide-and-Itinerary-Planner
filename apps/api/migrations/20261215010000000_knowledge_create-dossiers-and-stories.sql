-- The knowledge module (S1.11-01, brought forward from S1.4-01, S1.4-03 and
-- S1.4-09; KNW-4…8, KNW-15, KNW-20; ADR-0004, point 9; ADR-0011): what the
-- guide knows of a Place — its Dossier of atomic facts, each with the source
-- that confirms it, and its Story in each language, written by a model from
-- the Dossier alone.
--
-- A Place is named by its identifier in the places module; no key reaches
-- into another module's schema. The schema itself came with S1.3-05.

-- A source a Dossier's facts come from: the item of Wikidata (CC0) or an
-- article of Wikipedia in one language (CC BY-SA 4.0), at the revision read,
-- with the day it was read, its licence and the hash of what was read.
CREATE TABLE IF NOT EXISTS knowledge.source (
  source_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  place_id bigint NOT NULL,
  kind text NOT NULL,
  -- The language of an article; '' for the item of Wikidata.
  language text NOT NULL DEFAULT '',
  title text NOT NULL,
  url text NOT NULL,
  revision text,
  revised_on date,
  retrieved_on date NOT NULL,
  licence text NOT NULL,
  licence_url text NOT NULL,
  content_sha256 text NOT NULL,
  CONSTRAINT source_kind_known CHECK (kind IN ('wikidata', 'wikipedia')),
  CONSTRAINT source_one_per_place UNIQUE (place_id, kind, language)
);

-- An atomic fact (KNW-4): its statement in each language it is stated in,
-- `{"ru": "…", "en": "…"}`; the sentence of the article it was taken from,
-- or the property of the claim; and, for one a model took from an article,
-- that model and its version. A fact has a source, or it is not here
-- (KNW-5).
CREATE TABLE IF NOT EXISTS knowledge.fact (
  fact_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  place_id bigint NOT NULL,
  source_id bigint NOT NULL REFERENCES knowledge.source (source_id),
  statements jsonb NOT NULL,
  quote text,
  property text,
  model text,
  model_version text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fact_statements_object CHECK (jsonb_typeof(statements) = 'object')
);

CREATE INDEX IF NOT EXISTS fact_place ON knowledge.fact (place_id);

-- The Dossier of a Place: draft until a Curator verifies it, compiled once.
-- `extraction` says whether the facts of its articles are in it, or wait for
-- a model; the claims of its item are in it either way. `since` is the year
-- its item says it was built or founded, where it says one.
CREATE TABLE IF NOT EXISTS knowledge.dossier (
  place_id bigint PRIMARY KEY,
  state text NOT NULL DEFAULT 'draft',
  extraction text NOT NULL,
  since integer,
  compiled_at timestamptz NOT NULL,
  CONSTRAINT dossier_state_known CHECK (state IN ('draft', 'verified')),
  CONSTRAINT dossier_extraction_known CHECK (extraction IN ('done', 'waiting-for-model'))
);

-- The Place Story of a Place in one language (KNW-7, KNW-20): its sentences,
-- `[{"text": …, "factIds": ["…"]}]`, each factual one naming facts of the
-- Dossier (KNW-8); the model that wrote it and its version (ADR-0004,
-- point 9); its state for a Curator (KNW-15). A Story withheld — too few
-- factual sentences left once those without a fact were removed — is kept
-- with why and no sentences, so that it is not written again.
CREATE TABLE IF NOT EXISTS knowledge.story (
  place_id bigint NOT NULL,
  form text NOT NULL DEFAULT 'place',
  language text NOT NULL,
  outcome text NOT NULL,
  sentences jsonb,
  rejected integer NOT NULL DEFAULT 0,
  withheld_because text,
  model text NOT NULL,
  model_version text NOT NULL,
  state text NOT NULL DEFAULT 'not-verified',
  written_at timestamptz NOT NULL,
  PRIMARY KEY (place_id, form, language),
  CONSTRAINT story_form_known CHECK (form IN ('place')),
  CONSTRAINT story_outcome_known CHECK (outcome IN ('written', 'withheld')),
  CONSTRAINT story_state_known CHECK (state IN ('not-verified', 'verified')),
  CONSTRAINT story_written_has_sentences CHECK (
    (outcome = 'written' AND jsonb_typeof(sentences) = 'array')
    OR (outcome = 'withheld' AND withheld_because IS NOT NULL)
  )
);
