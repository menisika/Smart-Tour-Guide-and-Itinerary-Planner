import { describe, expect, it } from 'vitest';

import {
  accessRulesOf,
  categoryOf,
  classify,
  experienceOf,
  isTerritory,
  isWorkingNotableBuilding,
  keptTags,
  namesOf,
  typicalVisitSecondsOf,
} from './extract-rules.ts';

const kindOf = (tags: Record<string, string>, area: number | null = null, words: string[] = []) =>
  classify(tags, area, words)?.kindId ?? null;

describe('the kind of an object of the map', () => {
  it('takes a memorial plaque for a kind of its own before anything else (PLC-5)', () => {
    expect(kindOf({ historic: 'memorial', memorial: 'plaque', tourism: 'attraction' })).toBe(
      'memorial-plaque',
    );
    expect(kindOf({ historic: 'memorial', 'memorial:type': 'plate' })).toBe('memorial-plaque');
    expect(kindOf({ historic: 'memorial', memorial: 'war_memorial' })).toBe('sight');
  });

  it('gives lodging, eating, entertainment and markets kinds of their own (ADR-0031, point 22)', () => {
    expect(kindOf({ tourism: 'hotel' })).toBe('lodging');
    expect(kindOf({ tourism: 'hostel' })).toBe('lodging');
    expect(kindOf({ amenity: 'cafe' })).toBe('venue');
    expect(kindOf({ amenity: 'pub' })).toBe('venue');
    expect(kindOf({ amenity: 'ice_cream' })).toBe('venue');
    expect(kindOf({ amenity: 'cinema' })).toBe('entertainment-by-session');
    expect(kindOf({ amenity: 'theatre' })).toBe('entertainment-by-session');
    expect(kindOf({ amenity: 'nightclub' })).toBe('entertainment-by-session');
    expect(kindOf({ amenity: 'planetarium' })).toBe('entertainment');
    expect(kindOf({ tourism: 'zoo' })).toBe('entertainment');
    expect(kindOf({ leisure: 'water_park' })).toBe('entertainment');
    expect(kindOf({ amenity: 'marketplace' })).toBe('market');
  });

  it('reads sights and nature as research report 06 does', () => {
    expect(kindOf({ tourism: 'museum' })).toBe('sight');
    expect(kindOf({ tourism: 'artwork' })).toBe('sight');
    expect(kindOf({ amenity: 'place_of_worship' })).toBe('sight');
    expect(kindOf({ amenity: 'fountain' })).toBe('sight');
    expect(kindOf({ historic: 'castle' })).toBe('sight');
    expect(kindOf({ building: 'yes', heritage: '2' })).toBe('sight');
    expect(kindOf({ building: 'yes', wikidata: 'Q1' })).toBe('sight');
    expect(kindOf({ tourism: 'viewpoint' })).toBe('nature');
    expect(kindOf({ leisure: 'park' })).toBe('nature');
    expect(kindOf({ leisure: 'garden', name: 'A garden' })).toBe('nature');
    expect(kindOf({ leisure: 'garden', 'garden:type': 'botanical' })).toBe('nature');
    expect(kindOf({ boundary: 'protected_area' })).toBe('nature');
    expect(kindOf({ natural: 'beach' })).toBe('nature');
  });

  it('takes a building known by its Wikidata item for no sight when it is used for work or as a home', () => {
    const known = { building: 'yes', wikidata: 'Q1' };
    for (const use of [
      { office: 'government' },
      { office: 'company' },
      { government: 'ministry' },
      { diplomatic: 'embassy' },
      { amenity: 'embassy' },
      { research: 'physics' },
      { amenity: 'research_institute' },
      { amenity: 'college' },
      { amenity: 'clinic' },
      { healthcare: 'clinic' },
      { shop: 'mall' },
      { power: 'plant' },
      { leisure: 'sports_centre' },
      { railway: 'station' },
      { public_transport: 'station' },
      { building: 'train_station' },
      { building: 'university' },
      { building: 'office' },
      { building: 'apartments' },
      { building: 'dormitory' },
    ]) {
      const tags = { ...known, ...use };
      expect(isWorkingNotableBuilding(tags), JSON.stringify(use)).toBe(true);
      expect(kindOf(tags), JSON.stringify(use)).toBeNull();
    }
  });

  it('keeps a protected building a sight whatever it is used for, and a building nothing puts to work', () => {
    expect(kindOf({ building: 'yes', wikidata: 'Q1', office: 'government', heritage: '2' })).toBe(
      'sight',
    );
    expect(kindOf({ building: 'university', heritage: '2' })).toBe('sight');
    expect(kindOf({ building: 'yes', wikidata: 'Q1', amenity: 'library' })).toBe('sight');
    expect(kindOf({ building: 'public', wikidata: 'Q1' })).toBe('sight');
    expect(kindOf({ building: 'church', wikidata: 'Q1' })).toBe('sight');
    // An earlier rule decides before the building is read at all.
    expect(kindOf({ building: 'office', wikidata: 'Q1', tourism: 'museum' })).toBe('sight');
    expect(kindOf({ building: 'yes', wikidata: 'Q1', historic: 'building', office: 'it' })).toBe(
      'sight',
    );
  });

  it('passes over what is no Place', () => {
    expect(kindOf({})).toBeNull();
    expect(kindOf({ amenity: 'parking' })).toBeNull();
    expect(kindOf({ leisure: 'garden' })).toBeNull();
    expect(kindOf({ historic: 'no' })).toBeNull();
    expect(kindOf({ historic: 'district' })).toBeNull();
    expect(kindOf({ building: 'yes' })).toBeNull();
    expect(kindOf({ building: 'no', heritage: '2' })).toBeNull();
    expect(kindOf({ 'disused:amenity': 'cafe', name: 'Closed' })).toBeNull();
  });

  it('takes a named water for a Place from a hectare on', () => {
    expect(kindOf({ natural: 'water', name: 'A pond' }, 10_000)).toBe('nature');
    expect(kindOf({ natural: 'water', name: 'A pond' }, 9_999)).toBeNull();
    expect(kindOf({ natural: 'water', name: 'A pond' }, null)).toBeNull();
    expect(kindOf({ natural: 'water' }, 50_000)).toBeNull();
  });

  it("takes a street for an embankment by the words of the city's file, in any of its names", () => {
    const words = ['riverside', 'набережная'];
    expect(kindOf({ highway: 'footway', name: 'Riverside Walk' }, null, words)).toBe('nature');
    expect(kindOf({ highway: 'residential', 'name:ru': 'Набережная улица' }, null, words)).toBe(
      'nature',
    );
    expect(kindOf({ highway: 'footway', name: 'Mill Street' }, null, words)).toBeNull();
    expect(kindOf({ highway: 'footway', name: 'Riverside Walk' }, null, [])).toBeNull();
  });
});

