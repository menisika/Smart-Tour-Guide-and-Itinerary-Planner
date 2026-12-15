/**
 * The facts of an article, split by a model (S1.11-01, the extraction of
 * S1.4-03; `KNW-4`, `KNW-5`): the model reads the lead of an article and
 * answers atomic facts, each with the sentence of the article it was taken
 * from. A fact is admitted only when that sentence is in the article as it
 * was read — the article is then its confirming source —; any other is
 * rejected and counted. The model and its version are kept with each fact
 * (ADR-0004, point 9).
 */
import { z } from 'zod';

import type {
  JsonSchema,
  LanguageModel,
} from '../../../../ports/language-model/language-model.port.ts';
import type { Article } from '../sources/encyclopedia.ts';

/** The task, as the configuration of models names it (ADR-0004, point 13). */
export const EXTRACTION_TASK = 'fact-extraction';

/** At most this many facts are taken from one article. */
export const MOST_FACTS_PER_ARTICLE = 24;

const MAX_OUTPUT_TOKENS = 6000;

/** What the model answers: strict, every field required, nothing else (ADR-0004, point 1). */
export const extractionOutputSchema: JsonSchema = {
  type: 'object',
  properties: {
    facts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          statement: { type: 'string' },
          sentence: { type: 'string' },
        },
        required: ['statement', 'sentence'],
        additionalProperties: false,
      },
    },
  },
  required: ['facts'],
  additionalProperties: false,
};

const extractionOutput = z.object({
  facts: z.array(z.object({ statement: z.string(), sentence: z.string() })),
});

export interface ExtractedFact {
  readonly statement: string;
  /** The sentence of the article, as the article has it. */
  readonly quote: string;
}

export interface Extraction {
  readonly admitted: readonly ExtractedFact[];
  /** Facts whose sentence is not in the article, or that say nothing: not admitted (`KNW-5`). */
  readonly rejected: number;
  readonly model: string;
  readonly modelVersion: string;
}

const INSTRUCTIONS: Readonly<Record<string, string>> = {
  ru: 'Пиши каждое утверждение по-русски.',
  en: 'Write every statement in English.',
};

/** The messages of the task: only the article's text and its title (ADR-0004, point 10). */
export function extractionMessages(
  article: Article,
): { role: 'system' | 'user'; content: string }[] {
  return [
    {
      role: 'system',
      content: [
        'You split the lead of an encyclopedia article about a place into atomic facts for a city guide.',
        'An atomic fact states one thing: a date, a person, a name, an event, a feature of the place.',
        'Take only what the text states; add nothing, infer nothing, keep numbers and names exact.',
        'For each fact, copy into "sentence" the one sentence of the text it comes from, character for character.',
        'Leave out pronunciation, coordinates and statements about other places.',
        `Give at most ${String(MOST_FACTS_PER_ARTICLE)} facts, the most interesting to a visitor first.`,
        INSTRUCTIONS[article.language] ?? INSTRUCTIONS['en'] ?? '',
      ].join(' '),
    },
    { role: 'user', content: `Article: ${article.title}\n\n${article.text}` },
  ];
}

/** Text compared as a reader sees it: stress marks, spaces and the kinds of quotes and dashes set aside. */
export function comparable(text: string): string {
  return text
    .normalize('NFC')
    .replace(/́/g, '')
    .replace(/[«»„“”"]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Splits the lead of an article into facts, and admits those whose sentence the article has. */
export async function extractFacts(model: LanguageModel, article: Article): Promise<Extraction> {
  const answer = await model.complete({
    task: EXTRACTION_TASK,
    messages: extractionMessages(article),
    outputSchema: extractionOutputSchema,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  });
  const parsed = extractionOutput.safeParse(answer.output);
  const facts = parsed.success ? parsed.data.facts : [];
  const text = comparable(article.text);
  const admitted: ExtractedFact[] = [];
  const seen = new Set<string>();
  let rejected = parsed.success ? 0 : 1;
  for (const fact of facts.slice(0, MOST_FACTS_PER_ARTICLE)) {
    const statement = fact.statement.trim();
    const quote = fact.sentence.trim();
    const key = comparable(statement);
    if (
      statement.length < 3 ||
      statement.length > 600 ||
      quote.length < 3 ||
      !text.includes(comparable(quote)) ||
      seen.has(key)
    ) {
      rejected += 1;
      continue;
    }
    seen.add(key);
    admitted.push({ statement, quote });
  }
  return { admitted, rejected, model: answer.model, modelVersion: answer.modelVersion };
}
