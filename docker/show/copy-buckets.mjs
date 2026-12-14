// @ts-check
/**
 * Copies both buckets of the object store into a folder, or a folder back
 * into them: the half of `pnpm show:backup` the database dump does not cover
 * (S1.11-01; S1.3-12). It runs inside a container of the application's image
 * — `scripts/show.mjs` mounts this file and the folder — so that it reaches
 * the store by its service name with the configuration the application has,
 * and uses the S3 client the application carries.
 *
 *     node copy-buckets.mjs out <folder>   every object of both buckets into <folder>/<bucket>/<key>
 *     node copy-buckets.mjs in <folder>    every file of <folder>/<bucket>/ back under its key
 *
 * An object of the store is named by the hash of its content and never
 * changes, so a copy that is already there is left as it is. The media type
 * of each object is kept beside the folder of its bucket, in
 * `<folder>/<bucket>.types.json`, and given back with it.
 */
import { createRequire } from 'node:module';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

const require = createRequire(join(process.cwd(), 'package.json'));
/** @type {typeof import('@aws-sdk/client-s3')} */
const s3 = require('@aws-sdk/client-s3');

const environment = (/** @type {string} */ name) => {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set.`);
  return value;
};

const client = new s3.S3Client({
  endpoint: environment('OBJECT_STORE_ENDPOINT'),
  region: environment('OBJECT_STORE_REGION'),
  forcePathStyle: true,
  credentials: {
    accessKeyId: environment('OBJECT_STORE_ACCESS_KEY_ID'),
    secretAccessKey: environment('OBJECT_STORE_SECRET_ACCESS_KEY'),
  },
});
const buckets = [
  environment('OBJECT_STORE_PUBLIC_BUCKET'),
  environment('OBJECT_STORE_PRIVATE_BUCKET'),
];

/** @param {string} path */
async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** @param {string} path @returns {Promise<Record<string, string>>} */
async function typesIn(path) {
  return (await exists(path)) ? JSON.parse(await readFile(path, 'utf8')) : {};
}

/** @param {string} folder */
async function out(folder) {
  for (const bucket of buckets) {
    const typesPath = join(folder, `${bucket}.types.json`);
    const types = await typesIn(typesPath);
    let copied = 0;
    let kept = 0;
    let bytes = 0;
    /** @type {string | undefined} */
    let token;
    do {
      const page = await client.send(
        new s3.ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token }),
      );
      for (const item of page.Contents ?? []) {
        if (item.Key === undefined) continue;
        const path = join(folder, bucket, item.Key);
        if (await exists(path)) {
          kept += 1;
          continue;
        }
        const object = await client.send(
          new s3.GetObjectCommand({ Bucket: bucket, Key: item.Key }),
        );
        const content = await object.Body?.transformToByteArray();
        if (content === undefined) throw new Error(`${bucket}/${item.Key} has no body.`);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, content);
        if (object.ContentType !== undefined) types[item.Key] = object.ContentType;
        copied += 1;
        bytes += content.byteLength;
      }
      token = page.IsTruncated === true ? page.NextContinuationToken : undefined;
    } while (token !== undefined);
    await mkdir(folder, { recursive: true });
    await writeFile(typesPath, `${JSON.stringify(types, null, 1)}\n`);
    console.log(
      `${bucket}: ${String(copied)} objects copied (${(bytes / 1_000_000).toFixed(1)} MB), ${String(kept)} already in the folder`,
    );
  }
}

/** @param {string} folder @returns {AsyncGenerator<string>} */
async function* filesUnder(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) yield* filesUnder(path);
    else if (entry.isFile()) yield path;
  }
}

/** @param {string} folder */
async function into(folder) {
  for (const bucket of buckets) {
    const root = join(folder, bucket);
    if (!(await exists(root))) {
      console.log(`${bucket}: nothing in the folder`);
      continue;
    }
    const types = await typesIn(join(folder, `${bucket}.types.json`));
    let put = 0;
    for await (const path of filesUnder(root)) {
      const key = relative(root, path);
      await client.send(
        new s3.PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: await readFile(path),
          ContentType: types[key],
        }),
      );
      put += 1;
    }
    console.log(`${bucket}: ${String(put)} objects put back`);
  }
}

const [direction, folder] = process.argv.slice(2);
if (folder === undefined || (direction !== 'out' && direction !== 'in')) {
  console.error('Usage: node copy-buckets.mjs <out | in> <folder>');
  process.exit(2);
}
await (direction === 'out' ? out(folder) : into(folder));