describe('what a rule sets besides the kind', () => {
  it('sends a person inside a museum and a gallery, and leaves the rest to the kind', () => {
    expect(experienceOf('museum')).toBe('inside');
    expect(experienceOf('gallery')).toBe('inside');
    expect(experienceOf('park')).toBeUndefined();
  });

  it('gives every rule a visit, and ten minutes to a rule it does not know', () => {
    expect(typicalVisitSecondsOf('museum')).toBe(3600);
    expect(typicalVisitSecondsOf('plaque')).toBe(120);
    expect(typicalVisitSecondsOf('a rule of tomorrow')).toBe(600);
  });
});

describe('the category of a Place: what a person sees it as (ADR-0006, point 3)', () => {
  it('tells museums, churches and memorials apart, though all are of the kind sight', () => {
    expect(categoryOf({ tourism: 'museum' })).toBe('museum');
    expect(categoryOf({ tourism: 'gallery' })).toBe('museum');
    expect(categoryOf({ amenity: 'arts_centre' })).toBe('arts-centre');
    expect(categoryOf({ amenity: 'place_of_worship', building: 'church' })).toBe('worship');
    expect(categoryOf({ building: 'cathedral', wikidata: 'Q1' })).toBe('worship');
    expect(categoryOf({ historic: 'wayside_cross' })).toBe('worship');
    expect(categoryOf({ historic: 'memorial', memorial: 'war_memorial' })).toBe('memorial');
    expect(categoryOf({ historic: 'memorial', memorial: 'statue' })).toBe('memorial');
    expect(categoryOf({ historic: 'monument' })).toBe('memorial');
    expect(categoryOf({ amenity: 'fountain' })).toBe('fountain');
  });

  it('tells an artwork by its type, and keeps one of no type an artwork', () => {
    for (const type of ['mural', 'graffiti', 'street_art', 'mosaic', 'painting']) {
      expect(categoryOf({ tourism: 'artwork', artwork_type: type })).toBe('mural');
    }
    for (const type of ['sculpture', 'statue', 'bust', 'installation', 'relief', 'stone']) {
      expect(categoryOf({ tourism: 'artwork', artwork_type: type })).toBe('sculpture');
    }
    expect(categoryOf({ tourism: 'artwork', artwork_type: 'fountain' })).toBe('fountain');
    expect(categoryOf({ tourism: 'artwork' })).toBe('artwork');
    expect(categoryOf({ tourism: 'artwork', artwork_type: 'bench' })).toBe('artwork');
    // The kind was decided by the artwork, and so is the category.
    expect(categoryOf({ tourism: 'artwork', artwork_type: 'statue', historic: 'memorial' })).toBe(
      'sculpture',
    );
  });

  it('tells the Places of nature and the city apart: a park, a view, water, a square, a street', () => {
    expect(categoryOf({ leisure: 'park' })).toBe('garden');
    expect(categoryOf({ leisure: 'garden', 'garden:type': 'botanical' })).toBe('garden');
    expect(categoryOf({ boundary: 'protected_area' })).toBe('garden');
    expect(categoryOf({ tourism: 'viewpoint' })).toBe('viewpoint');
    expect(categoryOf({ natural: 'water', name: 'A lake' })).toBe('water');
    expect(categoryOf({ natural: 'beach' })).toBe('water');
    expect(categoryOf({ place: 'square', highway: 'pedestrian' })).toBe('square');
    expect(categoryOf({ highway: 'footway', name: 'A walk by the river' })).toBe('embankment');
    expect(categoryOf({ man_made: 'bridge', historic: 'bridge' })).toBe('bridge');
    expect(categoryOf({ highway: 'footway', bridge: 'yes', tourism: 'attraction' })).toBe('bridge');
    expect(categoryOf({ man_made: 'tower', 'tower:type': 'clock', historic: 'yes' })).toBe('tower');
    expect(categoryOf({ historic: 'ruins' })).toBe('ruins');
  });

  it('takes a building the map makes notable for a building, and a plain one for nothing more', () => {
    expect(categoryOf({ building: 'yes', wikidata: 'Q1' })).toBe('building');
    expect(categoryOf({ building: 'yes', heritage: '2' })).toBe('building');
    expect(categoryOf({ building: 'yes', historic: 'yes' })).toBe('building');
    expect(categoryOf({ historic: 'castle' })).toBe('building');
    expect(categoryOf({ historic: 'manor', tourism: 'attraction' })).toBe('building');
    expect(categoryOf({ amenity: 'townhall', historic: 'yes' })).toBe('building');
    expect(categoryOf({ amenity: 'marketplace', building: 'yes' })).toBeNull();
    expect(categoryOf({ building: 'yes', historic: 'no' })).toBeNull();
  });

  it('says nothing where the tags say no more than the kind', () => {
    expect(categoryOf({})).toBeNull();
    expect(categoryOf({ tourism: 'attraction', name: 'A sight' })).toBeNull();
    expect(categoryOf({ historic: 'yes' })).toBeNull();
    expect(categoryOf({ amenity: 'cafe' })).toBeNull();
    expect(categoryOf({ tourism: 'hotel' })).toBeNull();
    expect(categoryOf({ amenity: 'planetarium' })).toBeNull();
    // A plaque is a kind of its own (PLC-5): the kind is its category.
    expect(categoryOf({ historic: 'memorial', memorial: 'plaque' })).toBeNull();
  });

  it('leaves a café, a hotel, a zoo or a market its kind, in whatever notable building it stands', () => {
    expect(categoryOf({ amenity: 'cafe', building: 'yes', wikidata: 'Q1' })).toBeNull();
    expect(categoryOf({ tourism: 'hotel', historic: 'building' })).toBeNull();
    expect(categoryOf({ tourism: 'zoo', leisure: 'park' })).toBeNull();
    expect(categoryOf({ amenity: 'cinema', heritage: '2', building: 'yes' })).toBeNull();
    expect(categoryOf({ amenity: 'marketplace', historic: 'yes', building: 'yes' })).toBeNull();
  });

  it('names no category with the identifier of a kind, so that the two never mix', () => {
    const samples: Record<string, string>[] = [
      { tourism: 'museum' },
      { amenity: 'arts_centre' },
      { tourism: 'artwork' },
      { tourism: 'artwork', artwork_type: 'mural' },
      { tourism: 'artwork', artwork_type: 'statue' },
      { amenity: 'place_of_worship' },
      { amenity: 'fountain' },
      { historic: 'memorial' },
      { tourism: 'viewpoint' },
      { leisure: 'park' },
      { natural: 'water' },
      { historic: 'ruins' },
      { man_made: 'tower' },
      { man_made: 'bridge' },
      { place: 'square' },
      { historic: 'castle' },
      { highway: 'footway' },
    ];
    const kinds = new Set(
      [
        ...samples,
        { amenity: 'cafe' },
        { tourism: 'hotel' },
        { amenity: 'cinema' },
        { amenity: 'planetarium' },
        { amenity: 'marketplace' },
        { historic: 'memorial', memorial: 'plaque' },
      ].map((tags) => classify(tags, null, ['walk'])?.kindId),
    );
    const categories = samples.map((tags) => categoryOf(tags));
    expect(categories).not.toContain(null);
    for (const category of categories) expect(kinds.has(category ?? '')).toBe(false);
  });
});

