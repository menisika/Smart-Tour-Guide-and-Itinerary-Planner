// Reads a published version of a city from the owner's local compose project,
// read-only: one SELECT on the register and GETs on the object store. Nothing
// is written, migrated or restarted there.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { PlaceReach } from '../../../apps/api/src/modules/planning/internal/place-reach.ts';
import {
  type CityBlob,
  type CityVersionManifest,
  type CityVersionPlace,
  cityVersionManifestSchema,
  cityVersionPlacesSchema,
} from '../../../packages/contracts/src/index.ts';
import { type NodeCoordinates, readNodeCoordinates } from '../../../packages/geo/src/index.ts';
import {
  createRouting,
  type PedestrianGraph,
  readGraph,
  readMatrix,
  type Routing,
  type SparseMatrix,
} from '../../../packages/routing/src/index.ts';

// The two clients are dependencies of the API; the spike borrows them.
const apiRequire = createRequire(new URL('../../../apps/api/package.json', import.meta.url));
const { Client } = apiRequire('pg') as typeof import('pg');
const { S3Client, GetObjectCommand } =
  apiRequire('@aws-sdk/client-s3') as typeof import('@aws-sdk/client-s3');

/** Where the owner's compose project listens, and its local test credentials (`compose.yaml`). */
const env = (name: string, fallback: string): string => process.env[name] ?? fallback;
const DATABASE_URL = env(
  'YARDSTICKS_DATABASE_URL',
  'postgres://promenade:promenade@127.0.0.1:5433/promenade',
);
const STORE = {
  endpoint: env('YARDSTICKS_STORE_ENDPOINT', 'http://127.0.0.1:8333'),
  accessKeyId: env('YARDSTICKS_STORE_KEY', 'promenade-local'),
  secretAccessKey: env('YARDSTICKS_STORE_SECRET', 'promenade-local-secret'),
  buckets: {
    public: env('YARDSTICKS_PUBLIC_BUCKET', 'promenade-public'),
    private: env('YARDSTICKS_PRIVATE_BUCKET', 'promenade-private'),
  } as Record<string, string>,
};

const here = dirname(new URL(import.meta.url).pathname);
export const DATA_DIR = join(here, '..', 'data');
export const OUT_DIR = join(here, '..', 'out');
const CACHE_DIR = join(DATA_DIR, 'cache');

const s3 = new S3Client({
  endpoint: STORE.endpoint,
  region: 'auto',
  forcePathStyle: true,
  credentials: { accessKeyId: STORE.accessKeyId, secretAccessKey: STORE.secretAccessKey },
});

/** An object of the store (GET only), kept under `data/cache` by bucket and key. */
export async function readObject(bucket: string, key: string, keep = true): Promise<Buffer> {
  const cached = join(CACHE_DIR, bucket, key);
  if (keep && existsSync(cached)) return readFileSync(cached);
  const answer = await s3.send(
    new GetObjectCommand({ Bucket: STORE.buckets[bucket] ?? bucket, Key: key }),
  );
  const body = answer.Body as { transformToByteArray(): Promise<Uint8Array> };
  const bytes = Buffer.from(await body.transformToByteArray());
  if (keep) {
    mkdirSync(dirname(cached), { recursive: true });
    writeFileSync(cached, bytes);
  }
  return bytes;
}

async function readBlob(blob: CityBlob): Promise<Buffer> {
  const bytes = await readObject(blob.bucket, blob.key);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== blob.sha256 || bytes.byteLength !== blob.size) {
    throw new Error(`The object "${blob.key}" is not what its city version names.`);
  }
  return bytes;
}

/** A city version as planning works on it. */
export interface City {
  readonly manifest: CityVersionManifest;
  readonly places: readonly CityVersionPlace[];
  readonly placeIndex: ReadonlyMap<string, number>;
  readonly graph: PedestrianGraph;
  readonly matrix: SparseMatrix;
  readonly nodes: NodeCoordinates;
  readonly routing: Routing;
  readonly reach: PlaceReach;
  readonly travelMode: 'foot';
}

/** The published version of the city, or the named one the register holds. */
export async function loadCity(cityId: string, versionId?: string): Promise<City> {
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();
  let manifest: CityVersionManifest;
  try {
    await db.query('SET default_transaction_read_only = on');
    const row =
      versionId === undefined
        ? await db.query(
            `SELECT v.manifest FROM places.published_city_version p
               JOIN places.city_version v USING (city_id, version_id) WHERE p.city_id = $1`,
            [cityId],
          )
        : await db.query(
            'SELECT manifest FROM places.city_version WHERE city_id = $1 AND version_id = $2',
            [cityId, versionId],
          );
    if (row.rows[0] === undefined) throw new Error(`The register holds no such version of "${cityId}".`);
    manifest = cityVersionManifestSchema.parse(row.rows[0].manifest);
  } finally {
    await db.end();
  }

  const network = manifest.networks.find((one) => one.travelMode === 'foot');
  if (network === undefined) throw new Error('The version has no pedestrian network.');
  const [placesBytes, graphBytes, nodesBytes, matrixBytes] = await Promise.all([
    readBlob(manifest.places),
    readBlob(network.graph),
    readBlob(network.nodes),
    readBlob(network.matrix),
  ]);
  const places = cityVersionPlacesSchema.parse(JSON.parse(placesBytes.toString('utf8')));
  const graph = readGraph(graphBytes, 'foot');
  const matrix = readMatrix(matrixBytes, 'foot');
  const nodes = readNodeCoordinates(nodesBytes, graph.nodeCount);
  if (matrix.placeCount !== places.length) throw new Error('The matrix and the Places disagree.');

  return {
    manifest,
    places,
    placeIndex: new Map(places.map((place, index) => [place.placeId, index])),
    graph,
    matrix,
    nodes,
    routing: createRouting({ graph, matrix }),
    reach: new PlaceReach(graph, matrix),
    travelMode: 'foot',
  };
}
