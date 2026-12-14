import type { ChangeRef } from '@promenade/contracts';
import { createTranslator, interfaceCatalogue, translate } from '@promenade/i18n';
import { describe, expect, it } from 'vitest';

import { provenanceOf, valueText } from './words.ts';

const translator = createTranslator(interfaceCatalogue, 'en');
const say = (key: string) => translate('en', key as never);

const source: ChangeRef = {
  recordId: '1',
  origin: { kind: 'source', sourceId: 'map' },
  state: 'applied',
  at: '2026-12-01T10:00:00.000Z',
  sourceRecord: 'node/1001',
  licence: 'ODbL-1.0',
  checkedOn: '2026-12-01',
};
const curator: ChangeRef = {
  ...source,
  recordId: '2',
  origin: { kind: 'curator', curatorId: 'person-1' },
  state: 'accepted',
  sourceRecord: null,
  licence: null,
  checkedOn: '2026-12-02',
};

describe('where a value of a Place came from (S1.3-05)', () => {
  it('names a Source with the licence of its word and the day it was last checked', () => {
    const said = provenanceOf(translator, source, null, null);
    expect(said.who).toBe(say('console.from.map'));
    expect(said.when).toMatch(/^ODbL-1\.0 · .*\d/);
  });

  it('takes the day of the last confirmation over the day the value was set', () => {
    const confirmed = { ...source, recordId: '5', checkedOn: '2026-12-09' };
    expect(provenanceOf(translator, source, confirmed, null).when).toContain('9');
    expect(provenanceOf(translator, source, confirmed, null).when).not.toBe(
      provenanceOf(translator, source, null, null).when,
    );
  });

  it('names the Curator, and the person looking when it was them', () => {
    expect(provenanceOf(translator, curator, null, 'person-2').who).toBe(
      say('console.from.curator'),
    );
    expect(provenanceOf(translator, curator, null, 'person-1').who).toBe(say('console.from.you'));
    expect(provenanceOf(translator, curator, null, null).when).not.toContain('·');
  });

  it('says so when no record set the value', () => {
    expect(provenanceOf(translator, null, null, null)).toEqual({
      who: say('console.from.no-record'),
      when: null,
      said: say('console.from.no-record'),
    });
  });

  it('writes a value in words, never as code', () => {
    expect(valueText(translator, 'ticketRequired', true)).toBe(say('console.value.yes'));
    expect(valueText(translator, 'status', 'gone-somewhere')).toBe(say('console.status.unknown'));
    expect(valueText(translator, 'theme:history', 900)).toBe('0.90');
    expect(valueText(translator, 'openingHours', null)).toBe(say('console.value.none'));
  });
});
