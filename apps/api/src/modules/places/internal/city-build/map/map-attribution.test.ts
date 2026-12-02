import { describe, expect, it } from 'vitest';

import { attributionOf, OPENSTREETMAP_ATTRIBUTION } from './map-attribution.ts';

describe('who the data of a map is by', () => {
  it('is what the archive states', () => {
    expect(attributionOf({ attribution: 'Drawn by hand' })).toBe('Drawn by hand');
  });

  it('is plain text where a published build states a fragment of a web page', () => {
    expect(
      attributionOf({
        attribution:
          '<a href="https://www.openstreetmap.org/copyright" target="_blank">&copy; OpenStreetMap</a>',
      }),
    ).toBe('© OpenStreetMap');
  });

  it('keeps every party of a credit of several, with the characters the page spelled out', () => {
    expect(
      attributionOf({
        attribution:
          '<a href="https://one.example">One &amp; Sons</a>\n  <a href="https://two.example">&#169; Two &#x2014;&nbsp;maps</a>',
      }),
    ).toBe('One & Sons © Two — maps');
  });

  it('leaves alone what only looks like a spelled-out character', () => {
    expect(attributionOf({ attribution: 'Fish &chips; &#0; &unknown;' })).toBe(
      'Fish &chips; &#0; &unknown;',
    );
  });

  it.each([
    ['states nobody', {}],
    ['states an empty credit', { attribution: '   ' }],
    ['states only tags', { attribution: '<br/>' }],
    ['states something that is not text', { attribution: 42 }],
  ])('is the credit to OpenStreetMap when the archive %s', (_case, metadata) => {
    expect(attributionOf(metadata)).toBe(OPENSTREETMAP_ATTRIBUTION);
    expect(OPENSTREETMAP_ATTRIBUTION).toContain('OpenStreetMap');
  });

  it('refuses a credit too long to be shown rather than cut it', () => {
    expect(() => attributionOf({ attribution: 'x'.repeat(513) })).toThrow(/513 characters/);
    expect(attributionOf({ attribution: 'x'.repeat(512) })).toHaveLength(512);
  });
});
