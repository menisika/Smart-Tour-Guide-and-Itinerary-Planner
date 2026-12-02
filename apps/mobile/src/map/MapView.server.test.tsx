// @vitest-environment jsdom
import { translate } from '@promenade/i18n';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { MapView, type MapRoute } from './index';

/**
 * A page with the map is rendered on the server like any other page of the
 * public web (ADR-0007, point 1): to a string, with no effect run — which is
 * what `renderToString` does here, as the other tests of server pages do.
 * MapLibre GL JS needs a browser, so reading it while a page is rendered is
 * the mistake these tests are for: each double below fails the test the
 * moment something loads it.
 */
// Made before the doubles are: a mock is set up ahead of everything else in the file.
const loaded = vi.hoisted((): string[] => []);
vi.mock('maplibre-gl', () => {
  loaded.push('maplibre-gl');
  throw new Error('MapLibre GL JS was loaded on the server.');
});
vi.mock('pmtiles', () => {
  loaded.push('pmtiles');
  throw new Error('The reader of PMTiles was loaded on the server.');
});

const route: MapRoute = {
  id: 'first',
  emphasis: 'chosen',
  legLines: [
    [
      [2.001, 1.001],
      [2.002, 1.002],
    ],
  ],
  stops: [{ id: 'gate', order: 1, position: [2.002, 1.002], kind: 'place', label: 'The Gate' }],
};

describe('a page with the map, rendered on the server', () => {
  it('renders the frame of the map — its name and who the data is by — and loads no renderer', () => {
    const page = renderToString(
      <MapView
        source={{
          archiveUrl: 'https://bucket.example/maps/0f3a.pmtiles',
          attribution: 'Drawn for a test',
        }}
        language="ru"
        bounds={[2, 1, 2.012, 1.011]}
        routes={[route]}
        start={[2.001, 1.001]}
        me={[2.0015, 1.0012]}
        onPick={() => undefined}
        onStopPress={() => undefined}
        accessibilityLabel="The map of the options"
      />,
    );

    expect(page).toContain('aria-label="The map of the options"');
    expect(page).toContain('Drawn for a test');
    // The server cannot know what the browser can draw, and does not say it cannot.
    for (const language of ['ru', 'en']) {
      expect(page).not.toContain(translate(language, 'map.unavailable'));
    }
    expect(loaded).toEqual([]);
  });

  it('renders a map whose address is not known yet', () => {
    const page = renderToString(
      <MapView source={null} language="en" bounds={null} accessibilityLabel="Map" />,
    );

    expect(page).toContain('aria-label="Map"');
    expect(loaded).toEqual([]);
  });
});
