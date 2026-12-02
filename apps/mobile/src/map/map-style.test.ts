/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { approvedStyles } from './approved-styles';
import { PHONE_MAP_FILES, WEB_MAP_FILES } from './map-files';
import {
  BASEMAP_SOURCE,
  composeStyle,
  OTHER_LINE_LAYER,
  phoneStyle,
  ROUTE_SOURCE,
  type MapStyle,
  type StyleGiven,
} from './map-style';
import type { RouteCollection } from './route-data';

const ARCHIVE = 'https://bucket.example/city-versions/maps/0f3a.pmtiles';
const NO_ROUTE: RouteCollection = { type: 'FeatureCollection', features: [] };
const given = (over: Partial<StyleGiven> = {}): StyleGiven => ({
  archiveUrl: ARCHIVE,
  glyphs: WEB_MAP_FILES.glyphs,
  language: 'ru',
  route: NO_ROUTE,
  ...over,
});

const themes = Object.entries(approvedStyles);
const layerOf = (style: MapStyle, id: string) => style.layers.find((layer) => layer.id === id);
const idsOf = (style: MapStyle) => style.layers.map((layer) => layer.id);

describe.each(themes)('the style of the map in the "%s" theme', (_theme, approved) => {
  it('is the approved style of the design, layer for layer, with nothing invented but the line of another option', () => {
    const composed = composeStyle(approved, given());

    expect(idsOf(composed).filter((id) => id !== OTHER_LINE_LAYER)).toEqual(idsOf(approved));
    for (const layer of approved.layers) {
      expect(layerOf(composed, layer.id)?.paint).toEqual(layer.paint);
    }
  });

  it('reads the tiles from the archive in the bucket through the pmtiles protocol, with no tile server', () => {
    const composed = composeStyle(approved, given());

    expect(composed.sources[BASEMAP_SOURCE]).toEqual({
      type: 'vector',
      url: `pmtiles://${ARCHIVE}`,
    });
  });

  it.each(['ru', 'en', 'be-tarask'])(
    'names things in "%s" where the map data has the name, and by the local name otherwise (I18N-2)',
    (language) => {
      const composed = composeStyle(approved, given({ language }));
      const named = approved.metadata['promenade:name-layers'];

      expect(named.length).toBeGreaterThan(0);
      for (const id of named) {
        expect(layerOf(composed, id)?.layout?.['text-field']).toEqual([
          'coalesce',
          ['get', `name:${language}`],
          ['get', 'name'],
        ]);
      }
    },
  );

  it('carries the Route as the data of its own source', () => {
    const route: RouteCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { part: 'ahead', route: 'a' },
          geometry: {
            type: 'LineString',
            coordinates: [
              [2.001, 1.001],
              [2.002, 1.002],
            ],
          },
        },
      ],
    };

    expect(composeStyle(approved, given({ route })).sources[ROUTE_SOURCE]).toEqual({
      type: 'geojson',
      data: route,
    });
  });

  it('draws the line of another option like the line of the Route, faint and beneath it', () => {
    const composed = composeStyle(approved, given());
    const other = layerOf(composed, OTHER_LINE_LAYER);
    const line = layerOf(composed, 'line');

    expect(other?.source).toBe(ROUTE_SOURCE);
    expect(other?.filter).toEqual(['==', ['get', 'part'], 'other']);
    expect(other?.paint?.['line-color']).toBe(line?.paint?.['line-color']);
    expect(other?.paint?.['line-opacity']).toBeLessThan(0.5);
    const lines = idsOf(composed).filter((id) => id.startsWith('line'));
    expect(lines[0]).toBe(OTHER_LINE_LAYER);
  });

  it('keeps the ground and the Route, and asks for no tile, while the address of the archive is not known', () => {
    const composed = composeStyle(approved, given({ archiveUrl: null }));

    expect(composed.sources[BASEMAP_SOURCE]).toBeUndefined();
    expect(composed.layers.some((layer) => layer.source === BASEMAP_SOURCE)).toBe(false);
    expect(idsOf(composed)).toContain('ground');
    expect(idsOf(composed)).toContain('line');
    expect(idsOf(composed)).toContain('terminus');
  });

  describe('laid out for the phone', () => {
    it('gives the map view the base map alone, so that another Route does not load it again', () => {
      const { base } = phoneStyle(composeStyle(approved, given()));

      expect(base.sources[ROUTE_SOURCE]).toBeUndefined();
      expect(base.sources[BASEMAP_SOURCE]).toEqual({ type: 'vector', url: `pmtiles://${ARCHIVE}` });
      expect(base.layers.every((layer) => layer.source !== ROUTE_SOURCE)).toBe(true);
    });

    it('puts every layer of the Route back where the approved style has it', () => {
      const composed = composeStyle(approved, given());
      const { base, routeLayers } = phoneStyle(composed);

      // Added bottom first, each beneath the layer of the base map named — or
      // on top —, the layers come out in the order of the approved style.
      const rebuilt = idsOf(base);
      for (const { layer, beforeId } of routeLayers) {
        if (beforeId === undefined) rebuilt.push(layer.id);
        else rebuilt.splice(rebuilt.indexOf(beforeId), 0, layer.id);
      }
      expect(rebuilt).toEqual(idsOf(composed));

      const placeOf = (id: string) => routeLayers.find(({ layer }) => layer.id === id);
      expect(placeOf('line')?.beforeId).toBe('buildings-standing');
      expect(placeOf('terminus')?.beforeId).toBeUndefined();
    });

    it('names no layer of the base map when there is none', () => {
      const { base, routeLayers } = phoneStyle(composeStyle(approved, given({ archiveUrl: null })));

      expect(idsOf(base)).toEqual(['ground']);
      expect(routeLayers.every(({ beforeId }) => beforeId === undefined)).toBe(true);
    });
  });
});

