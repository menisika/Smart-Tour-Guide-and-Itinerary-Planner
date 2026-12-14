import { describe, expect, it } from 'vitest';

import { gatheringFiles } from './gathering-files.ts';
import { RunTally } from './run-tally.ts';

const limits = { closures: 20, areaShare: { perMille: 50, minimumPlaces: 10 } };

/** A tally over `count` Places that were there before, `p1`…, all in one area but those given. */
function tally(count: number, areas: Readonly<Record<string, string | null>> = {}): RunTally {
  const ids = Array.from({ length: count }, (_, index) => `p${String(index + 1)}`);
  return new RunTally(
    new Set(ids),
    new Map(ids.map((id) => [id, areas[id] === undefined ? 'old-town' : areas[id]])),
  );
}

describe('the limits of one run (ADR-0031, point 12)', () => {
  it('holds a run that would close more Places than the limit, wherever they are', () => {
    const run = tally(
      400,
      Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`p${String(i + 1)}`, null])),
    );
    for (let index = 1; index <= 21; index += 1) {
      run.changed(`p${String(index)}`, 'status', 'permanently-closed');
    }
    const verdict = run.verdict(limits);
    expect(verdict).toMatchObject({
      hold: true,
      closures: 21,
      over: { closures: true, share: false },
    });
    expect(verdict.would.closures).toBe(21);
  });

  it('lets twenty closures pass: the limit is "more than"', () => {
    const run = tally(
      400,
      Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`p${String(i + 1)}`, null])),
    );
    for (let index = 1; index <= 20; index += 1) {
      run.changed(`p${String(index)}`, 'status', 'temporarily-closed');
    }
    expect(run.verdict(limits).hold).toBe(false);
  });

  it('holds a run that would change more than the share of an area, counted by Place', () => {
    const run = tally(100);
    // Eleven Places of a hundred: 110 per mille, over 50; the hours and a name of one Place are one Place.
    for (let index = 1; index <= 11; index += 1) {
      run.changed(`p${String(index)}`, 'openingHours', { openingHours: 'Mo-Su 10:00-18:00' });
    }
    run.changed('p1', 'name:en', { name: 'A', origin: 'source', local: false });
    const verdict = run.verdict(limits);
    expect(verdict).toMatchObject({
      hold: true,
      closures: 0,
      area: { areaId: 'old-town', places: 100, changed: 11, perMille: 110 },
      over: { closures: false, share: true },
    });
    expect(verdict.would).toMatchObject({ hours: 11, names: 1, closures: 0 });
  });

  it('does not count the share where the run changes fewer Places than the minimum', () => {
    const run = tally(20);
    // Nine of twenty is 450 per mille, but nine is under the minimum of ten.
    for (let index = 1; index <= 9; index += 1) run.changed(`p${String(index)}`, 'kindId', 'venue');
    const verdict = run.verdict(limits);
    expect(verdict.hold).toBe(false);
    expect(verdict.area).toMatchObject({ changed: 9, perMille: 450 });
  });

  it('never holds the first gathering: a Place that had no record changes nothing that was there', () => {
    const run = new RunTally(new Set(), new Map([['p1', 'old-town']]));
    for (let index = 1; index <= 50; index += 1) {
      run.changed(`p${String(index)}`, 'status', 'permanently-closed');
    }
    run.made(50);
    const verdict = run.verdict(limits);
    expect(verdict).toMatchObject({ hold: false, closures: 0, area: null });
    expect(verdict.would.created).toBe(50);
  });

  it('does not count a Place closed already as closed again', () => {
    const ids = ['p1', 'p2'];
    const run = new RunTally(
      new Set(ids),
      new Map(ids.map((id) => [id, null])),
      new Map([
        ['p1', 'permanently-closed'],
        ['p2', 'open'],
      ]),
    );
    run.changed('p1', 'status', 'temporarily-closed');
    run.changed('p2', 'status', 'temporarily-closed');
    const verdict = run.verdict(limits);
    expect(verdict.closures).toBe(1);
    expect(verdict.would).toMatchObject({ closures: 1, other: 1 });
  });

  it('counts a Place that moved away as a closure and as a move, not as a closure alone', () => {
    const run = tally(30, { p30: null });
    run.moved('p1');
    run.changed('p1', 'status', 'permanently-closed');
    run.changed('p2', 'status', 'temporarily-closed');
    const verdict = run.verdict(limits);
    expect(verdict.closures).toBe(2);
    expect(verdict.would).toMatchObject({ closures: 1, moves: 1 });
  });

  it('shows the area whose share counts, not a smaller one with a larger share under the minimum', () => {
    const run = tally(130, {
      ...Object.fromEntries(
        Array.from({ length: 10 }, (_, i) => [`p${String(121 + i)}`, 'square']),
      ),
    });
    for (let index = 1; index <= 12; index += 1) run.changed(`p${String(index)}`, 'tags', {});
    for (let index = 121; index <= 125; index += 1) run.changed(`p${String(index)}`, 'tags', {});
    const verdict = run.verdict(limits);
    expect(verdict.area).toMatchObject({
      areaId: 'old-town',
      changed: 12,
      places: 120,
      perMille: 100,
    });
    expect(verdict.hold).toBe(true);
  });

  it('reads its limits from the data of the image', async () => {
    expect(await gatheringFiles.readRunLimits()).toMatchObject({
      closures: 20,
      areaShare: { perMille: 50, minimumPlaces: 10 },
    });
  });
});
