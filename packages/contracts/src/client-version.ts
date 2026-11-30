import { z } from 'zod';

import { errorEnvelopeSchema } from './errors.ts';

/**
 * Every request of a client states which client it is and its version
 * (ADR-0025, point 4), in one header:
 *
 *     x-promenade-client: mobile/1.4.0
 *
 * The API answers a version below the minimum for that kind of client with
 * the single code `client.update-required`, and a request to a JSON endpoint
 * without the header with `client.version-missing`.
 */
export const CLIENT_VERSION_HEADER = 'x-promenade-client';

/**
 * The three clients of ADR-0025: the application on a phone, the public web
 * (the same codebase, in a browser) and the internal console.
 */
export const clientKinds = ['mobile', 'web', 'console'] as const;
export const clientKindSchema = z.enum(clientKinds);
export type ClientKind = z.infer<typeof clientKindSchema>;

/** `major.minor.patch`, numbers only: the version a build was made with. */
export const clientVersionNumberSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/, 'major.minor.patch');

export interface ClientVersion {
  readonly kind: ClientKind;
  readonly version: string;
}

/** The value of the header for a client. */
export function formatClientVersion(client: ClientVersion): string {
  return `${client.kind}/${client.version}`;
}

/** Reads the header, or answers `null` when it is not of the form `<kind>/<major.minor.patch>`. */
export function parseClientVersion(header: string): ClientVersion | null {
  const [kind, version, ...rest] = header.trim().split('/');
  if (rest.length > 0 || kind === undefined || version === undefined) return null;

  const parsedKind = clientKindSchema.safeParse(kind);
  const parsedVersion = clientVersionNumberSchema.safeParse(version);
  return parsedKind.success && parsedVersion.success
    ? { kind: parsedKind.data, version: parsedVersion.data }
    : null;
}

/** Negative when `a` is older than `b`, zero when they are the same, positive when newer. */
export function compareClientVersions(a: string, b: string): number {
  const partsOf = (version: string) => version.split('.').map((part) => Number.parseInt(part, 10));
  const left = partsOf(a);
  const right = partsOf(b);

  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** The headers a client adds to every request of the API. */
export function clientVersionHeaders(client: ClientVersion): Readonly<Record<string, string>> {
  return { [CLIENT_VERSION_HEADER]: formatClientVersion(client) };
}

/**
 * Whether an answer of the API is the one "update required" answer. A client
 * checks this on every answer it reads and shows its plain message.
 */
export function isUpdateRequired(answer: unknown): boolean {
  const parsed = errorEnvelopeSchema.safeParse(answer);
  return parsed.success && parsed.data.error.code === 'client.update-required';
}
