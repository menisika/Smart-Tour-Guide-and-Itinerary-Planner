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
 * checksum of its extract beside it. An interface whose addresses carry a
 * query — the query service of Wikidata, its Action API — is answered by an
 * endpoint and the parameters a request must carry, whatever else it asks
 * (S1.3-04). An address the index does not name is answered 404: nothing
 * leaves the machine.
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
  z.strictObject({
    /** The address without its query: every request to it whose query carries `parameters`. */
    endpoint: z.url(),
    parameters: z.record(z.string(), z.string()).default({}),
    file: z.string().min(1),
    mediaType: z.string().min(1),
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

interface RecordedAnswer {
  readonly content: Uint8Array;
  readonly mediaType: string;
}

interface EndpointAnswer extends RecordedAnswer {
  readonly endpoint: string;
  readonly parameters: Readonly<Record<string, string>>;
}

export class RecordedSourceAnswers {
  private constructor(
    private readonly answers: ReadonlyMap<string, RecordedAnswer>,
    private readonly endpoints: readonly EndpointAnswer[] = [],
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
    const endpoints: EndpointAnswer[] = [];
    for (const answer of index.answers) {
      if ('endpoint' in answer) {
        endpoints.push({
          endpoint: answer.endpoint,
          parameters: answer.parameters,
          content: new Uint8Array(await readFile(join(folder, answer.file))),
          mediaType: answer.mediaType,
        });
        continue;
      }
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
    return new RecordedSourceAnswers(answers, endpoints);
  }

  /** The addresses answered, in ascending order; an endpoint, as itself. */
  addresses(): string[] {
    return [...this.answers.keys(), ...this.endpoints.map((one) => one.endpoint)].sort();
  }

  /** The answer of an address: the file recorded at it, else the first endpoint whose parameters it carries. */
  private answerOf(url: string): RecordedAnswer | undefined {
    const exact = this.answers.get(url);
    if (exact !== undefined) return exact;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return undefined;
    }
    const endpoint = `${parsed.origin}${parsed.pathname}`;
    return this.endpoints.find(
      (one) =>
        one.endpoint === endpoint &&
        Object.entries(one.parameters).every(
          ([name, value]) => parsed.searchParams.get(name) === value,
        ),
    );
  }

  /** Answers a recorded address with its file, and any other with 404. */
  readonly fetch: SourceFetch = (url, init) => {
    init.signal?.throwIfAborted();
    const answer = this.answerOf(url);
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
