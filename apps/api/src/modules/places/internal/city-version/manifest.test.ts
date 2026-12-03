import {
  type CityBlob,
  cityVersionManifestSchema,
  type CityVersionPopularity,
} from '@promenade/contracts';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { canonicalJsonBytes, sha256Hex } from './canonical-json.ts';
import { manifestOf, type ManifestParts } from './manifest.ts';

function sha(content: string): string {
  return sha256Hex(new TextEncoder().encode(content));
}

/** A blob as the object store would name the given content. */
function blob(content: string, bucket: CityBlob['bucket'] = 'private'): CityBlob {
  const bytes = new TextEncoder().encode(content);
  const sha256 = sha256Hex(bytes);

  return {
    bucket,
    key: `city-versions/${sha256}`,
    sha256,
    size: bytes.byteLength,
    mediaType: 'application/octet-stream',
  };
}

const foot = {
  travelMode: 'foot',
  graph: blob('graph on foot'),
  nodes: blob('nodes on foot'),
  matrix: blob('matrix on foot'),
  cutOffSeconds: 2700,
} as const;

const car = {
  travelMode: 'car',
  graph: blob('graph by car'),
  nodes: blob('nodes by car'),
  matrix: blob('matrix by car'),
  cutOffSeconds: 2700,
} as const;

const seedInput = {
  role: 'seed',
  sourceId: 'seed-of-extract',
  snapshotId: 'seed-of-extract/1',
  sha256: sha('seed'),
} as const;

const extractInput = {
  role: 'extract',
  sourceId: 'extract-of-region',
  snapshotId: 'extract-of-region/1',
  sha256: sha('extract'),
} as const;

const openPopularity: CityVersionPopularity = {
  configId: 'open-base-1',
  sources: [
    { sourceId: 'tags', licence: 'open', snapshotId: null },
    { sourceId: 'page-ranks', licence: 'open', snapshotId: 'page-ranks/1' },
  ],
  restricted: false,
};

const parts: ManifestParts = {
  cityId: 'city-a',
  timeZone: 'Etc/GMT-3',
  horizon: { firstDay: '2031-01-06', days: 14 },
  places: blob('the places'),
  placeCount: 28,
  networks: [foot],
  map: { archive: blob('the map', 'public'), attribution: 'the people who drew the map' },
  scoreVersions: ['fallback-themes-1'],
  inputs: [seedInput, extractInput],
  popularity: openPopularity,
};

