import type { AddressInfo } from 'node:net';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  AUTHORIZATION_HEADER,
  citiesEndpoint,
  CLIENT_VERSION_HEADER,
  compatibilityEndpoint,
  healthEndpoint,
  livenessEndpoint,
} from '@promenade/contracts';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.ts';
import { configureApi } from '../src/configure-api.ts';
import { applyMigrations } from '../src/migrate.ts';
import { IDENTITY_API, type IdentityApi, IdentityModule } from '../src/modules/identity/index.ts';
import { AuthenticationModule } from '../src/platform/auth/index.ts';
import { APP_CONFIG, type AppConfig } from '../src/platform/config/app-config.ts';
import { UnitOfWork } from '../src/platform/database/index.ts';
import { testConfig } from '../src/testing/start-api.ts';
import { emulatorDevice, emulatorHost, PROJECT_ID } from './identity-emulator.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * A person record exists on the server only from the first action the server
 * must remember (ADR-0019, point 1): the first "Lane done when" of the lane
 * "Guest identity and token verification" of S1.1-07.
 *
 * The whole API runs against a database of its own on the compose Postgres
 * and verifies the tokens of real anonymous users of the compose
 * Authentication emulator.
 */
const CLIENT = { [CLIENT_VERSION_HEADER]: 'web/1.0.0' };

/** What a person opens without doing anything the server must remember. */
const pages = [livenessEndpoint, healthEndpoint, compatibilityEndpoint, citiesEndpoint];

describe('the record of a person, against the compose database and Authentication emulator', () => {
  const device = emulatorDevice();
  let scratch: ScratchDatabase;
  let app: NestExpressApplication;
  let baseUrl: string;
  let observer: Pool;
  let unitOfWork: UnitOfWork;
  let identity: IdentityApi;

  /** What another connection sees, so only what has been committed. */
  const persons = async () => {
    const result = await observer.query<{ person_id: string; registered: boolean }>(
      'select person_id, registered from identity.person order by person_id',
    );
    return result.rows;
  };

  const open = (path: string, token?: string) =>
    fetch(`${baseUrl}${path}`, {
      headers: {
        ...CLIENT,
        ...(token === undefined ? {} : { [AUTHORIZATION_HEADER]: `Bearer ${token}` }),
      },
    });

  beforeAll(async () => {
    scratch = await createScratchDatabase();
    await applyMigrations(scratch.url, { quiet: true });

    const config: AppConfig = {
      ...testConfig,
      databaseUrl: scratch.url,
      databaseUrlDirect: scratch.url,
      identity: { firebaseProjectId: PROJECT_ID, firebaseAuthEmulatorHost: emulatorHost },
    };
    // Each of the two modules is one module however often it is imported, so
    // this holds whether or not the application already imports them.
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, AuthenticationModule, IdentityModule],
    })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.useLogger(false);
    configureApi(app, config);
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;

    unitOfWork = app.get(UnitOfWork, { strict: false });
    identity = app.get<IdentityApi>(IDENTITY_API, { strict: false });
    observer = scratch.pool(1);
  });

  beforeEach(async () => {
    // A grant of a role refers to its person, so the two go together.
    await observer.query('truncate identity.internal_role, identity.person');
  });

  afterAll(async () => {
    await device.removeCreatedUsers();
    await observer.end();
    await app.close();
    await scratch.drop();
  });

  it('opening any number of pages creates no record, with a token or without one', async () => {
    const guest = await device.signInAnonymously();

    for (let round = 0; round < 5; round += 1) {
      for (const page of pages) {
        expect((await open(page.path)).status, page.path).toBe(200);
        expect((await open(page.path, guest.token)).status, page.path).toBe(200);
      }
    }

    expect(await persons()).toEqual([]);
  });

  it('a token that is refused creates no record either', async () => {
    const guest = await device.signInAnonymously();

    const expired = await open(citiesEndpoint.path, device.expiredTokenOf(guest.personId));
    const forged = await open(citiesEndpoint.path, device.forgedToken());

    expect(expired.status).toBe(401);
    expect(forged.status).toBe(401);
    expect(await persons()).toEqual([]);
  });

  it('the first remembered action creates the record, and calling the operation twice leaves exactly one', async () => {
    const guest = await device.signInAnonymously();
    // The guard has verified the token and still nothing is kept.
    expect((await open(citiesEndpoint.path, guest.token)).status).toBe(200);
    expect(await persons()).toEqual([]);

    await unitOfWork.run((tx) => identity.ensurePerson(tx, guest.personId));
    await unitOfWork.run((tx) => identity.ensurePerson(tx, guest.personId));

    expect(await persons()).toEqual([{ person_id: guest.personId, registered: false }]);
  });

  it('twice in one unit of work leaves exactly one', async () => {
    const guest = await device.signInAnonymously();

    await unitOfWork.run(async (tx) => {
      await identity.ensurePerson(tx, guest.personId);
      await identity.ensurePerson(tx, guest.personId);
    });

    expect(await persons()).toEqual([{ person_id: guest.personId, registered: false }]);
  });

  it('units of work that create the same person at once leave exactly one, and none fails', async () => {
    const guest = await device.signInAnonymously();

    const outcomes = await Promise.allSettled(
      Array.from({ length: 12 }, () =>
        unitOfWork.run((tx) => identity.ensurePerson(tx, guest.personId)),
      ),
    );

    expect(outcomes.map((outcome) => outcome.status)).toEqual(Array(12).fill('fulfilled'));
    expect(await persons()).toEqual([{ person_id: guest.personId, registered: false }]);
  });

  it('keeps one record for each of two Guests', async () => {
    const first = await device.signInAnonymously();
    const second = await device.signInAnonymously();

    await unitOfWork.run((tx) => identity.ensurePerson(tx, first.personId));
    await unitOfWork.run((tx) => identity.ensurePerson(tx, second.personId));
    await unitOfWork.run((tx) => identity.ensurePerson(tx, first.personId));

    // Compared as sets: the database and JavaScript order letters of two cases differently.
    expect((await persons()).map((person) => person.person_id).sort()).toEqual(
      [first.personId, second.personId].sort(),
    );
  });

  it('a remembered action that is rolled back leaves no record, and the next one creates it', async () => {
    const guest = await device.signInAnonymously();

    await expect(
      unitOfWork.run(async (tx) => {
        await identity.ensurePerson(tx, guest.personId);
        throw new Error('the action failed after the person was ensured');
      }),
    ).rejects.toThrow('the action failed');
    expect(await persons()).toEqual([]);

    await unitOfWork.run((tx) => identity.ensurePerson(tx, guest.personId));
    expect(await persons()).toEqual([{ person_id: guest.personId, registered: false }]);
  });

  it('does not change a record that exists: a registered person stays registered', async () => {
    const guest = await device.signInAnonymously();
    await unitOfWork.run((tx) => identity.ensurePerson(tx, guest.personId));
    const before = await observer.query<{ created_at: Date }>(
      'update identity.person set registered = true returning created_at',
    );

    await unitOfWork.run((tx) => identity.ensurePerson(tx, guest.personId));

    const after = await observer.query<{ registered: boolean; created_at: Date }>(
      'select registered, created_at from identity.person',
    );
    expect(after.rows).toEqual([{ registered: true, created_at: before.rows[0]?.created_at }]);
  });

  it('keeps nothing personal: the identifier, the registered flag and the time, and no other column', async () => {
    const columns = await observer.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'identity' and table_name = 'person' order by column_name`,
    );

    expect(columns.rows.map((row) => row.column_name)).toEqual([
      'created_at',
      'person_id',
      'registered',
    ]);
  });
});
