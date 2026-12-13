import { describe, expect, it } from 'vitest';

import {
  attributeChangeOf,
  attributeSubject,
  changeRecordSchema,
  isPlaceAttributeKey,
} from './place-changes.ts';

const record = {
  recordId: '7',
  placeId: '3',
  subject: { kind: 'attribute', attribute: 'typicalVisitSeconds', from: 1800, to: 2700 },
  origin: { kind: 'source', sourceId: 'map' },
  evidence: {
    kind: 'source',
    recordId: 'node/1',
    snapshotId: 'map/abc',
    revision: null,
    upstreamDate: '2030-01-01',
    retrievedOn: '2030-01-02',
  },
  state: 'applied',
  createdAt: '2030-01-02T10:00:00.000Z',
  decidedAt: null,
  decidedBy: null,
  undoes: null,
  supersededBy: null,
  runId: '12',
};

describe('a change record', () => {
  it('is read as the places module writes it', () => {
    expect(changeRecordSchema.parse(record)).toEqual(record);
  });

  it('has evidence of the kind of its origin (ADR-0031, point 3)', () => {
    expect(
      changeRecordSchema.safeParse({
        ...record,
        origin: { kind: 'curator', curatorId: 'curator-1' },
      }).success,
    ).toBe(false);
    expect(
      changeRecordSchema.safeParse({
        ...record,
        origin: { kind: 'curator', curatorId: 'curator-1' },
        evidence: { kind: 'curator', note: 'seen on a walk' },
      }).success,
    ).toBe(true);
  });

  it('refers to a Correction by its identifier alone: no text, no author', () => {
    const correction = { ...record, origin: { kind: 'correction' } };
    expect(
      changeRecordSchema.safeParse({
        ...correction,
        evidence: { kind: 'correction', correctionId: 'c-1' },
      }).success,
    ).toBe(true);
    // Cleared when its author's account is deleted (`ACC-6`): the record keeps that it was a Correction.
    expect(
      changeRecordSchema.safeParse({
        ...correction,
        evidence: { kind: 'correction', correctionId: null },
      }).success,
    ).toBe(true);
    expect(
      changeRecordSchema.safeParse({
        ...correction,
        evidence: { kind: 'correction', correctionId: 'c-1', text: 'It is closed', author: 'p-1' },
      }).success,
    ).toBe(false);
  });

  it('keeps no copy of a page a Freshness Check read: its address, time, hash and fragment', () => {
    const check = { ...record, origin: { kind: 'freshness-check', checkId: 'website' } };
    const evidence = {
      kind: 'freshness-check',
      address: 'https://place.example.test/',
      checkedAt: '2030-01-02T10:00:00Z',
      sha256: 'a'.repeat(64),
      fragment: 'Mo-Fr 9-18',
    };
    expect(changeRecordSchema.safeParse({ ...check, evidence }).success).toBe(true);
    expect(
      changeRecordSchema.safeParse({ ...check, evidence: { ...evidence, page: '<html>' } }).success,
    ).toBe(false);
  });
});

describe('the attributes a change record speaks of', () => {
  it('are those of a Place, and a name, a theme and a parking point by member', () => {
    for (const key of [
      'status',
      'openingHours',
      'name:en',
      'name:be-tarask',
      'theme:history',
      'parking:car',
    ]) {
      expect(isPlaceAttributeKey(key)).toBe(true);
    }
    for (const key of ['placeId', 'name:', 'theme:History', 'parking:boat', 'colour']) {
      expect(isPlaceAttributeKey(key)).toBe(false);
    }
  });

  it('tells a closure and a reopening from another change of status', () => {
    expect(attributeSubject('status', 'open', 'permanently-closed')).toEqual({
      kind: 'closed',
      from: 'open',
      to: 'permanently-closed',
    });
    expect(attributeSubject('status', 'temporarily-closed', 'open')).toEqual({
      kind: 'reopened',
      from: 'temporarily-closed',
      to: 'open',
    });
    expect(attributeSubject('status', 'open', 'unknown').kind).toBe('attribute');
    expect(attributeChangeOf({ kind: 'closed', from: 'open', to: 'temporarily-closed' })).toEqual({
      attribute: 'status',
      from: 'open',
      to: 'temporarily-closed',
    });
    expect(attributeChangeOf({ kind: 'merged', into: '9' })).toBeNull();
  });
});