describe('the manifest of a city version', () => {
  it('is a manifest as the contract writes it, with everything it was made of', () => {
    const manifest = manifestOf(parts);

    expect(cityVersionManifestSchema.safeParse(manifest).error).toBeUndefined();
    const { inputs: _inputs, popularity: _popularity, ...rest } = parts;
    expect(manifest).toMatchObject({ formatVersion: 1, ...rest });
    expect(manifest.inputs).toEqual([extractInput, seedInput]);
    expect(manifest.popularity).toEqual({
      ...openPopularity,
      sources: [...openPopularity.sources].reverse(),
    });
  });

  it('names the inputs in ascending order of role, and the Sources of popularity by identifier', () => {
    const manifest = manifestOf(parts);

    expect(manifest.inputs.map((input) => input.role)).toEqual(['extract', 'seed']);
    expect(manifest.popularity?.sources.map((source) => source.sourceId)).toEqual([
      'page-ranks',
      'tags',
    ]);
  });

  it('holds no inputs and no popularity for a city built from the files beside the code', () => {
    const manifest = manifestOf({ ...parts, inputs: [], popularity: null });

    expect(manifest.inputs).toEqual([]);
    expect(manifest.popularity).toBeNull();
  });

  it('is identified by the hash of everything else in it', () => {
    const { versionId, ...rest } = manifestOf(parts);

    expect(versionId).toMatch(/^[0-9a-f]{64}$/);
    expect(versionId).toBe(sha256Hex(canonicalJsonBytes(rest)));
  });

  it('gets the same identifier from the same parts, however they were put together', () => {
    const again: ManifestParts = {
      popularity: {
        restricted: openPopularity.restricted,
        sources: [...openPopularity.sources].reverse(),
        configId: openPopularity.configId,
      },
      inputs: [extractInput, seedInput],
      scoreVersions: [...parts.scoreVersions],
      map: { attribution: parts.map.attribution, archive: { ...parts.map.archive } },
      networks: [{ ...foot }],
      placeCount: parts.placeCount,
      places: { ...parts.places },
      horizon: { days: 14, firstDay: '2031-01-06' },
      timeZone: parts.timeZone,
      cityId: parts.cityId,
    };

    expect(manifestOf(again)).toEqual(manifestOf(parts));
  });

  it('does not depend on the order of the networks, nor on a score version named twice', () => {
    const one = manifestOf({ ...parts, networks: [foot, car], scoreVersions: ['b', 'a'] });
    const other = manifestOf({ ...parts, networks: [car, foot], scoreVersions: ['a', 'b', 'a'] });

    expect(other).toEqual(one);
    expect(one.networks.map((network) => network.travelMode)).toEqual(['foot', 'car']);
    expect(one.scoreVersions).toEqual(['a', 'b']);
  });

  const changed: Readonly<Record<string, ManifestParts>> = {
    'the city': { ...parts, cityId: 'city-b' },
    'the time zone': { ...parts, timeZone: 'Etc/GMT-4' },
    'the first day of the horizon': { ...parts, horizon: { firstDay: '2031-01-07', days: 14 } },
    'the length of the horizon': { ...parts, horizon: { firstDay: '2031-01-06', days: 7 } },
    'one byte of the Places': { ...parts, places: blob('the placez') },
    'how many Places there are': { ...parts, placeCount: 27 },
    'one byte of the graph': { ...parts, networks: [{ ...foot, graph: blob('graph on fooT') }] },
    'one byte of the nodes': { ...parts, networks: [{ ...foot, nodes: blob('nodes on fooT') }] },
    'one byte of the matrix': { ...parts, networks: [{ ...foot, matrix: blob('matrix on fooT') }] },
    'the walking cut-off': { ...parts, networks: [{ ...foot, cutOffSeconds: 2701 }] },
    'a network of another Travel Mode': { ...parts, networks: [foot, car] },
    'one byte of the map': {
      ...parts,
      map: { ...parts.map, archive: blob('the mAp', 'public') },
    },
    'the attribution of the map': { ...parts, map: { ...parts.map, attribution: 'others' } },
    'what scored the Places': { ...parts, scoreVersions: ['fallback-themes-2'] },
    'the snapshot of an input': {
      ...parts,
      inputs: [
        seedInput,
        { ...extractInput, snapshotId: 'extract-of-region/2', sha256: sha('extract 2') },
      ],
    },
    'one input fewer': { ...parts, inputs: [seedInput] },
    'the configuration of popularity': {
      ...parts,
      popularity: { ...openPopularity, configId: 'open-base-2' },
    },
    'a restricted Source of popularity': {
      ...parts,
      popularity: {
        configId: 'open-base-1',
        sources: [
          ...openPopularity.sources,
          { sourceId: 'reviews', licence: 'restricted', snapshotId: 'reviews/1' },
        ],
        restricted: true,
      },
    },
    'no popularity at all': { ...parts, popularity: null },
  };

  it.each(Object.keys(changed))('%s changed gives another identifier', (what) => {
    const other = changed[what];
    if (other === undefined) throw new Error(`No parts for "${what}".`);

    expect(manifestOf(other).versionId).not.toBe(manifestOf(parts).versionId);
  });

  it('every one of those changes gives an identifier of its own', () => {
    const identifiers = [parts, ...Object.values(changed)].map((one) => manifestOf(one).versionId);

    expect(new Set(identifiers).size).toBe(identifiers.length);
  });

  it('refuses what is not a manifest, before it would give it an identifier', () => {
    expect(() => manifestOf({ ...parts, networks: [] })).toThrow(ZodError);
    expect(() => manifestOf({ ...parts, networks: [foot, foot] })).toThrow(ZodError);
    expect(() => manifestOf({ ...parts, horizon: { firstDay: 'soon', days: 14 } })).toThrow(
      ZodError,
    );
    expect(() => manifestOf({ ...parts, places: { ...parts.places, sha256: 'ABC' } })).toThrow(
      ZodError,
    );
  });
});
