import { changeOriginKinds, type ChangeEvidence, type ChangeOrigin } from '@promenade/contracts';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  ChangeRecords,
  decideOffer,
  type OfferPlace,
  type OfferSituation,
} from './change-records.ts';
import { InMemoryChangeStore } from './testing/in-memory-change-store.ts';

/**
 * The routing table of ADR-0031, point 11, row by row (ADR-0027, point 11;
 * S1.3-07): who decides a change, in an area opened to a Curator and
 * elsewhere.
 */

const ANYWHERE: OfferPlace = { protected: false, openedArea: false };
const OPENED: OfferPlace = { protected: false, openedArea: true };
const PROTECTED: OfferPlace = { protected: true, openedArea: false };

const holding = (value: unknown) => ({ value: value as never, setBy: '1', confirmedBy: '1' });
const set = (origin: string, byCurator = false) => ({ origin, byCurator });

function offered(
  attribute: string,
  origin: string,
  setBy: OfferSituation['setBy'],
  value: unknown = 'open',
): OfferSituation {
  return { attribute, holding: holding(value), setBy, origin };
}

const MAP: ChangeOrigin = { kind: 'source', sourceId: 'map' };
const sourceEvidence: ChangeEvidence = {
  kind: 'source',
  recordId: 'node/1',
  snapshotId: null,
  revision: null,
  upstreamDate: null,
  retrievedOn: '2030-01-07',
};

