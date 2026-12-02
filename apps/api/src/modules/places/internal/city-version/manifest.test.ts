import { type CityBlob, cityVersionManifestSchema } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { canonicalJsonBytes, sha256Hex } from './canonical-json.ts';
import { manifestOf, type ManifestParts } from './manifest.ts';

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

const parts: ManifestParts = {
  cityId: 'city-a',
  timeZone: 'Etc/GMT-3',
  horizon: { firstDay: '2031-01-06', days: 14 },
  places: blob('the places'),
  placeCount: 28,
  networks: [foot],
  map: { archive: blob('the map', 'public'), attribution: 'the people who drew the map' },
  scoreVersions: ['fallback-themes-1'],
};

describe('the manifest of a city version', () => {
  it('is a manifest as the contract writes it, with everything it was made of', () => {
    const manifest = manifestOf(parts);

    expect(cityVersionManifestSchema.safeParse(manifest).error).toBeUndefined();
    expect(manifest).toMatchObject({ formatVersion: 1, ...parts });
  });

  it('is identified by the hash of everything else in it', () => {
    const { versionId, ...rest } = manifestOf(parts);

    expect(versionId).toMatch(/^[0-9a-f]{64}$/);
    expect(versionId).toBe(sha256Hex(canonicalJsonBytes(rest)));
  });

  it('gets the same identifier from the same parts, however they were put together', () => {
    const again: ManifestParts = {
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
