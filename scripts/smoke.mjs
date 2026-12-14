#!/usr/bin/env node
// @ts-check
/**
 * Smoke test of the local environment. Run it after `docker compose up --build --wait`:
 *
 *     node scripts/smoke.mjs        (or: pnpm smoke)
 *
 * It asks every service one question whose answer shows that the service is
 * the one we expect and is wired as decided. It changes nothing that matters:
 * what it creates is an anonymous user in the Authentication emulator, which
 * lives in memory, and one stored Route request, which counts towards the
 * limit of this machine's network address.
 *
 * Because it writes, it does not start against an API that publishes any city
 * but the fixed town of the fixtures (`scripts/fixed-town.mjs`). The API is
 * the one `PROMENADE_API` names, else the one at `PROMENADE_API_PORT`.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { refuseUnlessFixedTown } from './fixed-town.mjs';

const port = (/** @type {string} */ name, /** @type {number} */ fallback) =>
  process.env[name] ?? String(fallback);

const api = (
  process.env['PROMENADE_API'] ?? `http://127.0.0.1:${port('PROMENADE_API_PORT', 8080)}`
).replace(/\/+$/, '');
const auth = `http://127.0.0.1:${port('PROMENADE_FIREBASE_AUTH_PORT', 9099)}`;
const storage = `http://127.0.0.1:${port('PROMENADE_OBJECT_STORAGE_PORT', 8333)}`;
const mail = `http://127.0.0.1:${port('PROMENADE_MAIL_UI_PORT', 8025)}`;
/** The credential of the local scheduler: the constant `compose.yaml` gives the API and the cron service. */
const scheduler = {
  'x-promenade-scheduler': process.env['SCHEDULER_SECRET'] ?? 'promenade-local-scheduler-secret',
};

/**
 * Where a launch stands once it has ended, waiting for it at most two
 * minutes: the API never waits for a job it launched, so the smoke test asks.
 */
