-- The Narrations of Stories (S1.11-01; KNW-11; ADR-0014): the audio of each
-- sentence of a Place Story, in its language and voice, kept in the public
-- bucket. One file per sentence, so that the text follows the audio exactly.
CREATE TABLE IF NOT EXISTS knowledge.narration (
  place_id bigint NOT NULL,
  language text NOT NULL,
  sentence_index integer NOT NULL,
  voice text NOT NULL,
  -- The text spoken, so that a Story written again is narrated again.
  spoken text NOT NULL,
  audio_key text NOT NULL,
  audio_sha256 text NOT NULL,
  duration_ms integer NOT NULL,
  made_at timestamptz NOT NULL,
  PRIMARY KEY (place_id, language, sentence_index),
  CONSTRAINT narration_sentence_index_not_negative CHECK (sentence_index >= 0)
);
