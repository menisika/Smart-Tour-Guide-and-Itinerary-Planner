import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

/**
 * The folder of this machine that holds copies of the kept snapshots of
 * Sources (S1.1-10): only a cache. Every file in it is a copy of an object
 * of the private bucket, at the key of that object, and is filled again from
 * the bucket when it is missing or its hash is not the one recorded. Nothing
 * of value lives only here.
 *
 * This is the one file of `sources/` that touches the disk
 * (`.dependency-cruiser.cjs`, rule `api-modules-not-to-filesystem`): what
 * comes from the network is written here in a stream before it is kept, a
 * kept file is brought back here for DuckDB to read, and DuckDB spills here
 * what does not fit in its memory.
 */
export class SnapshotCache {
  constructor(private readonly dir: string) {}

  /** Where the copy of the object at a key lies. */
  pathOf(key: string): string {
    const path = join(this.dir, 'objects', key);
    const inside = relative(join(this.dir, 'objects'), path);
    if (inside === '' || inside.startsWith('..') || inside.split(sep).includes('..')) {
      throw new Error(`The key "${key}" leaves the cache of snapshots.`);
    }
    return path;
  }

  /** The folder DuckDB may spill into: inside the cache, so that it is cleaned with it. */
  async scratchDir(): Promise<string> {
    const path = join(this.dir, 'duckdb');
    await mkdir(path, { recursive: true });
    return path;
  }

  /** The path of the copy of the object at a key, when it is there and its content has the hash. */
  async copyOf(key: string, sha256: string): Promise<string | null> {
    const path = this.pathOf(key);
    try {
      if (!(await stat(path)).isFile()) return null;
    } catch {
      return null;
    }
    return (await hashesOfFile(path)).sha256 === sha256 ? path : null;
  }

  /** A new path among the files that are coming in, which nothing else writes. */
  async incomingPath(): Promise<string> {
    const dir = join(this.dir, 'incoming');
    await mkdir(dir, { recursive: true });
    return join(dir, `${Date.now().toString(36)}-${randomBytes(6).toString('hex')}`);
  }

  /**
   * Writes what a stream gives into a new incoming file, hashing it on the
   * way; a stream that fails leaves nothing behind.
   */
  async receive(body: AsyncIterable<Uint8Array>): Promise<IncomingFile> {
    const path = await this.incomingPath();
    const sha256 = createHash('sha256');
    const md5 = createHash('md5');
    let size = 0;
    const file = await open(path, 'wx');
    try {
      for await (const chunk of body) {
        sha256.update(chunk);
        md5.update(chunk);
        size += chunk.byteLength;
        await file.write(chunk);
      }
      await file.sync();
    } catch (error) {
      await file.close();
      await rm(path, { force: true });
      throw error;
    }
    await file.close();
    return { path, sha256: sha256.digest('hex'), md5: md5.digest('hex'), size };
  }

  /** Puts an incoming file where the copy of the object at a key lies, in place of what was there. */
  async settle(incoming: string, key: string): Promise<string> {
    const path = this.pathOf(key);
    await mkdir(dirname(path), { recursive: true });
    await rename(incoming, path);
    return path;
  }

  /** The bytes of a file the cache holds. */
  async read(path: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(path));
  }

  /** The hashes of a file the cache holds, read in a stream. */
  hashesOf(path: string): Promise<{ sha256: string; md5: string; size: number }> {
    return hashesOfFile(path);
  }

  /** Removes a file of the cache; one that is not there is not an error. */
  async discard(path: string): Promise<void> {
    await rm(path, { force: true });
  }
}

/** A file written into the cache from the network, before it is kept. */
export interface IncomingFile {
  readonly path: string;
  readonly sha256: string;
  readonly md5: string;
  /** In bytes. */
  readonly size: number;
}

async function hashesOfFile(path: string): Promise<{ sha256: string; md5: string; size: number }> {
  const sha256 = createHash('sha256');
  const md5 = createHash('md5');
  let size = 0;
  for await (const chunk of createReadStream(path)) {
    const bytes = chunk as Buffer;
    sha256.update(bytes);
    md5.update(bytes);
    size += bytes.byteLength;
  }
  return { sha256: sha256.digest('hex'), md5: md5.digest('hex'), size };
}
