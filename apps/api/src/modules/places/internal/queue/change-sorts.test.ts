import type { ChangeOrigin, ChangeRecord, ChangeSubject } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { gatheringFiles } from '../gathering/gathering-files.ts';
import {
  appliedReasonOf,
  groupIdOf,
  isLowRisk,
  sortOf,
  waitingReasonOf,
  type WaitingSituation,
} from './change-sorts.ts';
import { lowRiskChangesSchema } from './low-risk.ts';

const rules = await gatheringFiles.readLowRiskChanges();

function recordOf(
  subject: ChangeSubject,
  origin: ChangeOrigin = { kind: 'source', sourceId: 'map-a' },
  runId: string | null = '7',
): ChangeRecord {
  const evidence =
    origin.kind === 'source'
      ? {
          kind: 'source' as const,
          recordId: 'node/1',
          snapshotId: null,
          revision: null,
          upstreamDate: null,
          retrievedOn: '2026-12-01',
        }
      : origin.kind === 'freshness-check'
        ? {
            kind: 'freshness-check' as const,
            address: 'https://example.test/',
            checkedAt: '2026-12-01T10:00:00.000Z',
            sha256: '0'.repeat(64),
            fragment: 'Mo-Fr 10:00-18:00',
          }
        : origin.kind === 'correction'
          ? { kind: 'correction' as const, correctionId: 'c1' }
          : { kind: 'curator' as const, note: null };
  return {
    recordId: '42',
    placeId: '9',
    subject,
    origin,
    evidence,
    state: 'proposed',
    createdAt: '2026-12-01T10:00:00.000Z',
    decidedAt: null,
    decidedBy: null,
    undoes: null,
    supersededBy: null,
    runId,
  };
}

const attribute = (name: string, from: unknown, to: unknown): ChangeSubject =>
  ({ kind: 'attribute', attribute: name, from, to }) as ChangeSubject;

const hours = (text: string) => ({ openingHours: text, hoursConfidence: 'known' });

describe('the sort of a change, as the queue groups it', () => {
  it('tells closures, reopenings, kinds, hours, names, places, contacts and the rest apart', () => {
    const sorts = [
      recordOf({ kind: 'closed', from: 'open', to: 'permanently-closed' }),
      recordOf({ kind: 'reopened', from: 'temporarily-closed', to: 'open' }),
      recordOf(attribute('kindId', 'sight', 'venue')),
      recordOf(attribute('openingHours', hours('Mo-Fr 10:00-18:00'), hours('Mo-Su 10:00-18:00'))),
      recordOf(attribute('name:en', null, { name: 'A', origin: 'source', local: false })),
      recordOf(attribute('location', { latitude: 1, longitude: 2 }, { latitude: 1, longitude: 3 })),
      recordOf(
        attribute('tags', { amenity: 'cafe' }, { amenity: 'cafe', website: 'https://a.test' }),
      ),
      recordOf(attribute('tags', { amenity: 'cafe' }, { amenity: 'cafe', 'contact:phone': '+1' })),
      recordOf(attribute('tags', { amenity: 'cafe' }, { amenity: 'bar' })),
      recordOf(attribute('price', null, { amountMinor: 0, currency: 'XTS' })),
    ].map((record) => sortOf(record, rules.contactKeys));
    expect(sorts).toEqual([
      'closure',
      'reopening',
      'kind',
      'hours',
      'name',
      'location',
      'contacts',
      'contacts',
      'other',
      'other',
    ]);
  });

  it('groups by run and sort, or by origin and sort where no run wrote it', () => {
    expect(groupIdOf(recordOf(attribute('kindId', 'a', 'b')), 'kind')).toBe('7:kind');
    expect(
      groupIdOf(
        recordOf(
          attribute('openingHours', null, hours('Mo 10:00-11:00')),
          {
            kind: 'freshness-check',
            checkId: 'website',
          },
          null,
        ),
        'hours',
      ),
    ).toBe('freshness-check:website:hours');
  });
});

