import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

const PREFIX = /^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)*$/;
const EXTENSION = /^[a-z0-9]+$/;

/** Lower-case hexadecimal SHA-256. */
export function sha256Hex(content: Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

/** The SHA-256 and the size of a file, read in a stream. */
export async function sha256OfFile(path: string): Promise<{ sha256: string; size: number }> {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of createReadStream(path)) {
    const bytes = chunk as Buffer;
    hash.update(bytes);
    size += bytes.byteLength;
  }
  return { sha256: hash.digest('hex'), size };
}

/**
 * What the keys under a prefix start with: the prefix and its slash, so that
 * `photos` does not also list `photos-archive`. A listing names its prefix:
 * an empty one would silently list nothing, since every key has a prefix.
 */
export function keysUnder(prefix: string): string {
  const named = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
  if (!PREFIX.test(named)) {
    throw new Error(
      `A listing names its prefix: lower-case segments of letters, digits and hyphens separated by "/"; got "${prefix}".`,
    );
  }

  return `${named}/`;
}

/**
 * The key of a content-addressed object (ADR-0010, point 5):
 * `<prefix>/<sha256>[.<extension>]`.
 */
export function contentKey(prefix: string, sha256: string, extension?: string): string {
  if (!PREFIX.test(prefix)) {
    throw new Error(
      `An object prefix is lower-case segments of letters, digits and hyphens separated by "/"; got "${prefix}".`,
    );
  }
  if (extension !== undefined && !EXTENSION.test(extension)) {
    throw new Error(
      `An object extension is lower-case letters and digits without a dot; got "${extension}".`,
    );
  }

  return `${prefix}/${sha256}${extension === undefined ? '' : `.${extension}`}`;
}
