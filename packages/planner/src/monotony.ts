import { type Ground, NONE } from './schedule.ts';

/**
 * How many stops of an order stand in a run of one kind beyond the length a
 * run may have (`RTE-15`): with a run length of three, five Places of one kind
 * in a row count two.
 *
 * A run is made of consecutive Places of the same kind. A Break ends it, and
 * so does a Place of another kind or of a kind the request asks for — such a
 * Place has no run kind and is never counted.
 */
export function runExcess(ground: Ground, order: readonly number[], runLength: number): number {
  let excess = 0;
  let kind = NONE;
  let length = 0;

  for (const stopIndex of order) {
    const runKind = ground.stops[stopIndex]?.runKind ?? NONE;
    length = runKind !== NONE && runKind === kind ? length + 1 : 1;
    kind = runKind;
    if (runKind !== NONE && length > runLength) excess += 1;
  }
  return excess;
}