async function endOf(/** @type {string} */ launchId) {
  const deadline = Date.now() + 120_000;
  for (;;) {
    const response = await fetch(`${api}/api/scheduler/launches/${launchId}`, {
      headers: scheduler,
    });
    const launch = await response.json();
    expect(response.status === 200, `launch ${launchId}: status ${response.status}`);
    if (['succeeded', 'failed', 'launch-failed'].includes(launch.state)) return launch;
    expect(Date.now() < deadline, `launch ${launchId} is still ${launch.state} after two minutes`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** @type {{ name: string, run: () => Promise<string> }[]} */
const checks = [
  {
    name: 'API: GET /health reports the database and PostGIS',
    async run() {
      const response = await fetch(`${api}/health`);
      const report = await response.json();
      expect(response.status === 200, `status ${response.status}: ${JSON.stringify(report)}`);
      expect(report.status === 'ok', `status field is ${report.status}`);
      expect(report.database.reachable === true, 'the database is not reachable');
      expect(
        /^\d+\.\d+/.test(report.database.postgisVersion ?? ''),
        `no PostGIS version: ${JSON.stringify(report.database)}`,
      );
      return `Postgres ${report.database.postgresVersion}, PostGIS ${report.database.postgisVersion}`;
    },
  },
  {
    name: 'API: GET /health/live answers',
    async run() {
      const response = await fetch(`${api}/health/live`);
      expect(response.status === 200, `status ${response.status}`);
      return 'ok';
    },
  },
  {
    name: 'API: a client states its version, and an answer without it is the error envelope',
    async run() {
      const withVersion = await fetch(`${api}/api/compatibility`, {
        headers: { 'x-promenade-client': 'console/0.0.0' },
      });
      const report = await withVersion.json();
      expect(withVersion.status === 200, `status ${withVersion.status}: ${JSON.stringify(report)}`);

      const without = await fetch(`${api}/api/compatibility`);
      const envelope = await without.json();
      expect(
        without.status === 400 && envelope?.error?.code === 'client.version-missing',
        `without the header: status ${without.status}, ${JSON.stringify(envelope)}`,
      );
      return `minimum versions ${JSON.stringify(report.minimumClientVersion)}; without the header: ${envelope.error.code}`;
    },
  },
  {
    name: 'Public web: GET / is rendered on the server inside the API',
    async run() {
      const response = await fetch(`${api}/`);
      const html = await response.text();
      expect(response.status === 200, `status ${response.status}`);
      expect(
        (response.headers.get('content-type') ?? '').includes('text/html'),
        `content type is ${response.headers.get('content-type')}`,
      );
      expect(html.includes('Promenade'), 'the page does not contain the name of the product');
      const title = /<title[^>]*>([^<]*)<\/title>/.exec(html)?.[1];
      return `${html.length} bytes of HTML, title "${title ?? '(none)'}"`;
    },
  },
  {
    name: 'Public web: every file the page names is served',
    async run() {
      // Scripts, style sheets and typefaces: a page whose files answer 404 still renders, in fallback faces.
      const html = await (await fetch(`${api}/`)).text();
      const files = [
        ...new Set(
          [...html.matchAll(/["'(](\/(?:assets|_expo)\/[^"'()\s]+)["')]/g)].map(
            (match) => match[1],
          ),
        ),
      ];
      expect(files.length > 0, 'the page names no file of its own');
      for (const file of files) {
        const response = await fetch(`${api}${file}`);
        expect(response.status === 200, `${file}: status ${response.status}`);
        await response.arrayBuffer();
      }
      const typefaces = files.filter((file) => /\.(ttf|otf|woff2?)$/.test(file ?? '')).length;
      expect(typefaces > 0, 'the page names no typeface');
      return `${files.length} files, ${typefaces} of them typefaces`;
    },
  },
  {
    name: 'Public web: every section of the shell is rendered on the server',
    async run() {
      // The address of a page and the words of its first-level heading in each language: the
      // three sections of the bar — the request, the Routes and the Profile — and the pages
      // opened from them. The language is the one a person chose, kept in a cookie.
      const sections = [
        ['/', { ru: 'Спланировать маршрут', en: 'Plan a route' }],
        ['/routes', { ru: 'Маршруты', en: 'Routes' }],
        ['/profile', { ru: 'Профиль', en: 'Profile' }],
        ['/outing', { ru: 'Прогулка', en: 'Outing' }],
        ['/settings', { ru: 'Настройки', en: 'Settings' }],
      ];
      for (const [path, headings] of sections) {
        for (const [language, heading] of Object.entries(headings)) {
          const response = await fetch(`${api}${path}`, {
            headers: { cookie: `promenade_language=${language}` },
          });
          const html = await response.text();
          expect(response.status === 200, `${path} (${language}): status ${response.status}`);
          expect(
            new RegExp(`<h1[^>]*>${heading}</h1>`).test(html),
            `${path} (${language}): no first-level heading "${heading}" in the HTML`,
          );
        }
      }
      return `${sections.length} pages in two languages, each with its heading`;
    },
  },
  {
    name: 'Public web: the files of the map are served',
    async run() {
      // The map asks for its worker and its glyph ranges once it is drawn: no
      // page names them, so the check above cannot see them.
      const mobile = fileURLToPath(new URL('../apps/mobile/', import.meta.url));
      const shipped = JSON.parse(
        readFileSync(join(mobile, 'src/map/shipping/map-files.json'), 'utf8'),
      );
      const glyphs = shipped.glyphs.split('/{')[0];
      const files = [`/${shipped.folder}/${shipped.worker}`];
      for (const face of readdirSync(join(mobile, shipped.source, glyphs))) {
        for (const file of readdirSync(join(mobile, shipped.source, glyphs, face))) {
          files.push(`/${shipped.folder}/${glyphs}/${encodeURIComponent(face)}/${file}`);
        }
      }
      for (const file of files) {
        const response = await fetch(`${api}${file}`);
        expect(response.status === 200, `${file}: status ${response.status}`);
        expect((await response.arrayBuffer()).byteLength > 0, `${file}: empty`);
      }
      const ranges = files.filter((file) => file.endsWith('.pbf')).length;
      expect(ranges >= 2, 'the application ships fewer than two glyph ranges');
      return `${files.length} files, ${ranges} of them glyph ranges`;
    },
  },
  {
    name: 'The fixed town: its city version is published, with its Places and its map',
    async run() {
      const headers = { 'x-promenade-client': 'console/0.0.0', 'content-type': 'application/json' };
      const listed = await fetch(`${api}/api/cities`, { headers });
      const list = await listed.json();
      expect(listed.status === 200, `GET /api/cities: status ${listed.status}`);
      const town = (list.cities ?? []).find(
        (/** @type {{ versionId: string | null }} */ city) => city.versionId !== null,
      );
      expect(
        town !== undefined,
        'no city has a published version. Publish the fixed town first: docker compose run --rm job fixed-city',
      );

      // The middle of the first ring of the boundary: a point inside the town.
      const ring = town.boundary.coordinates[0][0];
      const middle = (/** @type {0 | 1} */ axis) =>
        ring.reduce((/** @type {number} */ sum, /** @type {number[]} */ at) => sum + at[axis], 0) /
        ring.length;
      const near = await fetch(`${api}/api/cities/${town.cityId}/places/near`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          point: { latitude: middle(1), longitude: middle(0) },
          radiusMeters: 5000,
          limit: 200,
        }),
      });
      const nearby = await near.json();
      expect(near.status === 200, `places near: status ${near.status}: ${JSON.stringify(nearby)}`);
      expect(nearby.places.length > 0, 'the published version holds no Place near the middle');

      const mapAnswer = await fetch(`${api}/api/cities/${town.cityId}/map`, { headers });
      const map = await mapAnswer.json();
      expect(mapAnswer.status === 200, `map: status ${mapAnswer.status}: ${JSON.stringify(map)}`);
      // The archive is read by range requests from the public bucket, with no tile server.
      const head = await fetch(map.archiveUrl, { headers: { range: 'bytes=0-6' } });
      expect(head.status === 206, `the map archive: expected 206 for a range, got ${head.status}`);
      const magic = new TextDecoder().decode(await head.arrayBuffer());
      expect(magic === 'PMTiles', `the map archive starts with "${magic}", not "PMTiles"`);

      return `city ${town.cityId}, version ${town.versionId}, ${nearby.places.length} Places near its middle; map: ${map.attribution}`;
    },
  },
  {
    name: 'A Route request with no token: verified options, a walking line for every leg',
    async run() {
      const headers = { 'x-promenade-client': 'web/0.0.0', 'content-type': 'application/json' };
      const list = await (await fetch(`${api}/api/cities`, { headers })).json();
      const town = (list.cities ?? []).find(
        (/** @type {{ versionId: string | null }} */ city) => city.versionId !== null,
      );
      expect(town !== undefined, 'no city has a published version');

      const ring = town.boundary.coordinates[0][0];
      const middle = (/** @type {0 | 1} */ axis) =>
        ring.reduce((/** @type {number} */ sum, /** @type {number[]} */ at) => sum + at[axis], 0) /
        ring.length;
      const door = { kind: 'point', latitude: middle(1), longitude: middle(0) };
      // Tomorrow at nine in the morning by the clock of Greenwich: a time of day at which a town is open.
      const tomorrow = new Date();
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      tomorrow.setUTCHours(9, 0, 0, 0);

      const response = await fetch(`${api}/api/routes/requests`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          cityId: town.cityId,
          travelMode: 'foot',
          members: [{ memberId: 'guest', interests: [], dealbreakers: [], pace: 'normal' }],
          start: door,
          finish: door,
          when: { kind: 'at', startAt: tomorrow.getTime() / 1000 },
          durationSeconds: 3 * 3600,
          goInside: true,
          unusualPercent: 50,
          excludeUnknownHours: false,
          pinnedPlaceIds: [],
          requestedKindIds: [],
          break: 'auto',
          optionNumber: 0,
        }),
      });
      const body = await response.json();
      expect(response.status === 201, `status ${response.status}: ${JSON.stringify(body)}`);
      expect(
        body.answer.outcome === 'options',
        `no Route was offered: ${JSON.stringify(body.answer)}`,
      );
      const routes = body.answer.routes;
      expect(routes.length >= 2, `${routes.length} option, where two or three are expected`);
      for (const offered of routes) {
        expect(
          offered.legLines.length === offered.route.legs.length &&
            offered.legLines.every((/** @type {unknown[]} */ line) => line.length >= 2),
          `option ${offered.route.optionNumber} has a leg without its walking line`,
        );
      }
      const stops = routes.map(
        (/** @type {{ route: { stops: unknown[] } }} */ offered) => offered.route.stops.length,
      );
      return `${routes.length} options of ${stops.join(', ')} stops on version ${body.versions.cityVersion.versionId.slice(0, 12)}…, request ${body.requestId}`;
    },
  },
  {
    name: 'Scheduler: the worker and a job are launched through the API, and each ends with status 0',
    async run() {
      const ended = [];
      for (const target of [
        { kind: 'job', name: 'environment-report', args: [] },
        { kind: 'worker' },
      ]) {
        const response = await fetch(`${api}/api/scheduler/launches`, {
          method: 'POST',
          headers: { ...scheduler, 'content-type': 'application/json' },
          body: JSON.stringify({ target }),
        });
        const answer = await response.json();
        expect(
          response.status === 202,
          `launch: status ${response.status}: ${JSON.stringify(answer)}`,
        );
        const launch = await endOf(answer.launchId);
        expect(
          launch.state === 'succeeded' && launch.exitCode === 0,
          `${JSON.stringify(target)} ended ${launch.state}, status ${launch.exitCode}: ${launch.failure ?? ''}`,
        );
        ended.push(`${target.kind === 'worker' ? 'worker' : target.name} 0`);
      }
      const refused = await fetch(`${api}/api/scheduler/launches`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target: { kind: 'worker' } }),
      });
      expect(refused.status === 403, `without the credential: status ${refused.status}`);
      return `${ended.join(', ')}; refused without the credential`;
    },
  },
  {
    name: 'Scheduler: a tick fired by hand launches what is due once in its hour, and each job ends with status 0',
    async run() {
      const tick = async () => {
        const response = await fetch(`${api}/api/scheduler/tick`, {
          method: 'POST',
          headers: scheduler,
        });
        const report = await response.json();
        expect(
          response.status === 200,
          `tick: status ${response.status}: ${JSON.stringify(report)}`,
        );
        return report;
      };
      // The cron service may have ticked this hour already: then this tick does nothing, as the second must.
      const first = await tick();
      const second = await tick();
      expect(second.outcome === 'already-ticked', `a second tick in the hour: ${second.outcome}`);
      const launched = first.dispatched.filter(
        (/** @type {{ outcome: string }} */ one) => one.outcome === 'launched',
      );
      for (const one of launched) {
        const launch = await endOf(one.launchId);
        expect(
          launch.state === 'succeeded' && launch.exitCode === 0,
          `${one.taskId} ended ${launch.state}, status ${launch.exitCode}`,
        );
      }
      return first.outcome === 'ticked'
        ? `hour ${first.hour}: ${first.dispatched.map((/** @type {{ taskId: string, outcome: string }} */ one) => `${one.taskId} ${one.outcome}`).join(', ') || 'nothing due'}; the second tick did nothing`
        : `hour ${first.hour} had its tick already; this one and the next did nothing`;
    },
  },
  {
    name: 'Firebase Authentication emulator: an anonymous user (a Guest) can be created',
    async run() {
      const response = await fetch(
        `${auth}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=local-emulator`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ returnSecureToken: true }),
        },
      );
      const body = await response.json();
      expect(response.status === 200, `status ${response.status}: ${JSON.stringify(body)}`);
      expect(typeof body.idToken === 'string' && body.idToken.length > 0, 'no token returned');
      return `user ${body.localId}`;
    },
  },
  {
    name: 'Object storage: the public bucket is readable by anyone',
    async run() {
      // A missing object in a readable bucket is "not found", not "forbidden".
      const response = await fetch(`${storage}/promenade-public/smoke-test-no-such-object`);
      expect(response.status === 404, `expected 404, got ${response.status}`);
      return '404 for a missing object';
    },
  },
  {
    name: 'Object storage: the private bucket refuses a request without a signature',
    async run() {
      const response = await fetch(`${storage}/promenade-private/smoke-test-no-such-object`);
      expect(response.status === 403, `expected 403, got ${response.status}`);
      return '403 without a signature';
    },
  },
  {
    name: 'Mail catcher: its interface answers',
    async run() {
      const response = await fetch(`${mail}/api/v1/info`);
      const info = await response.json();
      expect(response.status === 200, `status ${response.status}`);
      return `Mailpit ${info.Version}`;
    },
  },
];

function expect(/** @type {boolean} */ condition, /** @type {string} */ message) {
  if (!condition) throw new Error(message);
}

await refuseUnlessFixedTown(api, 'a Guest and a stored Route request', 'web/0.0.0');

let failed = 0;
for (const check of checks) {
  try {
    console.log(`ok    ${check.name} — ${await check.run()}`);
  } catch (error) {
    failed += 1;
    console.error(
      `FAIL  ${check.name} — ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

if (failed > 0) {
  console.error(`\n${failed} of ${checks.length} checks failed.`);
  process.exit(1);
}
console.log(`\nAll ${checks.length} checks passed.`);