describe('a Territory', () => {
  it('is a ground of a hectare that people enter', () => {
    expect(isTerritory({ leisure: 'park' }, 10_000)).toBe(true);
    expect(isTerritory({ tourism: 'zoo' }, 50_000)).toBe(true);
    expect(isTerritory({ historic: 'manor' }, 20_000)).toBe(true);
  });

  it('is never a building, a small ground, ground without a boundary or ground closed to the public', () => {
    expect(isTerritory({ leisure: 'park' }, 9_999)).toBe(false);
    expect(isTerritory({ leisure: 'park' }, null)).toBe(false);
    expect(isTerritory({ leisure: 'park', building: 'yes' }, 50_000)).toBe(false);
    expect(isTerritory({ leisure: 'park', access: 'private' }, 50_000)).toBe(false);
    expect(isTerritory({ amenity: 'cafe' }, 50_000)).toBe(false);
  });
});

describe('the names of a Place in the languages of its city', () => {
  const languages = ['be', 'ru', 'en'];

  it("takes each language's name from its tag, and marks the one written on the spot", () => {
    expect(
      namesOf(
        { name: 'Парк', 'name:be': 'Парк', 'name:ru': 'Парк ru', 'name:en': 'Park' },
        languages,
      ),
    ).toEqual({
      names: [
        { locale: 'be', name: 'Парк', origin: 'source', local: true },
        { locale: 'ru', name: 'Парк ru', origin: 'source', local: false },
        { locale: 'en', name: 'Park', origin: 'source', local: false },
      ],
      localNameLost: false,
    });
  });

  it('marks the language whose name equals the one on the spot, whichever it is', () => {
    const { names } = namesOf({ name: 'Кафе', 'name:be': 'Кавярня', 'name:ru': 'Кафе' }, languages);
    expect(names.filter((name) => name.local).map((name) => name.locale)).toEqual(['ru']);
  });

  it('gives the name on the spot to the first language that has none of its own', () => {
    expect(namesOf({ name: 'Кафе' }, languages).names).toEqual([
      { locale: 'be', name: 'Кафе', origin: 'source', local: true },
    ]);
    expect(namesOf({ name: 'Кафе', 'name:be': 'Кавярня' }, languages).names).toEqual([
      { locale: 'be', name: 'Кавярня', origin: 'source', local: false },
      { locale: 'ru', name: 'Кафе', origin: 'source', local: true },
    ]);
  });

  it('counts a name on the spot it cannot place, and invents none', () => {
    const { names, localNameLost } = namesOf(
      { name: 'Other', 'name:be': 'A', 'name:ru': 'B', 'name:en': 'C' },
      languages,
    );
    expect(localNameLost).toBe(true);
    expect(names.map((name) => name.name)).toEqual(['A', 'B', 'C']);
    expect(namesOf({ 'name:de': 'Nur Deutsch' }, languages)).toEqual({
      names: [],
      localNameLost: false,
    });
  });

  it('keeps no empty name and folds white space', () => {
    expect(namesOf({ name: '  ', 'name:en': ' Old   Town ' }, languages).names).toEqual([
      { locale: 'en', name: 'Old Town', origin: 'source', local: false },
    ]);
  });
});

