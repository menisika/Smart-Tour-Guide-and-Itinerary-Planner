/**
 * Puts the page of the check and its files into the public bucket of the
 * local environment, which `compose.lan.yaml` already opens to the phone: no
 * other port is opened, and nothing has to keep running for the phone to read
 * them.
 *
 * The request is signed with AWS Signature Version 4, the way every client of
 * an S3 interface signs it (https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html),
 * so that the tool needs no S3 library. The keys are the local constants of
 * `compose.yaml` and `docker/object-storage/s3.json`.
 */
import { createHash, createHmac } from 'node:crypto';

/** Where the public bucket is and how it is written to. */
export interface Bucket {
  /** The S3 interface as this machine reaches it, as `http://127.0.0.1:8333`. */
  readonly endpoint: string;
  readonly name: string;
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

/** An object to put: its key in the bucket, its bytes and the headers it is served with. */
export interface StoredObject {
  readonly key: string;
  readonly body: string;
  readonly contentType: string;
  /** `attachment; filename=…` for a file a browser downloads rather than shows. */
  readonly contentDisposition?: string;
}

/** A request signed for an S3 interface: the headers to send it with. */
export interface SignedRequest {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

const sha256 = (data: string) => createHash('sha256').update(data, 'utf8').digest('hex');
const hmac = (key: string | Buffer, data: string) =>
  createHmac('sha256', key).update(data, 'utf8').digest();

/** A path as Signature Version 4 encodes it: each segment, `/` kept. */
function encodedPath(path: string): string {
  return path
    .split('/')
    .map((segment) =>
      encodeURIComponent(segment).replace(
        /[!'()*]/g,
        (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
      ),
    )
    .join('/');
}

/**
 * Signs a request with no query (Signature Version 4, every header given
 * signed). `at` is the instant of the signature; the payload's hash is sent
 * as `x-amz-content-sha256` unless the headers already say it.
 */
export function signedRequest(request: {
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly at: Date;
}): SignedRequest {
  const url = new URL(request.url);
  const stamp = request.at
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const day = stamp.slice(0, 8);
  const lowered = Object.fromEntries(
    Object.entries(request.headers).map(([name, value]) => [name.toLowerCase(), value.trim()]),
  );
  const headers: Record<string, string> = {
    'x-amz-content-sha256': sha256(request.body),
    ...lowered,
    host: url.host,
    'x-amz-date': stamp,
  };
  const names = Object.keys(headers).sort();
  const signedNames = names.join(';');
  const canonical = [
    request.method,
    encodedPath(decodeURIComponent(url.pathname)),
    '',
    ...names.map((name) => `${name}:${headers[name] ?? ''}`),
    '',
    signedNames,
    headers['x-amz-content-sha256'],
  ].join('\n');
  const scope = `${day}/${request.region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', stamp, scope, sha256(canonical)].join('\n');
  const key = hmac(
    hmac(hmac(hmac(`AWS4${request.secretAccessKey}`, day), request.region), 's3'),
    'aws4_request',
  );
  const signature = createHmac('sha256', key).update(toSign, 'utf8').digest('hex');
  return {
    url: url.href,
    headers: {
      ...headers,
      authorization: `AWS4-HMAC-SHA256 Credential=${request.accessKeyId}/${scope}, SignedHeaders=${signedNames}, Signature=${signature}`,
    },
  };
}

/**
 * A file the browser downloads under its name: plain ASCII in `filename`, as
 * a header must be, and the name itself in `filename*` (RFC 6266).
 */
export function attachmentOf(fileName: string): string {
  const plain = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/** The address an object of the bucket is read from at `origin`, as the phone reads it. */
export function objectAddress(origin: string, bucket: string, key: string): string {
  return `${origin.replace(/\/+$/, '')}/${bucket}/${encodedPath(key)}`;
}

/** Puts `object` into the bucket, served from then on with its type and disposition. */
export async function putObject(bucket: Bucket, object: StoredObject): Promise<void> {
  const signed = signedRequest({
    method: 'PUT',
    url: objectAddress(bucket.endpoint, bucket.name, object.key),
    headers: {
      'content-type': object.contentType,
      // A phone that opens the page again reads it afresh.
      'cache-control': 'no-store',
      ...(object.contentDisposition === undefined
        ? {}
        : { 'content-disposition': object.contentDisposition }),
    },
    body: object.body,
    region: bucket.region,
    accessKeyId: bucket.accessKeyId,
    secretAccessKey: bucket.secretAccessKey,
    at: new Date(),
  });
  // `fetch` sets the host itself and refuses to be told it.
  const { host: _host, ...headers } = signed.headers;
  const response = await fetch(signed.url, { method: 'PUT', headers, body: object.body }).catch(
    (error: unknown) => {
      throw new Error(
        `The object store does not answer at ${bucket.endpoint} (${String(error)}). Is the local environment running?`,
      );
    },
  );
  if (!response.ok) {
    throw new Error(
      `The object store refused ${object.key}: ${String(response.status)} ${(await response.text()).slice(0, 300)}`,
    );
  }
}