describe('the glyph ranges that ship with the application (ADR-0008, point 3)', () => {
  const folder = (path: string) => fileURLToPath(new URL(path, import.meta.url));
  const shipped = folder('../../assets/map/glyphs/');
  const ofTheDesign = folder('../../../../design/assets/glyphs/');

  /** Every face a layer of an approved style writes with. */
  const faces = [
    ...new Set(
      Object.values(approvedStyles).flatMap((style) =>
        style.layers.flatMap(
          (layer) => (layer.layout?.['text-font'] as string[] | undefined) ?? [],
        ),
      ),
    ),
  ];

  it('hold every face the approved styles write with, in Latin and in Cyrillic', () => {
    expect(faces.length).toBeGreaterThan(0);
    for (const face of faces) {
      // Basic Latin with Latin-1, and Cyrillic: the two ranges of 256 characters the names are in.
      for (const range of ['0-255', '1024-1279']) {
        expect(existsSync(`${shipped}${face}/${range}.pbf`), `${face}, ${range}`).toBe(true);
      }
    }
  });

  it('are the ranges of the design system, byte for byte, each with its licence', () => {
    for (const face of readdirSync(ofTheDesign)) {
      const files = readdirSync(`${ofTheDesign}${face}`);
      expect(readdirSync(`${shipped}${face}`).sort()).toEqual(files.sort());
      expect(files).toContain('OFL.txt');
      for (const file of files) {
        expect(
          readFileSync(`${shipped}${face}/${file}`).equals(
            readFileSync(`${ofTheDesign}${face}/${file}`),
          ),
          `${face}/${file}`,
        ).toBe(true);
      }
    }
  });

  it('are asked for by address with the face and the range in it, on both targets', () => {
    for (const address of [WEB_MAP_FILES.glyphs, PHONE_MAP_FILES.glyphs]) {
      expect(address).toContain('{fontstack}');
      expect(address).toContain('{range}');
    }
    // On the phone the files are inside the application: no host is named.
    expect(PHONE_MAP_FILES.glyphs.startsWith('asset://')).toBe(true);
  });
});
