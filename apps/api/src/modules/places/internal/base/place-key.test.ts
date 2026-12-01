import { describe, expect, it } from 'vitest';

import { issuedKeyOf } from './place-key.ts';

describe('issuedKeyOf', () => {
  it.each(['1', '42', '999999999999999999'])(
    'takes %s, a number the base can have issued',
    (id) => {
      expect(issuedKeyOf(id)).toBe(id);
    },
  );

  it.each(['', '0', '007', '-1', '1.5', '1e3', ' 1', 'place-1', '1; drop', '9999999999999999999'])(
    'takes "%s" for the identifier of nothing',
    (id) => {
      expect(issuedKeyOf(id)).toBeNull();
    },
  );
});