describe('the routing table of ADR-0031, point 11', () => {
  it('row 1 — a Correction is the Curator’s, everywhere', () => {
    for (const place of [ANYWHERE, OPENED, PROTECTED]) {
      for (const attribute of ['status', 'openingHours', 'name:en']) {
        expect(decideOffer(offered(attribute, 'correction', set('source:map')), place)).toBe(
          'propose',
        );
      }
    }
  });

  it('row 2 — a closure, a reopening, a change of kind or a move of a protected Place is the Curator’s, everywhere', () => {
    for (const place of [PROTECTED, { protected: true, openedArea: true }]) {
      for (const attribute of ['status', 'kindId', 'location', 'boundary']) {
        expect(decideOffer(offered(attribute, 'source:map', set('source:map')), place)).toBe(
          'propose',
        );
      }
    }
  });

  it('row 2 — any change to an attribute a Curator has set is the Curator’s, everywhere', () => {
    for (const place of [ANYWHERE, OPENED, PROTECTED]) {
      for (const setBy of [set('curator', true), set('source:map', true)]) {
        expect(decideOffer(offered('openingHours', 'source:map', setBy), place)).toBe('propose');
        expect(decideOffer(offered('name:en', 'derived:transliteration', setBy), place)).toBe(
          'propose',
        );
      }
    }
  });

  it('row 3 — a closure, a change of kind or a move of any other Place is the Curator’s in an opened area', () => {
    for (const attribute of ['status', 'kindId', 'location', 'boundary']) {
      expect(decideOffer(offered(attribute, 'source:map', set('source:map')), OPENED)).toBe(
        'propose',
      );
    }
  });

  it('row 3 — and elsewhere it is applied, marked as not reviewed', async () => {
    for (const attribute of ['status', 'kindId', 'location', 'boundary']) {
      expect(decideOffer(offered(attribute, 'source:map', set('source:map')), ANYWHERE)).toBe(
        'apply',
      );
    }
    const store = new InMemoryChangeStore();
    const changes = new ChangeRecords(store);
    await changes.created('1', { status: 'open' }, MAP, sourceEvidence, { adopted: false });

    const outcome = await changes.offer('1', 'status', 'permanently-closed', MAP, sourceEvidence, {
      place: ANYWHERE,
    });

    const [, closure] = await changes.history('1');
    expect(outcome).toBe('applied');
    expect(closure).toMatchObject({
      state: 'applied',
      decidedBy: null,
      subject: { kind: 'closed' },
    });
  });

  it('row 4 — two origins that disagree: the Curator’s in an opened area, the current value elsewhere', () => {
    for (const setBy of [set('source:wikidata'), null]) {
      expect(decideOffer(offered('openingHours', 'source:map', setBy), OPENED)).toBe('propose');
      expect(decideOffer(offered('openingHours', 'source:map', setBy), ANYWHERE)).toBe('keep');
      // A closure Wikidata states of a Place whose status the map set: the same.
      expect(decideOffer(offered('status', 'source:wikidata', set('source:map')), ANYWHERE)).toBe(
        'keep',
      );
    }
  });

  it('row 5 — anything a Freshness Check read from a page is the Curator’s in an opened area, and is kept elsewhere', () => {
    for (const setBy of [set('source:map'), null]) {
      expect(decideOffer(offered('openingHours', 'freshness-check:website', setBy), OPENED)).toBe(
        'propose',
      );
      expect(decideOffer(offered('openingHours', 'freshness-check:website', setBy), ANYWHERE)).toBe(
        'keep',
      );
    }
  });

  it('row 6 — an attribute no Curator set, from the Source that supplied it, or filling an empty one, is applied everywhere', () => {
    for (const place of [ANYWHERE, OPENED, PROTECTED]) {
      expect(decideOffer(offered('openingHours', 'source:map', set('source:map')), place)).toBe(
        'apply',
      );
      expect(decideOffer(offered('openingHours', 'source:map', null, null), place)).toBe('apply');
    }
  });

  it('row 6 — a confirmation is applied, and renews “last confirmed” only for the value the Place holds', async () => {
    const store = new InMemoryChangeStore();
    const changes = new ChangeRecords(store);
    await changes.created('1', { status: 'open', openingHours: null }, MAP, sourceEvidence, {
      adopted: false,
    });

    const confirmed = await changes.confirm('1', 'status', 'open', MAP, sourceEvidence);
    const refused = await changes.confirm('1', 'status', 'temporarily-closed', MAP, sourceEvidence);

    expect(confirmed).toMatchObject({ state: 'applied', subject: { kind: 'confirmed' } });
    expect(refused).toBeNull();
  });

  it('row 7 — a name transliterated or proposed by Preparation, and a parent the boundaries give, are applied', () => {
    for (const place of [ANYWHERE, OPENED, PROTECTED]) {
      expect(
        decideOffer(offered('name:en', 'derived:transliteration', set('source:map'), 'x'), place),
      ).toBe('apply');
      expect(decideOffer(offered('name:en', 'preparation', set('source:map'), 'x'), place)).toBe(
        'apply',
      );
      expect(
        decideOffer(offered('parentTerritoryId', 'derived:tree', set('derived:tree'), '9'), place),
      ).toBe('apply');
    }
  });

  it('a protected Place is never closed without a Curator, whatever offers it', () => {
    const origins = changeOriginKinds
      .filter((kind) => kind !== 'curator')
      .map((kind) =>
        kind === 'source'
          ? 'source:map'
          : kind === 'freshness-check'
            ? 'freshness-check:map'
            : kind === 'derived'
              ? 'derived:tree'
              : kind,
      );
    fc.assert(
      fc.property(
        fc.constantFrom(...origins),
        fc.constantFrom('open', 'temporarily-closed', 'unknown'),
        fc.constantFrom('temporarily-closed', 'permanently-closed'),
        fc.option(
          fc.record({
            origin: fc.constantFrom('source:map', 'source:wikidata', 'curator', 'derived:tree'),
            byCurator: fc.boolean(),
          }),
          { nil: null },
        ),
        fc.boolean(),
        (origin, from, to, setBy, openedArea) => {
          fc.pre(to !== from);
          const decision = decideOffer(
            { attribute: 'status', holding: holding(from), setBy, origin },
            { protected: true, openedArea },
          );
          return decision !== 'apply';
        },
      ),
    );
  });
});
