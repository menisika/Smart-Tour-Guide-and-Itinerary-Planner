/**
 * A seeded source of whole numbers, so that a script — its actions, its
 * batches and its faults — is the same for the same seed on every machine,
 * and a failure is repeated by naming its seed.
 */
export interface Random {
  /** A whole number from `min` to `max`, both included. */
  int(min: number, max: number): number;
  /** `true` in `percent` cases of a hundred. */
  chance(percent: number): boolean;
  pick<Item>(items: readonly Item[]): Item;
  /** A version 4 UUID. */
  uuid(): string;
}

/** SplitMix32: small, fast, and good enough to choose actions and faults. */
export function seededRandom(seed: number): Random {
  let state = seed | 0;
  const next = (): number => {
    state = (state + 0x9e3779b9) | 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 16), 0x21f0aaad);
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97);
    return (mixed ^ (mixed >>> 15)) >>> 0;
  };
  const hex = (digits: number): string =>
    next()
      .toString(16)
      .padStart(8, '0')
      .slice(8 - digits);

  const random: Random = {
    int(min, max) {
      if (max < min) throw new RangeError(`An empty range: ${min}..${max}.`);
      return min + (next() % (max - min + 1));
    },
    chance(percent) {
      return random.int(1, 100) <= percent;
    },
    pick(items) {
      const item = items[random.int(0, items.length - 1)];
      if (item === undefined) throw new RangeError('Nothing to pick from.');
      return item;
    },
    uuid() {
      const variant = '89ab'.charAt(random.int(0, 3));
      return `${hex(8)}-${hex(4)}-4${hex(3)}-${variant}${hex(3)}-${hex(8)}${hex(4)}`;
    },
  };
  return random;
}
