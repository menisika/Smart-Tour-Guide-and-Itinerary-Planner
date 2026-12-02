import { describe, expect, it } from 'vitest';

import { canonicalJson, canonicalJsonBytes, sha256Hex } from './canonical-json.ts';

describe('canonical JSON', () => {
  it('writes the keys of an object in one order, however it was put together', () => {
    const one = canonicalJson({ b: 1, a: { d: [3, 2, 1], c: 'x' } });
    const other = canonicalJson({ a: { c: 'x', d: [3, 2, 1] }, b: 1 });

    expect(one).toBe('{"a":{"c":"x","d":[3,2,1]},"b":1}');
    expect(other).toBe(one);
  });

  it('keeps the order of a list: it is content', () => {
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
  });

  it('writes text as UTF-8, a letter outside ASCII as itself', () => {
    expect(new TextDecoder().decode(canonicalJsonBytes({ name: 'Ĝardeno' }))).toBe(
      '{"name":"Ĝardeno"}',
    );
  });

  it('refuses a number that JSON cannot hold, instead of writing null for it', () => {
    expect(() => canonicalJson({ latitude: Number.NaN })).toThrow(TypeError);
  });

  it('hashes bytes as the object store does', () => {
    // The SHA-256 of nothing, as every table of test vectors gives it.
    expect(sha256Hex(new Uint8Array())).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });
});
