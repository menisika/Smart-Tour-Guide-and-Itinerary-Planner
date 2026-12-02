import { type Dealbreaker, dealbreakerFlags, dealbreakers } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { exclusionRule } from './exclude.ts';
import { memberOf, placeOf, problemOf } from './testing/problems.ts';

const forbidding = (...lists: Dealbreaker[][]) => ({
  members: lists.map((list, index) =>
    memberOf({ memberId: `member-${index}`, dealbreakers: list }),
  ),
});

describe('what leaves a Place out before the search', () => {
  it('leaves an ordinary Place in', () => {
    const place = placeOf('place-1');

    expect(exclusionRule(problemOf([place]))(place)).toEqual([]);
  });

  it.each(dealbreakers)('the Dealbreaker %s leaves out a Place with its flag', (dealbreaker) => {
    const flag = dealbreakerFlags[dealbreaker];
    const flagged =
      flag === 'inside'
        ? placeOf('place-1', { experience: 'inside' })
        : placeOf('place-1', { flags: { [flag]: true } });
    const clean = placeOf('place-2');
    const others = dealbreakers.filter((other) => other !== dealbreaker);

    const rule = exclusionRule(problemOf([flagged, clean], { party: forbidding([dealbreaker]) }));
    expect(rule(flagged)).toEqual([{ reason: 'dealbreaker', dealbreaker }]);
    expect(rule(clean)).toEqual([]);

    // The flag alone excludes nothing: only the Dealbreaker that reads it does.
    const withOthers = exclusionRule(problemOf([flagged], { party: forbidding(others) }));
    expect(withOthers(flagged)).toEqual([]);
  });

  it('applies the Dealbreaker of any member to the whole Party, each named once', () => {
    const place = placeOf('place-1', { flags: { alcohol: true, religious: true } });
    const party = forbidding([], ['no-religious', 'no-alcohol'], ['no-alcohol']);

    expect(exclusionRule(problemOf([place], { party }))(place)).toEqual([
      { reason: 'dealbreaker', dealbreaker: 'no-alcohol' },
      { reason: 'dealbreaker', dealbreaker: 'no-religious' },
    ]);
  });

  it('leaves out a permanently closed Place, inside or outside', () => {
    const outside = placeOf('place-1', { status: 'permanently-closed' });
    const inside = placeOf('place-2', { status: 'permanently-closed', experience: 'inside' });
    const rule = exclusionRule(problemOf([outside, inside]));

    expect(rule(outside)).toEqual([{ reason: 'permanently-closed' }]);
    expect(rule(inside)).toEqual([{ reason: 'permanently-closed' }]);
  });

  it('leaves out a temporarily closed Place visited inside, and keeps one seen from outside', () => {
    const inside = placeOf('place-1', { status: 'temporarily-closed', experience: 'inside' });
    const outside = placeOf('place-2', { status: 'temporarily-closed' });
    const rule = exclusionRule(problemOf([inside, outside]));

    expect(rule(inside)).toEqual([{ reason: 'temporarily-closed-inside' }]);
    expect(rule(outside)).toEqual([]);
  });

  it('leaves out a Place visited inside when going inside is not allowed', () => {
    const inside = placeOf('place-1', { experience: 'inside' });
    const outside = placeOf('place-2');

    const refused = exclusionRule(problemOf([inside, outside], { allowInside: false }));
    expect(refused(inside)).toEqual([{ reason: 'inside-not-allowed' }]);
    expect(refused(outside)).toEqual([]);

    expect(exclusionRule(problemOf([inside], { allowInside: true }))(inside)).toEqual([]);
  });

  it('leaves out a Place visited inside with unknown hours when the person excluded them', () => {
    const unknownInside = placeOf('place-1', { experience: 'inside' });
    const knownInside = placeOf('place-2', {
      experience: 'inside',
      hours: { confidence: 'known', intervals: [] },
    });
    const unknownOutside = placeOf('place-3');
    const candidates = [unknownInside, knownInside, unknownOutside];

    const excluding = exclusionRule(problemOf(candidates, { excludeUnknownHours: true }));
    expect(excluding(unknownInside)).toEqual([{ reason: 'unknown-hours-excluded' }]);
    expect(excluding(knownInside)).toEqual([]);
    expect(excluding(unknownOutside)).toEqual([]);

    const allowing = exclusionRule(problemOf(candidates, { excludeUnknownHours: false }));
    expect(allowing(unknownInside)).toEqual([]);
  });

  describe('a kind left out by default', () => {
    const plaque = placeOf('place-1', { kind: 'kind-left-out', excludedByDefault: true });

    it('is left out of a request that does not ask for it', () => {
      expect(exclusionRule(problemOf([plaque]))(plaque)).toEqual([
        { reason: 'kind-not-requested' },
      ]);
      expect(
        exclusionRule(problemOf([plaque], { requestedKindIds: ['kind-other'] }))(plaque),
      ).toEqual([{ reason: 'kind-not-requested' }]);
    });

    it('is let in when the request asks for the kind by name', () => {
      const asking = problemOf([plaque], { requestedKindIds: ['kind-other', 'kind-left-out'] });

      expect(exclusionRule(asking)(plaque)).toEqual([]);
    });

    it('is let in when the person pinned the Place: a pin asks for it', () => {
      expect(exclusionRule(problemOf([plaque], { pinnedPlaceIds: ['place-1'] }))(plaque)).toEqual(
        [],
      );
    });
  });

  it('lets no pin lift a hard condition', () => {
    const place = placeOf('place-1', {
      experience: 'inside',
      status: 'permanently-closed',
      flags: { paidEntry: true },
    });
    const problem = problemOf([place], {
      pinnedPlaceIds: ['place-1'],
      allowInside: false,
      excludeUnknownHours: true,
      party: forbidding(['no-paid-entry']),
    });

    expect(exclusionRule(problem)(place)).toEqual([
      { reason: 'permanently-closed' },
      { reason: 'inside-not-allowed' },
      { reason: 'unknown-hours-excluded' },
      { reason: 'dealbreaker', dealbreaker: 'no-paid-entry' },
    ]);
  });
});
