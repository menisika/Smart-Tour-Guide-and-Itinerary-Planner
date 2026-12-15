/**
 * The Place Story, written by a model from the Dossier alone (S1.11-01, the
 * generation of S1.4-03; `KNW-6`, `KNW-8`, `KNW-20`): the model is given the
 * facts of the Dossier, each under a short label, and answers sentences, each
 * saying whether it is factual and which facts it rests on.
 *
 * What it answers is held to the Dossier before it is kept:
 *
 * - a factual sentence that cites no fact, or a fact the Dossier does not
 *   have, is removed (`KNW-8`); a sentence that says it is not factual keeps
 *   no citation;
 * - with fewer than {@link LEAST_FACTUAL_SENTENCES} factual sentences left,
 *   the Story is withheld, and why is kept (`KNW-9`, its first part; the
 *   entailment check of ADR-0013 stays in S1.4-03);
 * - a Place with no fact gets no Story, and no model is asked (`KNW-6`).
 */
import { z } from 'zod';

import type {
  JsonSchema,
  LanguageModel,
} from '../../../../ports/language-model/language-model.port.ts';
import type { StoryLanguage } from '../sources/encyclopedia.ts';

/** The task, as the configuration of models names it (ADR-0004, point 13). */
export const STORY_TASK = 'story-writing';

/** A Story with fewer factual sentences than this is withheld. */
export const LEAST_FACTUAL_SENTENCES = 3;

const MAX_OUTPUT_TOKENS = 8000;

export const storyOutputSchema: JsonSchema = {
  type: 'object',
  properties: {
    sentences: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          factual: { type: 'boolean' },
          facts: { type: 'array', items: { type: 'string' } },
        },
        required: ['text', 'factual', 'facts'],
        additionalProperties: false,
      },
    },
  },
  required: ['sentences'],
  additionalProperties: false,
};

const storyOutput = z.object({
  sentences: z.array(
    z.object({ text: z.string(), factual: z.boolean(), facts: z.array(z.string()) }),
  ),
});

/** A fact of the Dossier as the writer is given it: its identifier and what it states. */
export interface DossierFact {
  readonly factId: string;
  /** Its statement in each language it has, the language of the Story first where it has it. */
  readonly statement: string;
}

export interface WrittenSentence {
  readonly text: string;
  /** The identifiers of the facts it rests on; empty for a sentence that is not factual. */
  readonly factIds: readonly string[];
}

export type StoryWriting =
  | {
      readonly outcome: 'written';
      readonly sentences: readonly WrittenSentence[];
      readonly rejected: number;
      readonly model: string;
      readonly modelVersion: string;
    }
  | {
      readonly outcome: 'withheld';
      readonly because: string;
      readonly rejected: number;
      readonly model: string;
      readonly modelVersion: string;
    };

const LANGUAGE_NAMES: Readonly<Record<StoryLanguage, string>> = {
  ru: 'Russian',
  en: 'English',
};

/** The label of the fact at `index` in what the model is given: F1, F2, … */
export function factLabel(index: number): string {
  return `F${String(index + 1)}`;
}

export function storyMessages(
  placeName: string,
  language: StoryLanguage,
  facts: readonly DossierFact[],
): { role: 'system' | 'user'; content: string }[] {
  const list = facts.map((fact, index) => `${factLabel(index)}: ${fact.statement}`).join('\n');
  return [
    {
      role: 'system',
      content: [
        `You are a warm, precise city guide. Write a short spoken story about a place in ${LANGUAGE_NAMES[language]}, for a person standing in front of it.`,
        'Use only the facts given; never add a date, a name, a number or an event they do not state, and never guess.',
        'Begin with the most surprising fact as a hook. Write 7 to 11 sentences, 130 to 200 words in all, in plain spoken language.',
        'Return the story as sentences. A sentence that states anything about the place, its history or its people is factual: set "factual" to true and list in "facts" the labels (F1, F2, …) of every fact it rests on.',
        'A sentence that only connects, addresses the listener or points ("Look up", "Let us go on") is not factual: set "factual" to false and leave "facts" empty.',
        'A sentence that is not factual describes nothing: no colour, material, shape, size, age, interior or feeling of the place that the facts do not state.',
        'Facts may be in another language; tell them in the language of the story, keeping names as that language writes them.',
      ].join(' '),
    },
    { role: 'user', content: `Place: ${placeName}\n\nFacts:\n${list}` },
  ];
}

/** Writes the Story of a Place in one language from its facts, and holds it to them. */
export async function writeStory(
  model: LanguageModel,
  placeName: string,
  language: StoryLanguage,
  facts: readonly DossierFact[],
): Promise<StoryWriting> {
  const answer = await model.complete({
    task: STORY_TASK,
    messages: storyMessages(placeName, language, facts),
    outputSchema: storyOutputSchema,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  });
  const made = { model: answer.model, modelVersion: answer.modelVersion };
  const parsed = storyOutput.safeParse(answer.output);
  if (!parsed.success) {
    return { outcome: 'withheld', because: 'the answer was not a story', rejected: 0, ...made };
  }
  const byLabel = new Map(facts.map((fact, index) => [factLabel(index), fact.factId]));
  const sentences: WrittenSentence[] = [];
  let rejected = 0;
  for (const sentence of parsed.data.sentences) {
    const text = sentence.text.trim();
    if (text === '') continue;
    if (!sentence.factual) {
      sentences.push({ text, factIds: [] });
      continue;
    }
    const cited = sentence.facts.map((label) => byLabel.get(label.trim().toUpperCase()));
    if (cited.length === 0 || cited.some((factId) => factId === undefined)) {
      rejected += 1;
      continue;
    }
    sentences.push({
      text,
      factIds: [...new Set(cited.filter((factId): factId is string => factId !== undefined))],
    });
  }
  const factual = sentences.filter((sentence) => sentence.factIds.length > 0).length;
  if (factual < LEAST_FACTUAL_SENTENCES) {
    return {
      outcome: 'withheld',
      because: `${String(factual)} factual sentences left of the answer, fewer than ${String(LEAST_FACTUAL_SENTENCES)}`,
      rejected,
      ...made,
    };
  }
  return { outcome: 'written', sentences, rejected, ...made };
}
