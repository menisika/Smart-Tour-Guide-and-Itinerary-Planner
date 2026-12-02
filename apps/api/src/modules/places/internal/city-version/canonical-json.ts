import { createHash } from 'node:crypto';

/**
 * The one way a part of a city version is turned into bytes, so that the same
 * content is the same bytes whenever and wherever it is built (ADR-0010,
 * points 4 and 5): object keys in the order of their code units, no white
 * space, UTF-8. A list keeps its order — the order of a list is content.
 */

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

function written(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    // `NaN` and the infinities have no JSON form: they would be written as `null`.
    if (!Number.isFinite(value)) throw new TypeError(`${String(value)} cannot be written as JSON.`);
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(written).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      // A key that holds nothing is left out, as `JSON.stringify` leaves it out.
      .filter(([, held]) => held !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, held]) => `${JSON.stringify(key)}:${written(held)}`);
    return `{${entries.join(',')}}`;
  }

  throw new TypeError(`A ${typeof value} cannot be written as JSON.`);
}

/** The value as canonical JSON. */
export function canonicalJson(value: Json): string {
  return written(value);
}

/** The value as the bytes of its canonical JSON. */
export function canonicalJsonBytes(value: Json): Uint8Array {
  return new TextEncoder().encode(written(value));
}

/** Lower-case hexadecimal SHA-256, as the object store names a blob. */
export function sha256Hex(content: Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}
