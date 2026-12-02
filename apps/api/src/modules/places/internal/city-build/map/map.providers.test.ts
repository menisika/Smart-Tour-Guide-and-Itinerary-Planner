import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { OBJECT_STORE } from '../../../../../ports/object-store/index.ts';
import { InMemoryObjectStore } from '../../../../../ports/object-store/testing/in-memory-object-store.ts';
import { CITY_MAP_CUTTER, type CityMapCutter } from '../city-build.api.ts';
import { PmtilesCityMapCutter } from './city-map-cutter.ts';
import { MAP_EXTRACTOR } from './map-extractor.ts';
import { cityMapProviders } from './map.providers.ts';
import { CITY_MAP_SETTINGS, cityMapSettings } from './map-settings.ts';
import { PmtilesExtractor } from './pmtiles-extractor.ts';

/**
 * The cut of a map as the places module binds it: the list of
 * `map.providers.ts`, the object store, which is global, and the settings,
 * which the module binds from the configuration.
 */
describe('the bindings of the cut of a map', () => {
  it('give the build its cutter, and the cutter the tool and the settings', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        { provide: OBJECT_STORE, useValue: new InMemoryObjectStore() },
        { provide: CITY_MAP_SETTINGS, useValue: cityMapSettings({ source: null }) },
        ...cityMapProviders,
      ],
    }).compile();

    const cutter = moduleRef.get<CityMapCutter>(CITY_MAP_CUTTER);
    expect(cutter).toBeInstanceOf(PmtilesCityMapCutter);
    expect(moduleRef.get(MAP_EXTRACTOR)).toBeInstanceOf(PmtilesExtractor);
    // The settings reached it: with no source configured it says so and cuts nothing.
    await expect(
      cutter.cutMap({
        cityId: 'somewhere',
        regionId: 'some-region',
        boundary: { type: 'MultiPolygon', coordinates: [] },
        timeZone: 'Etc/GMT-3',
        holidayCalendarId: 'some-calendar',
        graphMarginMeters: 0,
        languages: ['en'],
      }),
    ).rejects.toThrow(/No map source is configured/);

    await moduleRef.close();
  });
});
