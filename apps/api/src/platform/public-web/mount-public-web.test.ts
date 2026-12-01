import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { CLIENT_FILE_OPTIONS, isApiPath } from './mount-public-web.ts';

describe('isApiPath', () => {
  it.each(['/api', '/api/', '/api/routes/42', '/health', '/health/live'])(
    'leaves %s to the API',
    (path) => {
      expect(isApiPath(path)).toBe(true);
    },
  );

  it.each(['/', '/routes/42', '/invitations/abc', '/apiary', '/healthy', '/_expo/static/app.js'])(
    'gives %s to the public web',
    (path) => {
      expect(isApiPath(path)).toBe(false);
    },
  );
});

@Module({})
class EmptyModule {}

describe('the files of the client build', () => {
  const cleanUp: (() => Promise<void> | void)[] = [];

  afterEach(async () => {
    for (const step of cleanUp.splice(0)) await step();
  });

  it('serves an asset that Expo exported under a pnpm path', async () => {
    // Where `expo export` puts a typeface of a package installed by pnpm.
    const asset =
      'assets/__node_modules/.pnpm/a-font@1.0.0/node_modules/a-font/Regular.0123abcd.ttf';
    const clientDir = mkdtempSync(join(tmpdir(), 'promenade-client-'));
    cleanUp.push(() => {
      rmSync(clientDir, { recursive: true, force: true });
    });
    mkdirSync(join(clientDir, asset, '..'), { recursive: true });
    writeFileSync(join(clientDir, asset), 'the bytes of a typeface');

    const testing = await Test.createTestingModule({ imports: [EmptyModule] }).compile();
    const app = testing.createNestApplication<NestExpressApplication>();
    cleanUp.push(() => app.close());
    app.useStaticAssets(clientDir, CLIENT_FILE_OPTIONS);
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;

    const response = await fetch(`http://127.0.0.1:${port}/${asset}`);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('the bytes of a typeface');
  });
});
