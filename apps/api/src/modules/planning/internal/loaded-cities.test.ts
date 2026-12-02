import { describe, expect, it } from 'vitest';

import { LoadedCities } from './loaded-cities.ts';
import { PlacesDouble, publishedTown, TOWN_ID } from './testing/town.ts';

describe('the published version of a city, kept in memory', () => {
  it('is read into a graph, a matrix and the coordinates of its nodes when first needed', async () => {
    const places = new PlacesDouble();
    const cities = new LoadedCities(places);

    expect(cities.heldVersions()).toEqual([]);
    const city = await cities.published(TOWN_ID, 'foot');

    expect(city?.manifest.versionId).toBe('town-1');
    expect(city?.matrix.placeCount).toBe(city?.places.length);
    expect(city?.nodes.nodeCount).toBe(city?.graph.nodeCount);
    expect(city?.placeIndex.get('gallery')).toBe(2);
    expect(cities.heldVersions()).toEqual([`foot ${TOWN_ID} town-1`]);
  });

  it('is the same object for every request while the version stays the published one', async () => {
    const cities = new LoadedCities(new PlacesDouble());

    const first = await cities.published(TOWN_ID, 'foot');

    expect(await cities.published(TOWN_ID, 'foot')).toBe(first);
  });

  it('is let go the moment another version is published: one version of a city is held', async () => {
    const places = new PlacesDouble();
    const cities = new LoadedCities(places);
    const first = await cities.published(TOWN_ID, 'foot');

    places.published = publishedTown('town-2', (listed) => listed.slice(0, 4));
    const second = await cities.published(TOWN_ID, 'foot');

    expect(second).not.toBe(first);
    expect(second?.manifest.versionId).toBe('town-2');
    expect(second?.places).toHaveLength(4);
    expect(cities.heldVersions()).toEqual([`foot ${TOWN_ID} town-2`]);
  });

  it('answers nothing for a city that is unknown or has no published version', async () => {
    const places = new PlacesDouble();
    const cities = new LoadedCities(places);
    await cities.published(TOWN_ID, 'foot');

    expect(await cities.published('another-town', 'foot')).toBeNull();
    places.published = null;
    expect(await cities.published(TOWN_ID, 'foot')).toBeNull();
    expect(cities.heldVersions()).toEqual([]);
  });

  it('answers nothing for a Travel Mode the version has no network for', async () => {
    expect(await new LoadedCities(new PlacesDouble()).published(TOWN_ID, 'bicycle')).toBeNull();
  });

  it('refuses a version whose matrix is not of its Places', async () => {
    const town = publishedTown();
    const cities = new LoadedCities(new PlacesDouble({ ...town, places: town.places.slice(1) }));

    await expect(cities.published(TOWN_ID, 'foot')).rejects.toThrow(/lists 6 Places/);
  });

  it('tells which version is the published one now', async () => {
    const places = new PlacesDouble();
    const cities = new LoadedCities(places);

    expect(await cities.publishedVersionId(TOWN_ID)).toBe('town-1');
    places.published = null;
    expect(await cities.publishedVersionId(TOWN_ID)).toBeNull();
  });
});
