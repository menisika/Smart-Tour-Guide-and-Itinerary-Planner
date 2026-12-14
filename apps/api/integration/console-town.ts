import type { AddressInfo } from 'node:net';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  AUTHORIZATION_HEADER,
  CLIENT_VERSION_HEADER,
  type Endpoint,
  type InternalRole,
} from '@promenade/contracts';
import type { Pool } from 'pg';

import { AppModule } from '../src/app.module.ts';
import { configureApi } from '../src/configure-api.ts';
import {
  AUDIT_LOG,
  type AuditLog,
  ROLES_API,
  type RolesApi,
} from '../src/modules/identity/index.ts';
import {
  KEY_PLACES_API,
  type KeyPlacesApi,
  type Place,
  PLACE_CHANGES_API,
  type PlaceChangesApi,
  PLACES_API,
  type PlacesApi,
  POPULARITY_API,
  type PopularityApi,
} from '../src/modules/places/index.ts';
import { townSeedDir } from '../src/modules/places/internal/gathering/testing/town-sources.ts';
import { readSeed } from '../src/modules/places/internal/seed/seed-files.ts';
import { AuthenticationModule } from '../src/platform/auth/index.ts';
import { APP_CONFIG } from '../src/platform/config/app-config.ts';
import { UnitOfWork } from '../src/platform/database/index.ts';
import { IDENTITY_PROVIDER } from '../src/ports/identity-provider/index.ts';
import { JOB_EXECUTOR, type JobExecutor } from '../src/ports/job-launcher/index.ts';
import {
  InMemoryIdentityProvider,
  type SignedIn,
} from '../src/ports/identity-provider/testing/in-memory-identity-provider.ts';
import { townBase, type TownBase } from './gathered-town.ts';

/**
 * The console's endpoints over the fixed town (S1.3-05): the town gathered
 * from the doubles of its Sources into a database of the test's own, its
 * Curator's decisions written, its popularity composed and its Key Places
 * seeded — as `job fixed-city` puts it on its feet —, and the whole API over
 * it as `app.module.ts` wires it, its roles and audit log in that database.
 * Tokens are those of an in-memory identity provider: who holds which role is
 * the database's, which is what the guard reads.
 */
export interface ConsoleTown {
  readonly town: TownBase;
  readonly cityId: string;
  readonly baseUrl: string;
  readonly app: NestExpressApplication;
  readonly identities: InMemoryIdentityProvider;
  /** A person with the Curator's role, one with the Moderator's, and a Guest with none. */
  readonly curator: SignedIn;
  readonly moderator: SignedIn;
  readonly guest: SignedIn;
  readonly audit: AuditLog;
  readonly roles: RolesApi;
  readonly unitOfWork: UnitOfWork;
  readonly changes: PlaceChangesApi;
  readonly keyPlaces: KeyPlacesApi;
  /** A connection of the test's own to its database: what was committed, and nothing else. */
  readonly observer: Pool;
  /** The Place of the town that the seed names by this key, as the base holds it now. */
  place(key: string): Promise<Place>;
  /** The names the seed gives the Place of a key, by language. */
  namesOf(key: string): Promise<Readonly<Record<string, string>>>;
  /** Asks an endpoint as a person, the Curator by default. */
  ask(
    endpoint: Endpoint,
    input?: {
      readonly params?: Readonly<Record<string, string>>;
      readonly query?: Readonly<Record<string, string>>;
      readonly body?: unknown;
    },
    token?: string | null,
  ): Promise<{ readonly status: number; readonly body: unknown }>;
  /** Builds and publishes the town's version, and reads it. */
  build(): Promise<Awaited<ReturnType<PlacesApi['publishedCity']>>>;
  grant(person: SignedIn, ...roles: InternalRole[]): Promise<void>;
  close(): Promise<void>;
}

const CLIENT = { [CLIENT_VERSION_HEADER]: 'console/1.0.0' };

/**
 * How the town's API is started: `executor` stands for the executor of the
 * jobs the API launches — a recording one, so that a start by hand launches
 * no process of the machine.
 */