describe('low risk, by the rules kept as data (ADR-0031, point 13)', () => {
  const lowRisk = (record: ChangeRecord) =>
    isLowRisk(record, sortOf(record, rules.contactKeys), rules);

  it('is hours from a Source or a website, contacts, and a name in another language than the local one', () => {
    expect(
      lowRisk(
        recordOf(attribute('openingHours', hours('Mo 10:00-11:00'), hours('Mo 10:00-12:00'))),
      ),
    ).toBe(true);
    expect(
      lowRisk(
        recordOf(
          attribute('openingHours', null, hours('Mo 10:00-12:00')),
          {
            kind: 'freshness-check',
            checkId: 'website',
          },
          null,
        ),
      ),
    ).toBe(true);
    expect(lowRisk(recordOf(attribute('tags', {}, { website: 'https://a.test' })))).toBe(true);
    expect(
      lowRisk(recordOf(attribute('name:en', null, { name: 'A', origin: 'source', local: false }))),
    ).toBe(true);
  });

  it('is never a closure, a reopening, a change of kind or of where a Place stands', () => {
    for (const subject of [
      { kind: 'closed', from: 'open', to: 'temporarily-closed' },
      { kind: 'reopened', from: 'temporarily-closed', to: 'open' },
      attribute('kindId', 'sight', 'venue'),
      attribute('location', { latitude: 1, longitude: 2 }, { latitude: 1, longitude: 3 }),
    ] as ChangeSubject[]) {
      expect(lowRisk(recordOf(subject))).toBe(false);
    }
  });

  it('is not the local name, hours that say the Place is closed, nor a Correction', () => {
    expect(
      lowRisk(
        recordOf(
          attribute(
            'name:ru',
            { name: 'А', origin: 'source', local: true },
            { name: 'Б', origin: 'source', local: true },
          ),
        ),
      ),
    ).toBe(false);
    expect(
      lowRisk(recordOf(attribute('openingHours', hours('Mo 10:00-11:00'), hours('off')))),
    ).toBe(false);
    expect(
      lowRisk(
        recordOf(
          attribute('openingHours', null, hours('Mo 10:00-11:00')),
          { kind: 'correction' },
          null,
        ),
      ),
    ).toBe(false);
  });

  it('refuses a file that would make a closure of low risk', () => {
    const parsed = lowRiskChangesSchema.safeParse({
      ...rules,
      lowRisk: [...rules.lowRisk, { sort: 'closure', origins: ['source'] }],
    });
    expect(parsed.success).toBe(false);
    expect(
      lowRiskChangesSchema.safeParse({
        ...rules,
        never: rules.never.filter((sort) => sort !== 'kind'),
      }).success,
    ).toBe(false);
  });
});

describe('why a change waits, by the rows of the routing table (ADR-0031, point 11)', () => {
  const situation = (over: Partial<WaitingSituation>): WaitingSituation => ({
    attribute: 'status',
    current: 'open',
    setByCurator: false,
    protected: false,
    openedArea: false,
    ...over,
  });
  const closure = recordOf({ kind: 'closed', from: 'open', to: 'permanently-closed' });

  it('reads the rows in their order', () => {
    expect(
      waitingReasonOf(
        recordOf(attribute('openingHours', null, null), { kind: 'correction' }),
        situation({}),
      ),
    ).toBe('correction');
    expect(waitingReasonOf(closure, situation({ setByCurator: true, protected: true }))).toBe(
      'set-by-curator',
    );
    expect(
      waitingReasonOf(
        recordOf(attribute('openingHours', null, null), {
          kind: 'freshness-check',
          checkId: 'website',
        }),
        situation({ attribute: 'openingHours' }),
      ),
    ).toBe('read-from-page');
    expect(waitingReasonOf(closure, situation({ protected: true, openedArea: true }))).toBe(
      'protected-place',
    );
    expect(waitingReasonOf(closure, situation({ openedArea: true }))).toBe('opened-area');
    expect(
      waitingReasonOf(
        recordOf(attribute('openingHours', null, null)),
        situation({ attribute: 'openingHours', openedArea: true }),
      ),
    ).toBe('disagreement');
  });

  it('says why a change was applied without a person', () => {
    expect(
      appliedReasonOf(
        recordOf(attribute('name:en', null, null), {
          kind: 'derived',
          rule: 'transliteration',
        }),
        false,
      ),
    ).toBe('derived');
    expect(
      appliedReasonOf(recordOf(attribute('openingHours', null, hours('Mo 10:00-11:00'))), true),
    ).toBe('filled-empty');
    expect(appliedReasonOf(closure, false)).toBe('unwatched-area');
    expect(appliedReasonOf(recordOf(attribute('openingHours', hours('a'), hours('b'))), true)).toBe(
      'same-source',
    );
  });
});
