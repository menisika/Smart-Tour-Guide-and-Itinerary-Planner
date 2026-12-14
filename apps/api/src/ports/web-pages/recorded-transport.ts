import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { z } from 'zod';

import type { PageTransport, TransportAnswer } from './transport.ts';

/**
 * Pages recorded as files (`apps/api/fixtures/websites/recordings.json`):
 * what each address answered — a page with its status, its type and the file
 * that holds its text; a redirect; a host whose name does not resolve; a
 * request that never answered. An address the recordings do not name
 * answers 404, as a website without that page would.
 */
const recordingsSchema = z.strictObject({
  about: z.string(),
  answers: z.array(
    z.union([
      z.strictObject({
        address: z.url(),
        status: z.int().min(100).max(599),
        contentType: z.string().optional(),
        file: z.string().min(1).optional(),
        location: z.string().min(1).optional(),
      }),
      /** Every address of the host: its name does not resolve. */
      z.strictObject({ host: z.string().min(1), noSuchHost: z.literal(true) }),
      z.strictObject({ address: z.url(), timeout: z.literal(true) }),
    ]),
  ),
});

/** Reads the recordings once, when built, from what came with the image. */
export class RecordedTransport implements PageTransport {
  private readonly answers: z.infer<typeof recordingsSchema>['answers'];
  private readonly dir: string;

  constructor(path: string) {
    this.answers = recordingsSchema.parse(JSON.parse(readFileSync(path, 'utf8'))).answers;
    this.dir = dirname(resolve(path));
  }

  get(address: URL, request: { readonly limitBytes: number }): Promise<TransportAnswer> {
    const host = address.hostname.toLowerCase();
    if (this.answers.some((one) => 'host' in one && one.host.toLowerCase() === host)) {
      return Promise.resolve({ kind: 'no-such-host' });
    }
    const wanted = address.toString();
    const found = this.answers.find((one) => 'address' in one && one.address === wanted);
    if (found === undefined || !('address' in found)) {
      return Promise.resolve({
        kind: 'answer',
        status: 404,
        location: null,
        contentType: 'text/html',
        body: '',
      });
    }
    if ('timeout' in found) return Promise.resolve({ kind: 'timeout' });
    const text =
      found.file === undefined ? '' : readFileSync(resolve(this.dir, found.file), 'utf8');
    return Promise.resolve({
      kind: 'answer',
      status: found.status,
      location: found.location ?? null,
      contentType: found.contentType ?? null,
      body: Buffer.from(text, 'utf8').subarray(0, request.limitBytes).toString('utf8'),
    });
  }
}
