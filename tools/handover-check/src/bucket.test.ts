import { describe, expect, it } from 'vitest';

import { objectAddress, signedRequest } from './bucket.ts';

/** The keys of the examples of Amazon's own page of Signature Version 4. */
const EXAMPLE = {
  region: 'us-east-1',
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  at: new Date('2013-05-24T00:00:00Z'),
};

const signatureOf = (authorization: string | undefined) =>
  /Signature=([0-9a-f]{64})$/.exec(authorization ?? '')?.[1];

describe('the signature of a request to the bucket (Signature Version 4)', () => {
  // https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html, "Example: GET Object".
  it('gives the signature of the documented GET example', () => {
    const signed = signedRequest({
      ...EXAMPLE,
      method: 'GET',
      url: 'https://examplebucket.s3.amazonaws.com/test.txt',
      headers: { range: 'bytes=0-9' },
      body: '',
    });
    expect(signed.headers['authorization']).toContain(
      'Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,',
    );
    expect(signatureOf(signed.headers['authorization'])).toBe(
      'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
    );
  });

  // The same page, "Example: PUT Object": a path that holds a character the signature encodes.
  it('gives the signature of the documented PUT example', () => {
    const signed = signedRequest({
      ...EXAMPLE,
      method: 'PUT',
      url: 'https://examplebucket.s3.amazonaws.com/test$file.text',
      headers: {
        date: 'Fri, 24 May 2013 00:00:00 GMT',
        'x-amz-storage-class': 'REDUCED_REDUNDANCY',
      },
      body: 'Welcome to Amazon S3.',
    });
    expect(signed.headers['x-amz-content-sha256']).toBe(
      '44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072',
    );
    expect(signatureOf(signed.headers['authorization'])).toBe(
      '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd',
    );
  });

  it('signs a key with spaces as the address that is sent', () => {
    const address = objectAddress('http://127.0.0.1:8333/', 'promenade-public', 'check/A walk.gpx');
    expect(address).toBe('http://127.0.0.1:8333/promenade-public/check/A%20walk.gpx');
    const signed = signedRequest({
      ...EXAMPLE,
      method: 'PUT',
      url: address,
      headers: {},
      body: '',
    });
    expect(signed.url).toBe(address);
    expect(signed.headers['host']).toBe('127.0.0.1:8333');
  });
});