export interface ConsoleTownOptions {
  readonly executor?: JobExecutor;
}

export async function consoleTown(options: ConsoleTownOptions = {}): Promise<ConsoleTown> {
  const town = await townBase();
  const cityId = await town.loadFrame();
  await town.gather();
  await town.decide();
  await town.app.get<PopularityApi>(POPULARITY_API).replayCity(cityId, townSeedDir);
  const keyPlaces = town.app.get<KeyPlacesApi>(KEY_PLACES_API);
  await keyPlaces.seedKeyPlaces(cityId);

  const identities = new InMemoryIdentityProvider();
  const building = Test.createTestingModule({
    imports: [AppModule, AuthenticationModule],
  })
    .overrideProvider(APP_CONFIG)
    .useValue(town.config)
    .overrideProvider(IDENTITY_PROVIDER)
    .useValue(identities);
  if (options.executor !== undefined) {
    building.overrideProvider(JOB_EXECUTOR).useValue(options.executor);
  }
  const moduleRef = await building.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  app.useLogger(false);
  configureApi(app, town.config);
  await app.listen(0, '127.0.0.1');
  const baseUrl = `http://127.0.0.1:${String((app.getHttpServer().address() as AddressInfo).port)}`;

  const roles = app.get<RolesApi>(ROLES_API, { strict: false });
  const unitOfWork = app.get(UnitOfWork, { strict: false });
  const grant = async (person: SignedIn, ...granted: InternalRole[]) => {
    await unitOfWork.run((tx) =>
      roles.grantRoles(tx, person.personId, granted, { kind: 'job', job: 'console-test' }),
    );
  };
  const curator = identities.signInWithAddress('curator@example.test');
  const moderator = identities.signInWithAddress('moderator@example.test');
  const guest = identities.signInAnonymously();
  await grant(curator, 'curator');
  await grant(moderator, 'moderator');

  const seed = await readSeed(townSeedDir);
  const seedPlace = (key: string) => {
    const found = seed.places.find((one) => one.key === key);
    if (found === undefined) throw new Error(`The seed of the town has no Place "${key}".`);
    return found;
  };
  const observer = town.scratch.pool(2);

  return {
    town,
    cityId,
    baseUrl,
    app,
    identities,
    curator,
    moderator,
    guest,
    audit: app.get<AuditLog>(AUDIT_LOG, { strict: false }),
    roles,
    unitOfWork,
    changes: app.get<PlaceChangesApi>(PLACE_CHANGES_API, { strict: false }),
    keyPlaces,
    observer,
    place: async (key) => {
      const local = seedPlace(key).names.find((name) => name.local)?.name;
      const places = await town.base.placesOfCity(cityId);
      const found = places.find((place) =>
        place.names.some((name) => name.local && name.name === local),
      );
      if (found === undefined) throw new Error(`The base holds no Place of the seed's "${key}".`);
      return found;
    },
    namesOf: (key) =>
      Promise.resolve(
        Object.fromEntries(seedPlace(key).names.map((name) => [name.locale, name.name])),
      ),
    ask: async (endpoint, input = {}, token) => {
      const path = endpoint.path.replace(/:(\w+)/g, (_match, name: string) =>
        encodeURIComponent(input.params?.[name] ?? ''),
      );
      const query =
        input.query === undefined ? '' : `?${new URLSearchParams({ ...input.query }).toString()}`;
      const bearer = token === undefined ? curator.token : token;
      const response = await fetch(`${baseUrl}${path}${query}`, {
        method: endpoint.method,
        headers: {
          ...CLIENT,
          'content-type': 'application/json',
          ...(bearer === null ? {} : { [AUTHORIZATION_HEADER]: `Bearer ${bearer}` }),
        },
        ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
      });
      const body: unknown = await response.json();
      return { status: response.status, body };
    },
    build: async () => {
      await town.build(cityId);
      return town.app.get<PlacesApi>(PLACES_API).publishedCity(cityId, 'foot');
    },
    grant,
    close: async () => {
      await observer.end();
      await app.close();
      await town.close();
    },
  };
}
