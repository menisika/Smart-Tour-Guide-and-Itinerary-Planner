import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { SnapshotCache } from './snapshot-cache.ts';
import {
  checkFetchAddress,
  checkKeptAddress,
  checksumOf,
  SnapshotAddressError,
} from './source-snapshots-store.ts';

/**
 * What the snapshots of Sources decide without the database: which
 * addresses may be recorded, what a checksum file states, and how the cache
 * takes a file in. Against a real Postgres and object store, the whole of it
 * is `testing/source-snapshots.suite.ts`.
 */
describe('the address of a snapshot', () => {
  it('is an HTTP address with nothing secret in it', () => {
    expect(() => {
      checkFetchAddress('https://download.example.test/country/country-261201.osm.pbf');
    }).not.toThrow();
    expect(() => {
      checkFetchAddress('https://api.example.test/w/api.php?action=wbgetentities&ids=Q1');
    }).not.toThrow();
  });

  it('never carries a key, a token, a signature or credentials: those travel in a header', () => {
    for (const address of [
      'https://api.example.test/file?key=abc',
      'https://api.example.test/file?api_key=abc',
      'https://api.example.test/file?apikey=abc',
      'https://api.example.test/file?access_token=abc',
      'https://api.example.test/file?X-Amz-Signature=abc',
      'https://api.example.test/file?client_secret=abc',
      'https://user:secret@api.example.test/file',
      'ftp://api.example.test/file',
      'not an address',
      `https://api.example.test/${'x'.repeat(2048)}`,
    ]) {
      expect(() => {
        checkFetchAddress(address);
      }, address).toThrow(SnapshotAddressError);
    }
  });

  it('prints no query in its error, where a secret would be', () => {
    expect(() => {
      checkFetchAddress('https://api.example.test/file?token=s3cr3t');
    }).toThrow(/"https:\/\/api\.example\.test\/file\?…"/);
  });

  it('of a file made here names what it was made from, and may list addresses', () => {
    expect(() => {
      checkKeptAddress('derived:geofabrik/abc');
    }).not.toThrow();
    expect(() => {
      checkKeptAddress('https://a.example.test/wiki/A https://b.example.test/wiki/B');
    }).not.toThrow();
    expect(() => {
      checkKeptAddress('https://a.example.test/wiki/A https://b.example.test/?token=x');
    }).toThrow(SnapshotAddressError);
    expect(() => {
      checkKeptAddress('');
    }).toThrow(SnapshotAddressError);
  });
});

describe('the checksum a Source publishes', () => {
  it('is the first word of its file: an MD5 or a SHA-256, in lower case', () => {
    const md5 = '0123456789abcdef0123456789abcdef';
    expect(checksumOf(`${md5}  country-261201.osm.pbf\n`)).toBe(md5);
    expect(checksumOf(`${md5.toUpperCase()} *file`)).toBe(md5);
    expect(checksumOf('a'.repeat(64))).toBe('a'.repeat(64));
  });

  it('is none when the file states none', () => {
    expect(checksumOf('<html>Not found</html>')).toBeNull();
    expect(checksumOf('')).toBeNull();
    expect(checksumOf('0123')).toBeNull();
  });
});

describe('the cache of snapshots', () => {
  async function* chunks(...parts: string[]): AsyncIterable<Uint8Array> {
    for (const part of parts) {
      await Promise.resolve();
      yield new TextEncoder().encode(part);
    }
  }

  it('takes a stream in, hashing it on the way, and settles it at the key of its object', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'promenade-cache-'));
    const cache = new SnapshotCache(dir);
    const content = 'an extract, in three parts';
    const sha256 = createHash('sha256').update(content).digest('hex');

    const incoming = await cache.receive(chunks('an extract, ', 'in three ', 'parts'));
    expect(incoming).toMatchObject({
      sha256,
      md5: createHash('md5').update(content).digest('hex'),
      size: content.length,
    });

    const key = `sources/extracts/${sha256}.pbf`;
    const path = await cache.settle(incoming.path, key);
    expect(path).toBe(join(dir, 'objects', key));
    expect(await readFile(path, 'utf8')).toBe(content);
    expect(await cache.copyOf(key, sha256)).toBe(path);
    expect(await readdir(join(dir, 'incoming'))).toEqual([]);
  });

  it('holds no copy of a file that is missing or altered', async () => {
    const cache = new SnapshotCache(await mkdtemp(join(tmpdir(), 'promenade-cache-')));
    const sha256 = createHash('sha256').update('the content').digest('hex');
    const key = `sources/extracts/${sha256}`;
    expect(await cache.copyOf(key, sha256)).toBeNull();

    const altered = await cache.receive(chunks('another content'));
    await cache.settle(altered.path, key);
    expect(await cache.copyOf(key, sha256)).toBeNull();
  });

  it('leaves nothing behind of a stream that fails', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'promenade-cache-'));
    const cache = new SnapshotCache(dir);
    async function* failing(): AsyncIterable<Uint8Array> {
      yield new TextEncoder().encode('a part');
      await Promise.resolve();
      throw new Error('the connection dropped');
    }

    await expect(cache.receive(failing())).rejects.toThrow('the connection dropped');
    expect(await readdir(join(dir, 'incoming'))).toEqual([]);
  });

  it('keeps every key inside its folder', () => {
    const cache = new SnapshotCache('/var/cache/snapshots');
    expect(() => cache.pathOf('../../etc/passwd')).toThrow(/leaves the cache/);
    expect(() => cache.pathOf('')).toThrow(/leaves the cache/);
  });
});
