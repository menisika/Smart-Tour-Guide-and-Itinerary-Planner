import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { z } from 'zod';

import type { SourceFetch } from './source-client.ts';

/**
 * The answers recorded for the Sources of the fixed town (S1.3-03): what its
 * Source doubles serve in the local environment, which reaches no Source. An
 * index names, for each address a Source is asked at, the file that answers
 * it — or a file whose MD5 checksum answers it, as a Source publishes the
 * checksum of its extract beside it. An address the index does not name is
 * answered 404: nothing leaves the machine.
 *
 * Besides the readers of a seed, of a city file and of the recordings of
 * popularity, this is a file of the module that reads from the disk
 * (`.dependency-cruiser.cjs`): only what came with the image.
 */
const answerSchema = z.union([
  z.strictObject({
    address: z.url(),
    /** The file that is the answer, from the folder of the index. */
    file: z.string().min(1),
    mediaType: z.string().min(1),
  }),
  z.strictObject({
    address: z.url(),
    /** The file whose MD5 checksum is the answer, as `<checksum>  <name>`. */
    md5Of: z.string().min(1),
  }),
]);

const indexSchema = z.strictObject({
  about: z.string().optional(),
  answers: z.array(answerSchema),
});

/** An index of recorded answers that cannot be read. */
export class SourceRecordingsError extends Error {
  constructor(origin: string, problem: string) {
    super(`The recorded answers of the Sources at ${origin} cannot be read: ${problem}.`);
    this.name = 'SourceRecordingsError';
  }
}

export class RecordedSourceAnswers {
  private constructor(
    private readonly answers: ReadonlyMap<
      string,
      { readonly content: Uint8Array; readonly mediaType: string }
    >,
  ) {}

  /** Reads the index at the path and every file it names. */
  static async read(indexPath: string): Promise<RecordedSourceAnswers> {
    let index: z.infer<typeof indexSchema>;
    try {
      index = indexSchema.parse(JSON.parse(await readFile(indexPath, 'utf8')));
    } catch (error) {
      throw new SourceRecordingsError(
        indexPath,
        error instanceof Error ? error.message : String(error),
      );
    }
    const folder = dirname(indexPath);
    const answers = new Map<string, { content: Uint8Array; mediaType: string }>();
    for (const answer of index.answers) {
      if (answers.has(answer.address)) {
        throw new SourceRecordingsError(indexPath, `${answer.address} is answered twice`);
      }
      if ('file' in answer) {
        const content = new Uint8Array(await readFile(join(folder, answer.file)));
        answers.set(answer.address, { content, mediaType: answer.mediaType });
      } else {
        const of = new Uint8Array(await readFile(join(folder, answer.md5Of)));
        const checksum = createHash('md5').update(of).digest('hex');
        const name = answer.md5Of.split('/').at(-1) ?? answer.md5Of;
        answers.set(answer.address, {
          content: new TextEncoder().encode(`${checksum}  ${name}\n`),
          mediaType: 'text/plain',
        });
      }
    }
    return new RecordedSourceAnswers(answers);
  }

  /** The addresses answered, in ascending order. */
  addresses(): string[] {
    return [...this.answers.keys()].sort();
  }

  /** Answers a recorded address with its file, and any other with 404. */
  readonly fetch: SourceFetch = (url, init) => {
    init.signal?.throwIfAborted();
    const answer = this.answers.get(url);
    if (answer === undefined) {
      return Promise.resolve(new Response('not recorded', { status: 404 }));
    }
    return Promise.resolve(
      new Response(init.method === 'HEAD' ? null : answer.content.slice(), {
        status: 200,
        headers: { 'content-type': answer.mediaType },
      }),
    );
  };
}
