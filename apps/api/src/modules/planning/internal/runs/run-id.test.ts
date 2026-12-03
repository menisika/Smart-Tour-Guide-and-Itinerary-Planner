import { z } from 'zod';
import { describe, expect, it } from 'vitest';

import { timeOrderedId } from './run-id.ts';

describe('the identifier of a run', () => {
  it('is a UUID of version 7 that begins with the millisecond it was made', () => {
    const id = timeOrderedId(Date.UTC(2026, 11, 3, 12, 0, 0, 123), new Uint8Array(10).fill(0xff));

    expect(z.uuid().safeParse(id).success).toBe(true);
    expect(id[14]).toBe('7');
    expect(['8', '9', 'a', 'b']).toContain(id[19]);
    expect(Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16)).toBe(
      Date.UTC(2026, 11, 3, 12, 0, 0, 123),
    );
  });

  it('orders as its bytes do: a later millisecond comes after an earlier one, whatever the rest', () => {
    const earlier = timeOrderedId(1_900_000_000_000, new Uint8Array(10).fill(0xff));
    const later = timeOrderedId(1_900_000_000_001, new Uint8Array(10).fill(0x00));

    expect(earlier < later).toBe(true);
  });

  it('differs from one call to the next', () => {
    expect(timeOrderedId(1_900_000_000_000)).not.toBe(timeOrderedId(1_900_000_000_000));
  });
});