describe('the Access Rules the tags state', () => {
  it('knows hours that are written, and leaves whether they can be read to their resolution', () => {
    expect(accessRulesOf({ opening_hours: 'Mo-Fr 10:00-18:00' }, 'XTS')).toEqual({
      openingHours: 'Mo-Fr 10:00-18:00',
      hoursConfidence: 'known',
      price: null,
      ticketRequired: null,
    });
  });

  it('reads a free entry as a known price of zero, and a fee as a ticket of unknown price', () => {
    expect(accessRulesOf({ fee: 'no' }, 'XTS')).toEqual({
      openingHours: null,
      hoursConfidence: 'unknown',
      price: { amountMinor: 0, currency: 'XTS' },
      ticketRequired: false,
    });
    expect(accessRulesOf({ fee: 'yes' }, 'XTS')?.ticketRequired).toBe(true);
    expect(accessRulesOf({ fee: 'yes' }, 'XTS')?.price).toBeNull();
  });

  it('states none when the tags state none', () => {
    expect(accessRulesOf({}, 'XTS')).toBeNull();
    expect(accessRulesOf({ fee: 'donation' }, 'XTS')).toBeNull();
    expect(accessRulesOf({ opening_hours: ' ' }, 'XTS')).toBeNull();
  });
});

describe('the tags the base keeps', () => {
  it('keeps what the map writes, in the order of the keys, within the limits of the base', () => {
    expect(
      Object.entries(keptTags({ name: 'A', amenity: 'cafe', note: 'x'.repeat(1025) })),
    ).toEqual([
      ['amenity', 'cafe'],
      ['name', 'A'],
    ]);
  });
});
