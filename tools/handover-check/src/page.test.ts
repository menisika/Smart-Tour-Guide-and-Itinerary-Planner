import { type HandoverRoute, linkTargets, OPENSTREETMAP_CREDIT } from '@promenade/geo';
import { describe, expect, it } from 'vitest';

import { cutsOf, fromHereOf } from './cuts.ts';
import { html, pageOf } from './page.ts';

const route: HandoverRoute = {
  name: 'A <walk> & "more"',
  pageAddress: 'http://192.0.2.10:8080/r/0b6f4d8e-5a51-4c39-9a0e-2a1f6b3d7c10',
  travelMode: 'foot',
  points: Array.from({ length: 20 }, (_, index) => ({
    name: index === 0 ? 'Café <b>Noir</b>' : `Stop ${String(index + 1)}`,
    latitude: 10.5 + index / 1000,
    longitude: 20.5 + index / 1000,
  })),
  fromPosition: true,
  line: [],
};

const page = pageOf({
  route,
  cuts: cutsOf(route),
  fromHere: fromHereOf(route),
  files: [
    {
      label: 'GPX',
      fileName: 'A walk.gpx',
      address: 'http://192.0.2.10:8333/b/check/A%20walk.gpx',
    },
    {
      label: 'KML',
      fileName: 'A walk.kml',
      address: 'http://192.0.2.10:8333/b/check/A%20walk.kml',
    },
  ],
  previewAddress: 'http://192.0.2.10:8080/r/0b6f4d8e-5a51-4c39-9a0e-2a1f6b3d7c10/preview.png',
  versionId: '1f0c1d2e-3a4b-4c5d-8e6f-7a8b9c0d1e2f',
  madeAt: new Date('2026-12-08T12:00:00Z'),
});

/** Every anchor of the page with its attributes, as written. */
const anchors = [...page.matchAll(/<a\b([^>]*)>/g)].map((match) => match[1] ?? '');
const hrefOf = (attributes: string) => /href="([^"]*)"/.exec(attributes)?.[1] ?? '';
const unescaped = (text: string) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

describe('the page of the check', () => {
  it('holds every link of every length of each target, and the links that leave the start out', () => {
    const written = anchors.map((attributes) => unescaped(hrefOf(attributes)));
    for (const { cuts } of cutsOf(route)) {
      for (const cut of cuts) expect(written).toContain(cut.link);
    }
    for (const one of fromHereOf(route)) expect(written).toContain(one.link);
  });

  it('opens each link of a map application in a new tab with no opener, as the web build does', () => {
    const outward = anchors.filter((attributes) =>
      /href="https:\/\/(yandex|www\.google|maps\.apple)/.test(attributes),
    );
    expect(outward).toHaveLength(3 * 19 + 2);
    for (const attributes of outward) {
      expect(attributes).toContain('target="_blank"');
      expect(attributes).toContain('rel="noopener noreferrer"');
      expect(attributes).toMatch(/aria-label="[^"]+"/);
    }
  });

  it('offers the GPX and the KML file to download under their names', () => {
    expect(page).toContain(
      '<a class="file" href="http://192.0.2.10:8333/b/check/A%20walk.gpx" download="A walk.gpx">',
    );
    expect(page).toContain('download="A walk.kml"');
  });

  it('marks today’s number of each target, and the number Google documents', () => {
    const names: Readonly<Record<string, string>> = {
      yandex: 'Yandex Maps',
      google: 'Google Maps',
      apple: 'Apple Maps',
    };
    for (const target of linkTargets) {
      const stops = String(target.pointsPerLink);
      expect(page).toContain(
        `aria-label="${stops} today: the first ${stops} stops in ${names[target.id] ?? ''}, the number in its data today">${stops} <small>today</small></a>`,
      );
    }
    expect(page).toContain(
      'aria-label="11 docs: the first 11 stops in Google Maps, the number its documentation gives">11 <small>docs</small></a>',
    );
  });

  it('names each link for a screen reader by the text it shows first (WCAG 2.5.3)', () => {
    const named = [...page.matchAll(/<a\b[^>]*aria-label="([^"]*)"[^>]*>(.*?)<\/a>/g)];
    // Every link to a map application: twenty stops in full and cut at 2 to 19, for three; and two from here.
    expect(named).toHaveLength(3 * 19 + 2);
    for (const match of named) {
      const shown = unescaped((match[2] ?? '').replace(/<[^>]*>/g, ''));
      expect(unescaped(match[1] ?? '').startsWith(shown), shown).toBe(true);
    }
  });

  it('lists the stops in order, and shows the Route Page and its preview', () => {
    const list = /<ol class="stops">([\s\S]*?)<\/ol>/.exec(page)?.[1] ?? '';
    const listed = list
      .split('<li>')
      .slice(1)
      .map((item) => unescaped(item.split(' <span class="at">')[0] ?? ''));
    expect(listed).toEqual(route.points.map((point) => point.name));
    expect(page).toContain(`href="${route.pageAddress ?? ''}"`);
    expect(page).toContain(
      'src="http://192.0.2.10:8080/r/0b6f4d8e-5a51-4c39-9a0e-2a1f6b3d7c10/preview.png"',
    );
  });

  it('writes every name as text, never as markup', () => {
    expect(page).not.toContain('<b>Noir</b>');
    expect(page).toContain('Café &lt;b&gt;Noir&lt;/b&gt;');
    expect(page).toContain('A &lt;walk&gt; &amp; &quot;more&quot;');
    expect(html(`<a href='x'>`)).toBe('&lt;a href=&#39;x&#39;&gt;');
  });

  it('reads on a phone, in English, and credits OpenStreetMap', () => {
    expect(page).toMatch(/^<!DOCTYPE html>\n<html lang="en">/);
    expect(page).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(page).toContain(OPENSTREETMAP_CREDIT);
    expect(page).not.toContain('<script');
  });
});
