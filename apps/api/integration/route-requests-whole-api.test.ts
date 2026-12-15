import { errorEnvelopeSchema } from '@promenade/contracts';
import { currentPlannerConfig } from '@promenade/planner/config';
import { verifyRoute } from '@promenade/verifier';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadCity } from '../src/modules/planning/internal/loaded-cities.ts';
import { defaultPlanningSettings } from '../src/modules/planning/internal/planning.settings.ts';
import { prepareRequest } from '../src/modules/planning/internal/prepare-request.ts';
import { testConfig } from '../src/testing/start-api.ts';
import { type EmulatorDevice, emulatorDevice } from './identity-emulator.ts';
import {
  answered,
  ask,
  type FixedTown,
  publishFixedTown,
  routesOf,
  rowsIn,
  type RunningPlanning,
  townRequest,
} from './planning-fixed-town.ts';

/**
 * The "Done when" of S1.1-07, end to end: `POST /api/routes/requests` through
 * the whole API as `app.module.ts` wires it — the check of the client's
 * version, the authentication guard with Firebase's own SDK against the
 * Authentication emulator, the limits of requests, the identity module and
 * the planning module — over the published version of the fixed town, against
 * the Postgres, the object storage and the emulator of the compose
 * environment.
 *
 * The other integration tests of planning start the two modules alone; what
 * only the whole wiring can show is here: a Guest is limited by the person,
 * and nothing on the way of a Route request makes a record of a person.
 */
const LIMIT = 3;

let fixed: FixedTown;
let api: RunningPlanning;
let device: EmulatorDevice;

const stored = (): Promise<number> => rowsIn(fixed.database, 'planning.route_request');
const persons = (): Promise<number> => rowsIn(fixed.database, 'identity.person');

/** What was counted, by key: `network 127.0.0.0/24`, `person <identifier>`. */
async function counted(): Promise<Record<string, number>> {
  const { rows } = await fixed.database.query<{ key: string; requests: number }>(
    "select key_kind || ' ' || key_value as key, requests from platform.costly_request_count",
  );
  return Object.fromEntries(rows.map((row) => [row.key, row.requests]));
}

beforeAll(async () => {
  fixed = await publishFixedTown();
  api = await fixed.start({
    whole: true,
    config: {
      rateLimits: {
        ...testConfig.rateLimits,
        routeRequest: { maxRequests: LIMIT, windowSeconds: 3600 },
        invitationAnswer: { maxRequests: LIMIT, windowSeconds: 3600 },
      },
    },
  });
  device = emulatorDevice();
}, 120_000);

afterAll(async () => {
  await device.removeCreatedUsers();
  await fixed.close();
});

describe('a Route request through the whole API, with the fixed town published', () => {
  it('sent with no token gets two or three verified options whose legs carry their walking lines, and creates no person record', async () => {
    const request = townRequest(fixed.town);

    const response = await answered(await ask(api, request));

    const routes = routesOf(response);
    expect(routes.length).toBeGreaterThanOrEqual(2);
    expect(routes.length).toBeLessThanOrEqual(3);

    // Verified once more here, by the verifier itself, against the problem of the request.
    const { problem } = prepareRequest({
      request,
      startAt: response.startAt,
      city: loadCity(fixed.town, 'foot'),
      settings: defaultPlanningSettings,
      config: currentPlannerConfig,
    });
    for (const { route, legLines } of routes) {
      expect(verifyRoute({ ...problem, optionNumber: route.optionNumber }, route)).toEqual([]);
      expect(route.stops.length).toBeGreaterThan(0);
      expect(legLines).toHaveLength(route.legs.length);
      for (const line of legLines) expect(line.length).toBeGreaterThanOrEqual(2);
    }

    expect(await stored()).toBe(1);
    expect(await counted()).toEqual({ 'network 127.0.0.0/24': 1 });
    expect(await persons()).toBe(0);
  });

  it('from one Guest is refused one over the limit with "too many requests", and a request that was rolled back did not count', async () => {
    const guest = await device.signInAnonymously();
    const person = `person ${guest.personId}`;
    const before = await stored();

    // One answered: counted by the person, not by the address it came from.
    await answered(await ask(api, townRequest(fixed.town), guest.token));
    expect((await counted())[person]).toBe(1);

    // One that fails in its unit of work, after it was counted and stored: rolled back.
    api.failNextStore();
    const failed = await ask(api, townRequest(fixed.town), guest.token);
    expect(errorEnvelopeSchema.parse(await failed.json()).error.code).toBe('server.unexpected');
    expect((await counted())[person]).toBe(1);
    expect(await stored()).toBe(before + 1);

    // Up to the limit: the rolled-back request took none of it.
    for (let sent = 1; sent < LIMIT; sent += 1) {
      await answered(await ask(api, townRequest(fixed.town), guest.token));
    }
    expect((await counted())[person]).toBe(LIMIT);

    // One over.
    const over = await ask(api, townRequest(fixed.town), guest.token);
    expect(over.status).toBe(429);
    const { error } = errorEnvelopeSchema.parse(await over.json());
    expect(error.code).toBe('request.too-many');
    expect(error.retryAfterSeconds).toBeGreaterThan(0);
    expect(over.headers.get('retry-after')).toBe(String(error.retryAfterSeconds));
    expect((await counted())[person]).toBe(LIMIT);
    expect(await stored()).toBe(before + LIMIT);

    // The limit is the Guest's own: another Guest and a caller with no token, at the
    // same network address, are still answered.
    const other = await device.signInAnonymously();
    await answered(await ask(api, townRequest(fixed.town), other.token));
    await answered(await ask(api, townRequest(fixed.town)));
    expect((await counted())[`person ${other.personId}`]).toBe(1);

    // A Route asked for is no remembered action, with a token as without one
    // (ADR-0019, point 1): verifying the token of a Guest wrote nothing.
    expect(await persons()).toBe(0);
  });

  it('with a forged token is refused before anything is planned, stored or counted', async () => {
    const before = [await stored(), await counted()];

    const refused = await ask(api, townRequest(fixed.town), device.forgedToken());

    expect(refused.status).toBe(401);
    expect(errorEnvelopeSchema.parse(await refused.json()).error.code).toBe(
      'access.unauthenticated',
    );
    expect([await stored(), await counted()]).toEqual(before);
    expect(await persons()).toBe(0);
  });
});
