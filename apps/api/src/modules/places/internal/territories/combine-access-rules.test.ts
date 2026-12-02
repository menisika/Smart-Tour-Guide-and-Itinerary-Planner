import { describe, expect, it } from 'vitest';

import type { AccessLevel, AccessRules } from '../../places.api.ts';
import { combineAccessRules } from './combine-access-rules.ts';

const nothingKnown: AccessRules = {
  openingHours: null,
  hoursConfidence: 'unknown',
  price: null,
  ticketRequired: null,
};

function level(placeId: string, rules: Partial<AccessRules> | null): AccessLevel {
  return { placeId, rules: rules === null ? null : { ...nothingKnown, ...rules } };
}

describe('combineAccessRules', () => {
  it('is the rules of the Place alone when no Territory is above it', () => {
    const own = level('7', {
      openingHours: 'Tu-Su 10:00-20:00',
      hoursConfidence: 'known',
      price: { amountMinor: 1500, currency: 'XTS' },
      ticketRequired: true,
    });

    expect(combineAccessRules([own])).toEqual({
      placeId: '7',
      levels: [own],
      prices: [{ amountMinor: 1500, currency: 'XTS' }],
      pricesComplete: true,
      ticketRequired: true,
    });
  });

  it('keeps the levels in the order given, each with its own rules as written', () => {
    const levels = [
      level('3', { openingHours: 'Tu-Su 09:00-18:00', hoursConfidence: 'known' }),
      level('2', null),
      level('1', { openingHours: 'not hours at all', hoursConfidence: 'unknown' }),
    ] as const;

    const combined = combineAccessRules(levels);

    expect(combined.placeId).toBe('3');
    expect(combined.levels).toEqual(levels);
  });

  describe('prices', () => {
    it('add up down the tree', () => {
      const combined = combineAccessRules([
        level('3', { price: { amountMinor: 700, currency: 'XTS' } }),
        level('2', { price: { amountMinor: 1500, currency: 'XTS' } }),
        level('1', { price: { amountMinor: 250, currency: 'XTS' } }),
      ]);

      expect(combined.prices).toEqual([{ amountMinor: 2450, currency: 'XTS' }]);
      expect(combined.pricesComplete).toBe(true);
    });

    it('are one total per currency, in the order of the codes', () => {
      const combined = combineAccessRules([
        level('3', { price: { amountMinor: 700, currency: 'XTS' } }),
        level('2', { price: { amountMinor: 40, currency: 'XBA' } }),
        level('1', { price: { amountMinor: 300, currency: 'XTS' } }),
      ]);

      expect(combined.prices).toEqual([
        { amountMinor: 40, currency: 'XBA' },
        { amountMinor: 1000, currency: 'XTS' },
      ]);
    });

    it('count a known free entry: the total is zero, not missing', () => {
      const combined = combineAccessRules([
        level('2', { price: { amountMinor: 0, currency: 'XTS' } }),
        level('1', { price: { amountMinor: 0, currency: 'XTS' } }),
      ]);

      expect(combined.prices).toEqual([{ amountMinor: 0, currency: 'XTS' }]);
      expect(combined.pricesComplete).toBe(true);
    });

    it('are a floor when a level has rules and no known price', () => {
      const combined = combineAccessRules([
        level('2', { price: { amountMinor: 700, currency: 'XTS' } }),
        level('1', { price: null }),
      ]);

      expect(combined.prices).toEqual([{ amountMinor: 700, currency: 'XTS' }]);
      expect(combined.pricesComplete).toBe(false);
    });

    it('are a floor when a level states no rules at all', () => {
      const combined = combineAccessRules([
        level('2', { price: { amountMinor: 700, currency: 'XTS' } }),
        level('1', null),
      ]);

      expect(combined.prices).toEqual([{ amountMinor: 700, currency: 'XTS' }]);
      expect(combined.pricesComplete).toBe(false);
    });

    it('are empty when no level has a known price', () => {
      const combined = combineAccessRules([level('2', null), level('1', { price: null })]);

      expect(combined.prices).toEqual([]);
      expect(combined.pricesComplete).toBe(false);
    });
  });

  describe('a ticket', () => {
    it('is required when any level needs one, whatever the others say', () => {
      for (const others of [false, null]) {
        expect(
          combineAccessRules([
            level('3', { ticketRequired: others }),
            level('2', { ticketRequired: true }),
            level('1', null),
          ]).ticketRequired,
        ).toBe(true);
      }
    });

    it('is not required only when every level is known to need none', () => {
      expect(
        combineAccessRules([
          level('2', { ticketRequired: false }),
          level('1', { ticketRequired: false }),
        ]).ticketRequired,
      ).toBe(false);
    });

    it('is not known when none is known to need one and a level does not say', () => {
      expect(
        combineAccessRules([level('2', { ticketRequired: false }), level('1', {})]).ticketRequired,
      ).toBeNull();
      expect(
        combineAccessRules([level('2', { ticketRequired: false }), level('1', null)])
          .ticketRequired,
      ).toBeNull();
    });
  });

  it('gives the same totals whatever the order of the Territories above', () => {
    const own = level('4', { price: { amountMinor: 1, currency: 'XTS' }, ticketRequired: false });
    const above = [
      level('3', { price: { amountMinor: 20, currency: 'XBA' }, ticketRequired: null }),
      level('2', { price: { amountMinor: 300, currency: 'XTS' }, ticketRequired: true }),
      level('1', null),
    ];

    const one = combineAccessRules([own, ...above]);
    const other = combineAccessRules([own, ...above.toReversed()]);

    expect(other.prices).toEqual(one.prices);
    expect(other.pricesComplete).toBe(one.pricesComplete);
    expect(other.ticketRequired).toBe(one.ticketRequired);
  });
});
