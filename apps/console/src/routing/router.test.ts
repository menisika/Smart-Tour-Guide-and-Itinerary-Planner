import { describe, expect, it } from 'vitest';

import { addressOfPage, type Page, pageOf } from './router.tsx';

describe('the addresses of the console', () => {
  const pages: readonly Exclude<Page, { kind: 'unknown' }>[] = [
    { kind: 'places' },
    { kind: 'place', placeId: '41', tab: 'place' },
    { kind: 'place', placeId: '41', tab: 'access' },
    { kind: 'place', placeId: '41', tab: 'history' },
    { kind: 'merge', placeId: '41' },
    { kind: 'split', placeId: '41' },
    { kind: 'place', placeId: 'a b/c', tab: 'place' },
    { kind: 'changes', chosen: { kind: 'none' } },
    { kind: 'changes', chosen: { kind: 'change', recordId: '903' } },
    { kind: 'changes', chosen: { kind: 'held', heldRunId: '7' } },
    { kind: 'sources', tab: 'sources' },
    { kind: 'sources', tab: 'freshness' },
    { kind: 'sources', tab: 'websites' },
  ];

  it.each(pages)('reads back the page it writes: %o', (page) => {
    expect(pageOf(addressOfPage(page))).toEqual(page);
  });

  it('opens the list of Places at the root', () => {
    expect(pageOf('/')).toEqual({ kind: 'places' });
    expect(pageOf('/places/')).toEqual({ kind: 'places' });
  });

  it.each([
    '/nowhere',
    '/places/41/unknown',
    '/places/41/merge/more',
    '/places/%E0%A4%A',
    '/changes/903/more',
    '/changes/held',
    '/changes/held/7/more',
    '/sources/nowhere',
    '/sources/freshness/more',
  ])('names no page at "%s"', (path) => {
    expect(pageOf(path)).toEqual({ kind: 'unknown' });
  });
});
