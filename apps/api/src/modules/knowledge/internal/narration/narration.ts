import { type Database, sql } from '../../../../platform/database/index.ts';
import type { ObjectStore } from '../../../../ports/object-store/index.ts';
import type { SpeechLanguage } from '../../../../ports/speech-language.ts';
import type { SpeechSynthesis } from '../../../../ports/speech-synthesis/speech-synthesis.port.ts';
import type { PlaceCardsApi } from '../../../places/index.ts';
import type { KnowledgeStore } from '../knowledge-store.ts';

/** Where the audio of Narrations lies in the public bucket. */
const NARRATIONS_PREFIX = 'narrations';

/** What one run of Narration did (`job demo-area <area> voice`). */
export interface NarrationReport {
  /** Stories narrated in this run, sentences spoken, and Stories narrated before, left alone. */
  readonly narrated: number;
  readonly sentences: number;
  readonly alreadyNarrated: number;
  /** Languages with a Story but no voice configured, so not narrated. */
  readonly noVoice: readonly string[];
  /** Why the run ended before its last Story — the synthesiser that did not answer — or `null`. */
  readonly stopped: string | null;
}

/** The audio of the sentences of one Story, in order: a link and a length each, and the voice. */
export interface StoryNarration {
  readonly voice: string;
  readonly sentences: readonly { readonly url: string; readonly durationMs: number }[];
}

/** A sentence's length when the engine does not say: about fourteen characters a second. */
const estimatedMs = (text: string): number => Math.max(800, Math.round(text.length * 70));

interface NarrationParts {
  readonly database: Database;
  readonly places: PlaceCardsApi;
  readonly store: KnowledgeStore;
  readonly speech: SpeechSynthesis;
  readonly files: ObjectStore;
  /** The voice of each language (configuration, ADR-0014, point 3). */
  readonly voices: Readonly<Record<string, string>>;
}

const isSpeechLanguage = (language: string): language is SpeechLanguage =>
  language === 'ru' || language === 'en';

/**
 * The Narration of Place Stories (S1.11-01, brought forward from S1.5-01;
 * `KNW-11`; ADR-0014): each sentence of a written Story is spoken through the
 * speech port in the voice configuration gives its language, and its audio is
 * kept in the public bucket under the hash of its content. A sentence whose
 * text and voice are those narrated before is left alone, so a second run
 * speaks nothing; a Story written again is narrated again.
 */
export class Narration {
  constructor(private readonly parts: NarrationParts) {}

  async narrate(request: {
    readonly cityId: string;
    readonly items: readonly string[];
    readonly now: Date;
  }): Promise<NarrationReport> {
    const { places, store, speech, files, voices } = this.parts;
    const found = await places.placesWithItems(request.cityId, request.items);
    let narrated = 0;
    let sentences = 0;
    let alreadyNarrated = 0;
    const noVoice = new Set<string>();
    for (const place of found) {
      for (const story of await store.stories(place.placeId)) {
        const voice = voices[story.language];
        if (voice === undefined || !isSpeechLanguage(story.language)) {
          noVoice.add(story.language);
          continue;
        }
        const before = await this.spoken(place.placeId, story.language);
        const due = story.sentences
          .map((sentence, index) => ({ text: sentence.text, index }))
          .filter(({ text, index }) => {
            const was = before.get(index);
            return was?.spoken !== text || was.voice !== voice;
          });
        if (due.length === 0 && before.size === story.sentences.length) {
          alreadyNarrated += 1;
          continue;
        }
        for (const { text, index } of due) {
          let audio: Uint8Array;
          let durationMs: number;
          try {
            const spoken = await speech.synthesize({
              text,
              language: story.language,
              voice,
              pronunciationHints: [],
            });
            audio = spoken.audio;
            durationMs = spoken.durationMs ?? estimatedMs(text);
          } catch (error) {
            return {
              narrated,
              sentences,
              alreadyNarrated,
              noVoice: [...noVoice].sort(),
              stopped: error instanceof Error ? error.message : String(error),
            };
          }
          const stored = await files.put({
            bucket: 'public',
            prefix: NARRATIONS_PREFIX,
            content: audio,
            mediaType: 'audio/mp4',
            extension: 'm4a',
          });
          await this.parts.database.query(sql`
            insert into knowledge.narration
              (place_id, language, sentence_index, voice, spoken, audio_key, audio_sha256,
               duration_ms, made_at)
            values (${place.placeId}::bigint, ${story.language}, ${index}, ${voice}, ${text},
                    ${stored.key}, ${stored.sha256}, ${durationMs}, ${request.now})
            on conflict (place_id, language, sentence_index) do update
               set voice = excluded.voice, spoken = excluded.spoken, audio_key = excluded.audio_key,
                   audio_sha256 = excluded.audio_sha256, duration_ms = excluded.duration_ms,
                   made_at = excluded.made_at
          `);
          sentences += 1;
        }
        await this.parts.database.query(sql`
          delete from knowledge.narration
           where place_id = ${place.placeId}::bigint and language = ${story.language}
             and sentence_index >= ${story.sentences.length}
        `);
        narrated += 1;
      }
    }
    return { narrated, sentences, alreadyNarrated, noVoice: [...noVoice].sort(), stopped: null };
  }

  /**
   * The Narration of each Story of a Place that is whole — every sentence
   * spoken, the text it spoke still the Story's —, by language.
   */
  async narrationsOf(
    placeId: string,
    stories: readonly {
      readonly language: string;
      readonly sentences: readonly { readonly text: string }[];
    }[],
  ): Promise<ReadonlyMap<string, StoryNarration>> {
    const narrations = new Map<string, StoryNarration>();
    if (!/^[1-9][0-9]{0,18}$/.test(placeId)) return narrations;
    for (const story of stories) {
      const spoken = await this.spoken(placeId, story.language);
      const rows = story.sentences.map((sentence, index) => {
        const row = spoken.get(index);
        return row?.spoken === sentence.text ? row : undefined;
      });
      const voice = rows[0]?.voice;
      if (voice === undefined || rows.some((row) => row?.voice !== voice)) continue;
      narrations.set(story.language, {
        voice,
        sentences: rows.map((row) => ({
          url: this.parts.files.publicLink(row?.audioKey ?? ''),
          durationMs: row?.durationMs ?? 1,
        })),
      });
    }
    return narrations;
  }

  private async spoken(
    placeId: string,
    language: string,
  ): Promise<
    ReadonlyMap<number, { spoken: string; voice: string; audioKey: string; durationMs: number }>
  > {
    const found = await this.parts.database.query<{
      sentence_index: number;
      spoken: string;
      voice: string;
      audio_key: string;
      duration_ms: number;
    }>(sql`
      select sentence_index, spoken, voice, audio_key, duration_ms
        from knowledge.narration
       where place_id = ${placeId}::bigint and language = ${language}
    `);
    return new Map(
      found.rows.map((row) => [
        row.sentence_index,
        {
          spoken: row.spoken,
          voice: row.voice,
          audioKey: row.audio_key,
          durationMs: row.duration_ms,
        },
      ]),
    );
  }
}
