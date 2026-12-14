// The Route request, end to end, in a real browser (S1.1-09): the web build of
// the application from this working tree, against a running API with a city
// published. Every walk begins in a browser that has never been here — at the
// set-up of the first launch, skipped or gone through — and goes on from the
// form: with a point picked on the map to the Routes offered on the map,
// "another option" and one of them opened; from a position of the browser,
// sent as its cell; and from a request nothing fits to the one tap that
// relaxes it. The request sent is checked to carry the member the set-up made.
// One walk saves the option it opened: the first save makes the Guest in the
// Authentication emulator and exactly one person record on the server, and
// with the network off the browser still holds the saved Route whole (S1.2-01).
// Still with no network, the Route opens from the collection and a Place is
// removed from it; back online the server replays the edit to the same
// version, an own Place of three hours breaks the time and lists its size, a
// tap on the map finds a Place of the city that is no spare and adds it, and
// the Route is named and deleted, here and on the server (S1.2-02).
// Another walk shares a Route planned from the position and opens its Route
// Page in a browser that has never been here, takes a copy there, and reads
// the page as the API's own server writes it for a messenger (S1.2-04).
// Two more walks open the sections as the server rendered them and hold what
// the browser takes over to it. Each step is also held to WCAG 2.2 level AA by
// axe-core, and a walk fails on any error of the page and on any sign that
// the page of the server and the page of the browser disagreed.
//
//   pnpm build && pnpm --filter @promenade/mobile export:web
//   pnpm test:e2e:web
//
// The API is the one of the local environment (`pnpm up`), or the one
// `PROMENADE_API` names. The walk that saves also asks the environment's
// Postgres and Authentication emulator, at `PROMENADE_POSTGRES_PORT` (5433) and
// `PROMENADE_FIREBASE_AUTH_PORT` (9099), and needs a web build compiled for
// that emulator (the variables `EXPO_PUBLIC_FIREBASE_*` of
// `apps/mobile/.env.example` when it is exported): a build with no Firebase
// project has no Guests. The API serves a web build of its own image, which
// may be older than this working tree; so the script serves the export of
// this tree itself — its pages rendered by Expo's server build, its files as
// they are — on a free port, and hands `/api` and `/health` on to the API.
// The page and the API are then one origin, as in the image. This server
// has no reader of Route Pages inside it, so a Route Page it renders shows
// its loading state and the browser reads the Route; the walk that shares
// reads the page from the API's own server as well, as a messenger would,
// and so needs an image built from this tree (`docker compose up --build`).
//
// It needs Chrome on the machine (`CHROME_CHANNEL` names another channel
// Playwright knows). `--shots <folder>` keeps a picture of every step, and
// `--only <walk>` runs one walk. Nothing here names a city: the script asks
// the API which city is published. Because the walks write — Guests, saved
// Routes, Route requests — they do not start against an API that publishes any
// city but the fixed town of the fixtures (`scripts/fixed-town.mjs`): set
// `PROMENADE_API` to your own environment.
//
// The walks do not depend on the hour or the day they are run at. Those that
// expect two or three options state when through the form — «Date and time»,
// the next day, ten in the morning by the clock of the city — and the day they
// ask for is then told, never read from the machine's own clock (`--day`).
// One walk, `now-phone`, asks for "now" and takes whatever the planner rightly
// answers at that hour: one, two or three options, or nothing fits with its
// message. What it is shown then — which Routes, where their stops stand — is
// not the same at every hour, so the walk is also run at many (`--sweep`).
//
// `--clock HH:MM` runs the walks as if it were that hour by the clock of the
// city, and `--day N` as if it were the day N days after today (the city holds
// its Places' hours for a fortnight from the day it was built): the clock of
// the browser is moved there, and — the server's "now" being the server's own —
// a request for "now" is handed to the API as a request for that instant. It is
// how the night is walked by day. CI runs the walks at a told time, so that
// the hour of its run decides nothing.
//
// `--sweep` runs each walk that depends on the clock again at many told
// instants: `now-phone` on each of the next seven days, so on each day of the
// week, at an hour every three hours, begun an hour later on each day (so every
// hour of the day is visited, on two or three of the seven days); the walks
// that ask for the next morning once on each of the seven days. Every instant is
// told, so the result is the same whenever the sweep is run. `--sweep-step
// <hours>` changes the step: 1 visits every hour of every day.
//
// A run sends twelve Route requests, and they count towards the limit of the
// caller's network address (ADR-0028). Over it the walks fail and say so. The
// walks named `sections-…` send none.
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { chromium } from 'playwright';

import { refuseUnlessFixedTown } from '../../../../../../scripts/fixed-town.mjs';

const require = createRequire(import.meta.url);
const { formatDate, formatTime, translate } = await import('@promenade/i18n');

const { values: options } = parseArgs({
  options: {
    shots: { type: 'string' },
    only: { type: 'string' },
    clock: { type: 'string' },
    day: { type: 'string' },
    sweep: { type: 'boolean' },
    'sweep-step': { type: 'string' },
  },
});
const api = (process.env['PROMENADE_API'] ?? 'http://127.0.0.1:8080').replace(/\/+$/, '');
const exported = resolve(fileURLToPath(new URL('../../../../dist', import.meta.url)));
const clientDir = join(exported, 'client');
const serverDir = join(exported, 'server');

/** WCAG 2.2 level AA, as axe-core tags its rules. */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * The map with its streets on the screen: the base map of the city is in its
 * style, and it has drawn since. A map that has only its ground says neither.
 */
const MAP_DRAWN = '[data-map-base="true"][data-map-drawn="true"]';

/** How long a step may take: a cold planner answers within seconds. */
const STEP_MS = 30_000;

const failures = [];
/** @param {boolean} condition @param {string} message */
function expect(condition, message) {
  if (!condition) throw new Error(message);
}

// ── The clock of the city ───────────────────────────────────────────────────

/** @typedef {{ year: number, month: number, day: number, hour: number, minute: number }} WallClock */

/** What the clock of a time zone shows at an instant. @param {number} epochSeconds @param {string} timeZone @returns {WallClock} */
function wallClockAt(epochSeconds, timeZone) {
  const read = { year: 0, month: 0, day: 0, hour: 0, minute: 0 };
  const parts = new Intl.DateTimeFormat('en-u-ca-gregory-nu-latn', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(epochSeconds * 1000);
  for (const part of parts) if (part.type in read) read[part.type] = Number(part.value);
  return read;
}

/** The instant at which the clock of a time zone shows a time. @param {WallClock} wall @param {string} timeZone */
function instantOf(wall, timeZone) {
  const asIfUtc = (/** @type {WallClock} */ at) =>
    Date.UTC(at.year, at.month - 1, at.day, at.hour, at.minute) / 1000;
  const wanted = asIfUtc(wall);
  // Two rounds settle the offset, also on a day the clock is moved.
  let instant = wanted;
  for (let round = 0; round < 2; round += 1) {
    instant = wanted - (asIfUtc(wallClockAt(instant, timeZone)) - instant);
  }
  return instant;
}

/** The same day of the calendar, a number of days later. @param {WallClock} wall @param {number} days */
function daysLater(wall, days) {
  const moved = new Date(Date.UTC(wall.year, wall.month - 1, wall.day + days));
  return { year: moved.getUTCFullYear(), month: moved.getUTCMonth() + 1, day: moved.getUTCDate() };
}

/** The hour the walks that expect two or three options start at, by the clock of the city. */
const MORNING = { hour: 10, minute: 0 };

/**
 * The instant the walks are told it is (`--clock`), or `null` for the hour it
 * really is. Set once the time zone of the city is known.
 * @type {number | null}
 */
let toldNow = null;

// ── The web build of this working tree, at one origin with the API ──────────

const MEDIA_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.pbf': 'application/x-protobuf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

const isApiPath = (/** @type {string} */ path) =>
  path === '/api' || path.startsWith('/api/') || path === '/health' || path.startsWith('/health/');

/** A file of the client build for a path, or `null`. @param {string} path */
function clientFile(path) {
  const file = normalize(join(clientDir, decodeURIComponent(path)));
  if (!file.startsWith(clientDir + sep)) return null;
  return existsSync(file) && statSync(file).isFile() ? file : null;
}

/** Hands a request on to the API and its answer back. */
async function handOn(request, response) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (typeof value === 'string' && !['host', 'connection', 'content-length'].includes(name)) {
      headers.set(name, value);
    }
  }
  let body = chunks.length === 0 ? undefined : Buffer.concat(chunks);
  if (toldNow !== null && body !== undefined && request.url === '/api/routes/requests') {
    // The server reads "now" from its own clock, which no walk can move: under
    // `--clock` a request for "now" reaches it as a request for the told instant.
    const asked = JSON.parse(body.toString('utf8'));
    if (asked.when?.kind === 'now') {
      body = Buffer.from(JSON.stringify({ ...asked, when: { kind: 'at', startAt: toldNow } }));
    }
  }
  const answer = await fetch(`${api}${request.url}`, {
    method: request.method,
    headers,
    ...(body === undefined ? {} : { body }),
  });
  const answered = Buffer.from(await answer.arrayBuffer());
  response.writeHead(answer.status, {
    'content-type': answer.headers.get('content-type') ?? 'application/octet-stream',
    ...(answer.headers.has('retry-after')
      ? { 'retry-after': answer.headers.get('retry-after') }
      : {}),
  });
  response.end(answered);
}

async function serveWebBuild() {
  expect(
    existsSync(clientDir) && existsSync(serverDir),
    `No web build in ${exported}. Build it: pnpm build && pnpm --filter @promenade/mobile export:web`,
  );
  const renderPage = require('expo-server/adapter/http').createRequestHandler({ build: serverDir });
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    const fail = (/** @type {unknown} */ error) => {
      response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      response.end(String(error));
    };
    if (isApiPath(path)) {
      handOn(request, response).catch(fail);
      return;
    }
    const file = clientFile(path);
    if (file !== null) {
      response.writeHead(200, {
        'content-type': MEDIA_TYPES[extname(file)] ?? 'application/octet-stream',
      });
      response.end(readFileSync(file));
      return;
    }
    renderPage(request, response, (error) => {
      if (error === undefined) {
        response.writeHead(404);
        response.end();
      } else fail(error);
    }).catch(fail);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  const address = server.address();
  expect(address !== null && typeof address === 'object', 'the server has no address');
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

// ── The walks through the screen ────────────────────────────────────────────

const PHONE = { width: 390, height: 844 };
const WIDE = { width: 1280, height: 800 };

/**
 * The walks. Each begins in a browser with nothing kept, so the application
 * leads it to the set-up of the first launch; `setUp` says how the person
 * leaves it:
 *
 * - `skipped` — "skip" on the welcome page;
 * - `skipped-later` — a theme marked as liked, then "skip" on that page: a
 *   skipped set-up keeps the neutral Profile whatever was marked;
 * - `done` — a theme marked as liked, a Dealbreaker switched on, "done".
 *
 * `when` says when the Outing is: `morning` — stated through the form, the
 * next day at ten by the clock of the city, where two or three options are
 * expected whatever the hour of the run; `now` — whatever the planner
 * rightly answers at the hour of the run.
 *
 * `sweeps` says what a sweep (`--sweep`) varies for the walk: `hours` — the
 * hour and the day, as the walk asks for "now"; `days` — the day, as the walk
 * asks for the next morning, whose Places' hours depend on the day of the
 * week. A walk without it is the same at every time and is not swept.
 *
 * `scheme` is the colour scheme the browser asks for, light unless it says
 * `dark`.
 *
 * And `walk` says what follows:
 *
 * - `picked` — the browser gives no position: "near me" asks for a point, and
 *   the start is a point tapped on the map. To the options, another option,
 *   and one of them opened.
 * - `position` — the browser says where it is, in the middle of the published
 *   city: the start is taken from it, and leaves the browser as a cell.
 * - `infeasible` — a quarter of an hour from one corner of the city to the
 *   opposite one: nothing fits, the planner says how much time to add, and
 *   one tap adds it and asks again.
 * - `sections` — the sections opened by their addresses, as the server
 *   rendered them: what the browser takes over is what the server drew, the
 *   bar of the sections included. It asks for no Route.
 * - `saved` — a point picked on the map, the first option opened and saved:
 *   the browser had no Guest before the save, the save makes it in the
 *   Authentication emulator and exactly one person record on the server,
 *   which holds the Route once; then, with the network off, the browser holds
 *   the saved Route whole and asks the network for nothing.
 * - `shared` — the start taken from the position, the first option saved and
 *   handed over from the Route screen: its link once the server holds it,
 *   the links of the map applications and the files; then the link opened in
 *   a browser with no cookie and nothing kept, whose Route Page shows the
 *   stops in order and hands over the same, none of it with a point the
 *   position gave; a copy taken there lands in the visitor's collection; and
 *   the page as the API's own server writes it holds the stops and its
 *   preview picture (S1.2-04).
 */
const RUNS = [
  { name: 'sections-phone', language: 'ru', viewport: PHONE, walk: 'sections', setUp: 'skipped' },
  { name: 'sections-wide', language: 'en', viewport: WIDE, walk: 'sections', setUp: 'skipped' },
  {
    name: 'phone-ru',
    language: 'ru',
    viewport: PHONE,
    walk: 'picked',
    setUp: 'skipped',
    when: 'morning',
    sweeps: 'days',
  },
  {
    name: 'wide-ru',
    language: 'ru',
    viewport: WIDE,
    walk: 'picked',
    setUp: 'done',
    when: 'morning',
  },
  {
    name: 'phone-en',
    language: 'en',
    viewport: PHONE,
    walk: 'position',
    setUp: 'skipped-later',
    when: 'morning',
    sweeps: 'days',
  },
  {
    name: 'wide-dark',
    language: 'ru',
    viewport: WIDE,
    walk: 'picked',
    setUp: 'skipped',
    when: 'morning',
    scheme: 'dark',
  },
  {
    name: 'wide-en',
    language: 'en',
    viewport: WIDE,
    walk: 'infeasible',
    setUp: 'skipped',
    when: 'morning',
  },
  {
    name: 'save-phone',
    language: 'en',
    viewport: PHONE,
    walk: 'saved',
    setUp: 'skipped',
    when: 'morning',
  },
  {
    name: 'share-phone',
    language: 'ru',
    viewport: PHONE,
    walk: 'shared',
    setUp: 'skipped',
    when: 'morning',
  },
  {
    name: 'now-phone',
    language: 'ru',
    viewport: PHONE,
    walk: 'picked',
    setUp: 'skipped',
    when: 'now',
    sweeps: 'hours',
  },
].filter((run) => options.only === undefined || run.name === options.only);

/** What the set-up of the walk `done` marks: a theme of `contracts` and a Dealbreaker. */
const LIKED_THEME = 'history';
const DEALBREAKER = 'no-alcohol';

/** The member of the Party a set-up left as it is: the neutral Profile. */
const NEUTRAL_MEMBER = { memberId: 'me', interests: [], dealbreakers: [], pace: 'normal' };
/** The member of the Party after the set-up of the walk `done`. */
const SET_UP_MEMBER = {
  memberId: 'me',
  interests: [{ themeId: LIKED_THEME, attitude: 'like' }],
  dealbreakers: [DEALBREAKER],
  pace: 'normal',
};

/** Where a browser keeps the Profile (`apps/mobile/src/profile/browser-profile-keeping.ts`). */
const PROFILE_STORAGE_KEY = 'promenade.profile';

/**
 * What React and its router say when the page the server rendered and the
 * page the browser draws disagree: in words on a development build, by the
 * number of the error on an export.
 */
const HYDRATION =
  /hydrat|did not match|didn't match|Minified React error #(418|419|421|422|423|425)\b/i;

/** A value with the keys of every object in order, so that two can be compared as text. */
function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, ordered(value[key])]),
  );
}
const same = (a, b) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));

/** @typedef {{ cityId: string, names?: { locale: string, name: string }[], timeZone: string, boundary: any, attribution: string }} Town */

/**
 * The name "Where" shows a city by, as the screen chooses it
 * (`routes/request/Choices.tsx`, `nameIn`): in the language of the walk,
 * then in another variant of it, then its first name; its identifier only
 * when the data names it in no language.
 * @param {Town} town @param {string} language
 */
function cityNameIn(town, language) {
  const names = town.names ?? [];
  const wanted = language.toLowerCase();
  const found =
    names.find((one) => one.locale.toLowerCase() === wanted) ??
    names.find((one) => one.locale.toLowerCase().split('-')[0] === wanted.split('-')[0]) ??
    names[0];
  return found?.name ?? town.cityId;
}

/** The middle of the boundary of a city. @param {Town} town @param {0 | 1} axis */
function middleOf(town, axis) {
  const ring = town.boundary.coordinates[0][0];
  return (
    ring.reduce((/** @type {number} */ sum, /** @type {number[]} */ at) => sum + at[axis], 0) /
    ring.length
  );
}

/**
 * The tabs of the bar of the sections in a page as the server wrote it: for
 * each, whether it is the chosen one. `null` when the page holds no bar under
 * the name the designed one has. @param {string} html @param {string} name
 */
function tabsOfServer(html, name) {
  if (!html.includes(`aria-label="${name}"`) || !html.includes('role="tablist"')) return null;
  return [...html.matchAll(/<[a-z]+\b[^>]*\brole="tab"[^>]*>/g)].map(([tag]) =>
    /aria-selected="true"/.test(tag),
  );
}

/**
 * Holds a page as it stands to WCAG 2.2 level AA, by axe-core (`NFR-27`;
 * ADR-0007, point 6): the rules the components page is held to, over the
 * whole page — the map and what stands on it included.
 * @param {import('playwright').Page} page @param {string} name what the page shows now
 */
async function accessibleOn(page, name) {
  await page.addScriptTag({ path: require.resolve('axe-core') });
  const violations = await page.evaluate(
    async (tags) =>
      (
        await globalThis.axe.run(globalThis.document, {
          runOnly: { type: 'tag', values: tags },
          resultTypes: ['violations'],
        })
      ).violations.map(
        (/** @type {any} */ violation) =>
          `${violation.id} (${violation.help}): ${violation.nodes
            .slice(0, 4)
            .map(
              (/** @type {any} */ node) =>
                `${node.target.join(' ')} [${String(node.failureSummary).replace(/\s+/g, ' ')}]`,
            )
            .join(', ')}`,
      ),
    WCAG_22_AA,
  );
  expect(violations.length === 0, `${name} is not accessible: ${violations.join('; ')}`);
}

/**
 * A page of the web build in a browser that has never been here, with
 * everything a walk needs: its words, what it sent and was answered, what the
 * page said and what went wrong on it, and a picture of every step.
 * @param {import('playwright').Browser} browser @param {string} origin
 * @param {(typeof RUNS)[number]} run @param {Town} town
 */
async function openPage(browser, origin, run, town) {
  const say = (/** @type {string} */ key, /** @type {object} */ values) =>
    translate(run.language, key, values);
  // Where the device says it is, in the walk that starts from the position:
  // off the middle by an amount no cell centre is likely to share.
  const here = {
    longitude: middleOf(town, 0) + 0.000_123_4,
    latitude: middleOf(town, 1) + 0.000_234_5,
  };
  // A new context has no storage and no cookie but the language: a first launch.
  const context = await browser.newContext({
    viewport: run.viewport,
    locale: run.language,
    colorScheme: run.scheme ?? 'light',
    ...(run.walk === 'position' ? { geolocation: here, permissions: ['geolocation'] } : {}),
    // The walk that shares a Route reads back the link it copied.
    ...(run.walk === 'shared'
      ? { geolocation: here, permissions: ['geolocation', 'clipboard-read', 'clipboard-write'] }
      : {}),
  });
  await context.addCookies([{ name: 'promenade_language', value: run.language, url: origin }]);
  // Under `--clock` the browser believes it is the told hour, and its time goes on from there.
  if (toldNow !== null) await context.clock.install({ time: new Date(toldNow * 1000) });
  const page = await context.newPage();
  page.setDefaultTimeout(STEP_MS);

  /** Every Route request the page sent, and every answer it got. */
  const sent = [];
  const answers = [];
  /** The errors of the page: each fails the walk. */
  const problems = [];
  /** The warnings of the page: reported with the walk; one about hydration fails it. */
  const warnings = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/routes/requests') {
      sent.push({ url: request.url(), body: request.postDataJSON() });
    }
  });
  page.on('response', async (response) => {
    if (new URL(response.url()).pathname === '/api/routes/requests') {
      answers.push({ status: response.status(), body: await response.json().catch(() => null) });
    }
  });
  page.on('pageerror', (error) => problems.push(String(error.stack ?? error)));
  page.on('console', (message) => {
    const text = `${message.text()} ${message.location().url}`.trim();
    // The software renderer of a machine without a graphics card talks of its own speed.
    if (message.type() === 'warning' && !/^\[\.WebGL-/.test(text)) warnings.push(text);
    // A browser asks every site for an icon of its own accord; the build has none yet.
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) {
      problems.push(text);
    }
  });
  page.on('requestfailed', (request) => {
    // A page that is left drops what it was still asking for: that is no failure.
    if (request.failure()?.errorText === 'net::ERR_ABORTED') return;
    problems.push(`not loaded: ${request.url()} (${request.failure()?.errorText})`);
  });

  let step = 0;
  /** The drawn map a person sees; a screen of another tab may keep its own, hidden. */
  const mapInSight = () => page.locator(MAP_DRAWN).filter({ visible: true }).first();
  const shot = async (/** @type {string} */ name) => {
    // A step with a map is looked at once its streets are on the screen, as a
    // person looks at it — and a map that never draws them fails the walk here.
    // Only the map in sight: a screen of another tab keeps its own, hidden.
    if ((await page.locator('[data-map-base]').filter({ visible: true }).count()) > 0) {
      await mapInSight().waitFor({ timeout: STEP_MS });
    }
    if (options.shots === undefined) return;
    mkdirSync(options.shots, { recursive: true });
    step += 1;
    await page.screenshot({ path: join(options.shots, `${run.name}-${step}-${name}.png`) });
  };
  const button = (/** @type {string | RegExp} */ name, exact = false) =>
    page.getByRole('button', { name, exact });
  const heading = (/** @type {string} */ name) => page.getByRole('heading', { name });
  /**
   * Holds the page as it stands to WCAG 2.2 level AA, by axe-core (`NFR-27`;
   * ADR-0007, point 6): the rules the components page is held to, over the
   * whole page — the map and what stands on it included.
   * @param {string} name what the page shows now
   */
  const accessible = (/** @type {string} */ name) => accessibleOn(page, name);
  /**
   * What shows a focus now: the rings the controls draw (`ui/base/Touch`) —
   * for each, whether it lies on what has the focus and how far outside that
   * box it reaches — and how many outlines of the browser's own there are.
   */
  const rings = () =>
    page.evaluate(() => {
      const focused = globalThis.document.activeElement;
      const box = focused?.getBoundingClientRect();
      return {
        drawn: [...globalThis.document.querySelectorAll('[data-testid="focus-ring"]')].map(
          (ring) => {
            const line = ring.getBoundingClientRect();
            return {
              onFocused: ring.parentElement?.contains(focused) === true,
              beyond:
                box === undefined
                  ? Infinity
                  : Math.max(
                      box.left - line.left,
                      box.top - line.top,
                      line.right - box.right,
                      line.bottom - box.bottom,
                    ),
              inWindow:
                line.left >= 0 &&
                line.top >= 0 &&
                line.right <= globalThis.innerWidth &&
                line.bottom <= globalThis.innerHeight,
            };
          },
        ),
        outlines: [...globalThis.document.querySelectorAll('*')].filter((element) => {
          const style = globalThis.getComputedStyle(element);
          // Chrome draws an outline of style `auto` — its own ring — whatever its width says.
          return (
            style.outlineStyle === 'auto' ||
            (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0)
          );
        }).length,
      };
    });
  /** Waits until the page has been answered `count` times. @param {number} count */
  const answered = async (count) => {
    const deadline = Date.now() + STEP_MS;
    while (answers.length < count && Date.now() < deadline) await page.waitForTimeout(100);
    expect(answers.length >= count, `the API answered ${answers.length} of ${count} requests`);
  };
  /** Taps the map at a share of its width and of its height. @param {number} across @param {number} down */
  const tapMap = async (across, down) => {
    await mapInSight().waitFor();
    const box = await page.getByTestId('map').filter({ visible: true }).first().boundingBox();
    expect(box !== null, 'the map has no place on the page');
    await page.mouse.click(box.x + box.width * across, box.y + box.height * down);
  };
  /** The clock of the browser, in seconds since the epoch: the told hour under `--clock`. */
  const browserNow = async () => (await page.evaluate(() => Date.now())) / 1000;
  /** A time of day as the form writes it, by the clock of the city. @param {number} epochSeconds */
  const clockText = (epochSeconds) => formatTime(run.language, epochSeconds * 1000, town.timeZone);

  /**
   * States when through the form (`RTE-1`; ADR-0029, point 5): «Date and
   * time», a day later, and the time stepped — a quarter of an hour at a
   * press, as a person does it — until the clock of the city shows ten in the
   * morning. Gives the day the form then shows.
   */
  const startInTheMorning = async () => {
    await page.getByRole('radio', { name: say('request.when.later') }).click();
    const time = page.getByRole('group', { name: say('request.when.time'), exact: true });
    await time.waitFor();
    await button(say('request.when.dayAfter'), true).click();
    // Ten in the morning is written the same on every day.
    const ten = clockText(instantOf({ year: 2026, month: 1, day: 15, ...MORNING }, town.timeZone));
    let presses = 0;
    while ((await time.getByText(ten, { exact: true }).count()) === 0) {
      expect(presses < 96, `a day of presses did not bring the start to ${ten}`);
      await button(say('request.when.later15'), true).click();
      presses += 1;
    }
    await shot('when');
    const day = page.getByRole('group', { name: say('request.when.day'), exact: true });
    return (await day.textContent()) ?? '';
  };

  /**
   * The request carries the instant the form showed: ten in the morning of
   * the next day — or of the day after it, when the stepping passed a
   * midnight — by the clock of the city, in whole seconds.
   * @param {any} when what the request says of when @param {string} shownDay the day the form showed
   */
  const expectMorning = async (when, shownDay) => {
    expect(
      when?.kind === 'at' && Number.isInteger(when.startAt),
      `the request says when as ${JSON.stringify(when)}, where an instant in whole seconds is expected`,
    );
    const today = wallClockAt(await browserNow(), town.timeZone);
    const mornings = [1, 2].map((days) =>
      instantOf({ ...daysLater(today, days), ...MORNING }, town.timeZone),
    );
    expect(
      mornings.includes(when.startAt),
      `the request starts at ${when.startAt} — ${JSON.stringify(wallClockAt(when.startAt, town.timeZone))} by the clock of the city —, where ten in the morning of the next day is ${mornings[0]}`,
    );
    const said = formatDate(run.language, when.startAt * 1000, town.timeZone);
    expect(
      shownDay.includes(said),
      `the form showed the day as "${shownDay}", and the request starts on ${said}`,
    );
  };

  /** Waits until the form stands and a Route can be asked for; gives its main action. */
  const formReady = async () => {
    const build = button(say('request.build'));
    await build.waitFor();
    await page.waitForFunction(
      (name) =>
        [...globalThis.document.querySelectorAll('[role="button"]')].some(
          (item) => item.textContent === name && item.getAttribute('aria-disabled') !== 'true',
        ),
      say('request.build'),
    );
    return build;
  };
  /** The tabs of the bar of the sections as the page stands: for each, its words and whether it is chosen. */
  const tabsOfPage = () =>
    page
      .getByRole('tablist', { name: say('shell.navigation') })
      .getByRole('tab')
      .evaluateAll((tabs) =>
        tabs.map((tab) => [tab.textContent, tab.getAttribute('aria-selected') === 'true']),
      );

  /**
   * The first launch (`PRF-1`): the application is opened at its first
   * address by a browser that keeps nothing, is led to the set-up, and leaves
   * it as the walk says. Gives the main action of the form it then stands at,
   * and the member of the Party the Route request must carry.
   */
  const firstLaunch = async () => {
    await page.goto(`${origin}/`);
    await page.waitForURL(`${origin}/setup`);
    await heading(say('setup.welcome.title')).waitFor();
    expect(
      (await page.evaluate((key) => globalThis.localStorage.getItem(key), PROFILE_STORAGE_KEY)) ===
        null,
      'a browser that has never been here already keeps a Profile',
    );
    await shot('welcome');
    await accessible('the welcome of the first launch');

    if (run.setUp === 'skipped') {
      await button(say('setup.skip'), true).click();
    } else {
      await button(say('setup.welcome.start')).click();
      await heading(say('setup.interests.title')).waitFor();
      const theme = say(`theme.${LIKED_THEME}`);
      await button(`${theme}: ${say('setup.taste.neutral')}`, true).click();
      await button(`${theme}: ${say('setup.taste.like')}`, true).waitFor();
      await shot('interests');
      await accessible('the Interests of the set-up');

      if (run.setUp === 'skipped-later') {
        await button(say('setup.skip'), true).click();
      } else {
        await button(say('setup.next'), true).click();
        await heading(say('setup.limits.title')).waitFor();
        const limit = say(`dealbreaker.${DEALBREAKER}`);
        await page.getByRole('switch', { name: limit, exact: true }).click();
        await page.getByRole('switch', { name: limit, exact: true, checked: true }).waitFor();
        await shot('limits');
        await accessible('the Dealbreakers of the set-up');
        await button(say('setup.done'), true).click();
      }
    }

    // The set-up is over: the person stands at the first destination, and the browser keeps
    // how they left it.
    await page.waitForURL(`${origin}/`);
    const build = await formReady();
    const kept = JSON.parse(
      (await page.evaluate((key) => globalThis.localStorage.getItem(key), PROFILE_STORAGE_KEY)) ??
        'null',
    );
    const wanted = run.setUp === 'done' ? 'done' : 'skipped';
    expect(kept?.setUp === wanted, `the browser keeps the set-up as "${kept?.setUp}"`);
    return { build, member: run.setUp === 'done' ? SET_UP_MEMBER : NEUTRAL_MEMBER };
  };

  return {
    say,
    language: run.language,
    accessible,
    here,
    context,
    page,
    sent,
    answers,
    problems,
    warnings,
    shot,
    button,
    heading,
    rings,
    answered,
    tapMap,
    formReady,
    tabsOfPage,
    firstLaunch,
    browserNow,
    clockText,
    startInTheMorning,
    expectMorning,
  };
}

/** @typedef {Awaited<ReturnType<typeof openPage>>} On */

/**
 * The first Route request of a walk carries the member the set-up made — the
 * Interests and the Dealbreakers of the Profile, or the neutral member — and
 * nobody else. @param {On} on @param {object} member
 */
function expectMember(on, member) {
  const { members } = on.sent[0].body;
  expect(
    same(members, [member]),
    `the request carries ${JSON.stringify(members)}, where the set-up made ${JSON.stringify(member)}`,
  );
}

/**
 * From the first launch to the options on the map, another option, and one opened.
 * @param {On} on @param {(typeof RUNS)[number]} run @param {Town} town @param {string} origin
 */
/**
 * The stops of a list whose Place has a photograph show it, read from the public bucket, and
 * whom the photographs are to be credited to is one tap away behind the camera, under the list
 * (S1.11-01; `KNW-17`, `NFR-19`). The fixed town's job reads the photographs of its town hall,
 * its history museum and its old bridge from the answers recorded for its Sources.
 * @param {import('playwright').Page} page
 * @param {(key: string, values?: Record<string, unknown>) => string} say
 * @param {readonly { url: string, sourcePage: string }[]} photos what the list's stops show
 * @param {(name: string) => Promise<void>} picture
 */
async function photographsShown(page, say, photos, picture) {
  expect(
    photos.length > 0,
    'no stop of the list has a photograph: the town was published without its photographs (job fixed-city)',
  );
  const list = page.getByRole('list', { name: say('options.stops') });
  for (const photo of photos) {
    await list.locator(`img[src="${photo.url}"]`).first().waitFor({ state: 'attached' });
    const served = await fetch(photo.url);
    expect(
      served.ok && (served.headers.get('content-type') ?? '').startsWith('image/'),
      `the photograph ${photo.url} is not served by the public bucket: ${served.status}`,
    );
  }
  const credits = page.getByRole('button', { name: say('routes.photos.credits') });
  await credits.scrollIntoViewIfNeeded();
  expect(
    (await credits.getAttribute('aria-expanded')) === 'false',
    'the credits of the photographs are open before they are asked for',
  );
  await credits.click();
  const listed = page.getByRole('list', { name: say('routes.photos.credits') }).getByRole('link');
  await listed.first().waitFor();
  await listed.last().scrollIntoViewIfNeeded();
  const pages = new Set(photos.map((photo) => photo.sourcePage));
  expect(
    (await listed.count()) === pages.size,
    `${await listed.count()} photographs are credited, the stops show ${pages.size}`,
  );
  await picture('photo-credits');
  await credits.click();
}

async function toOptions(on, run, town, origin) {
  const { say, accessible, here, page, sent, answers, shot, button, answered, tapMap } = on;

  // 1. The first launch, and the form it leads to, with the bar of the sections.
  const { build, member } = await on.firstLaunch();
  expect(
    same(await on.tabsOfPage(), [
      [say('shell.tab.plan'), true],
      [say('shell.tab.routes'), false],
      [say('shell.tab.profile'), false],
    ]),
    'the bar of the sections does not hold the three sections, the first of them chosen',
  );
  await shot('form');
  await accessible('the form of the request');
  // The foot of the form, which a phone shows only when the form is scrolled.
  await page.getByRole('radio', { name: say('request.unusual.unusual') }).scrollIntoViewIfNeeded();
  await shot('form-end');
  await page
    .getByRole('button', { name: new RegExp(`^${say('request.where')}`) })
    .scrollIntoViewIfNeeded();

  if (run.walk === 'picked') {
    // A person who comes back is not led to the set-up again: the form is the page of the
    // server, taken over as it is.
    await page.reload();
    await on.formReady();
    expect(page.url() === `${origin}/`, `after the set-up, "/" led to ${page.url()}`);
  }

  // 2. When: the next morning, stated through the form — or "now", as the form stands.
  const shownDay = run.when === 'morning' ? await on.startInTheMorning() : null;

  // 3. The request goes off and is answered.
  await build.click();
  if (run.walk === 'picked') {
    // "Near me" with no permission in this browser: the person is asked to pick a point.
    await on.heading(say('request.pick.start')).waitFor();
    await page.getByText(say('request.noPermission')).waitFor();
    await shot('pick');
    // A point picked on the map — a tap in the middle of what the map shows, the city —
    // is what the request waited for: it goes off with it, with no second press of Build.
    await tapMap(0.5, 0.5);
  }
  await answered(1);
  expect(sent.length === 1, `${sent.length} requests were sent for the first options`);
  const request = sent[0].body;
  expect(request.cityId === town.cityId, `the request is for "${request.cityId}"`);
  expect(request.optionNumber === 0, 'the first request does not ask for option number 0');
  expect(new URL(sent[0].url).search === '', 'something stands in the address of the request');
  expectMember(on, member);
  if (shownDay === null) {
    expect(request.when.kind === 'now', `the request says when as ${JSON.stringify(request.when)}`);
  } else {
    await on.expectMorning(request.when, shownDay);
  }
  if (run.walk === 'picked') {
    // The point is the one tapped: inside the city.
    expect(request.start.kind === 'point', `the start was sent as "${request.start.kind}"`);
    const ring = town.boundary.coordinates[0][0];
    const { latitude, longitude } = request.start;
    const longitudes = ring.map((/** @type {number[]} */ at) => at[0]);
    const latitudes = ring.map((/** @type {number[]} */ at) => at[1]);
    expect(
      longitude > Math.min(...longitudes) &&
        longitude < Math.max(...longitudes) &&
        latitude > Math.min(...latitudes) &&
        latitude < Math.max(...latitudes),
      `the picked point ${longitude}, ${latitude} is outside the city`,
    );
  } else {
    // The position left the browser only as the centre of its cell (invariant 8 of §3.6).
    expect(request.start.kind === 'cell', `the start was sent as "${request.start.kind}"`);
    const { centerLatitude, centerLongitude, sizeMeters } = request.start;
    expect(sizeMeters >= 100 && sizeMeters <= 150, `a cell of ${sizeMeters} m`);
    const text = JSON.stringify(sent.map((item) => item.body));
    expect(
      !text.includes(String(here.longitude)) && !text.includes(String(here.latitude)),
      'the position of the browser stands in a request',
    );
    const metres = Math.hypot(
      (centerLatitude - here.latitude) * 111_195,
      (centerLongitude - here.longitude) * 111_195 * Math.cos((here.latitude * Math.PI) / 180),
    );
    expect(metres > 0 && metres < 110, `the centre of the cell is ${metres} m from the position`);
  }
  expect(answers[0].status === 201, `the API answered ${answers[0].status}`);
  const answer = answers[0].body.answer;
  // The hour the planner answered for: the instant the request names, or its own "now".
  const hour = on.clockText(answers[0].body.startAt);
  const asked = `${run.when === 'now' ? 'asked for "now"' : 'asked for the next morning'}, planned for ${hour} by the clock of the city`;

  if (answer.outcome === 'infeasible') {
    // Nothing fits at this hour: right for a request for "now" late at night, and never for
    // the morning. The message of the reason, every way out the planner named, and the way back.
    expect(
      run.when === 'now',
      `nothing fits a request for ten in the morning: ${JSON.stringify(answer)}`,
    );
    await on.heading(say(`options.infeasible.${answer.reason}`)).waitFor();
    await page.getByText(say(`planning.infeasible.${answer.reason}`)).waitFor();
    await shot('nothing-fits');
    await accessible('the state in which nothing fits');
    await button(say('options.changeRequest')).click();
    await build.waitFor();
    return `set-up ${run.setUp}; ${asked}: nothing fits (${answer.reason}), with ${answer.relaxations.length} ways out`;
  }

  const choice = page.getByRole('radiogroup', { name: say('options.name') });
  await choice.waitFor();
  const variants = await choice.getByRole('radio').count();
  const offered = answer.routes;
  expect(offered.length === variants, 'the options shown are not the options answered');
  expect(
    run.when === 'now' ? variants >= 1 : variants >= 2,
    `${variants} option at ${hour}, where two or three are expected in the morning`,
  );

  // 5. On the map: the stops of the chosen option in order — one mark for each, the others'
  //    faint and out of reach —, the walking line of every leg, the start and the finish, and
  //    the attribution the map of the city states.
  await page.waitForSelector(MAP_DRAWN);
  const attribution = await page.getByTestId('map-attribution').textContent();
  expect(
    attribution === town.attribution,
    `the attribution reads "${attribution}", the map of the city states "${town.attribution}"`,
  );
  const chosen = offered[0];
  expect(
    chosen.legLines.length === chosen.route.stops.length + 1,
    'the chosen option has no walking line for every leg',
  );
  const marks = await page.getByTestId('map-stop').count();
  const faint = await page.getByTestId('map-stop-faint').count();
  const stopsOffered = offered.reduce((sum, option) => sum + option.route.stops.length, 0);
  expect(
    marks === chosen.route.stops.length,
    `${marks} stops of the chosen option stand on the map, it has ${chosen.route.stops.length}`,
  );
  expect(
    marks + faint === stopsOffered,
    `${marks + faint} stops stand on the map, the options offered have ${stopsOffered}`,
  );
  expect(
    (await page.getByTestId('map-terminus').count()) >= 1,
    'neither the start nor the finish is marked on the map',
  );
  await shot('options');
  await accessible('the Routes offered');

  // 6. "Another option" asks for the next number, of the same request.
  await button(new RegExp(say('options.another'))).click();
  await answered(2);
  expect(
    same(sent[1].body, { ...sent[0].body, optionNumber: offered.length }),
    `"another option" is not the first request with the number ${offered.length}`,
  );
  const more = answers[1].body?.answer?.outcome;
  if (more === 'options') {
    await page.waitForFunction(
      (count) =>
        globalThis.document.querySelectorAll('[role="radiogroup"] [role="radio"]').length === count,
      variants + 1,
    );
  } else {
    await page.getByText(say('planning.no-further-option')).waitFor();
  }
  await shot('another');

  // A press on an option leaves no ring of focus on anything; the Tab key puts one on what it
  // reaches, inside that control (the owner's decision of 2 December 2026).
  await choice
    .getByRole('radio')
    .nth(variants > 1 ? 1 : 0)
    .click();
  await choice.getByRole('radio', { checked: true }).nth(0).waitFor();
  const afterPress = await on.rings();
  expect(
    afterPress.drawn.length === 0 && afterPress.outlines === 0,
    'a press on an option left a ring of focus',
  );
  await page.keyboard.press('Tab');
  const afterKey = await on.rings();
  expect(
    afterKey.drawn.length === 1 && afterKey.drawn[0].onFocused && afterKey.outlines === 0,
    `after Tab, ${afterKey.drawn.length} rings and ${afterKey.outlines} outlines are drawn, where what has the focus draws one ring`,
  );
  expect(
    afterKey.drawn[0].beyond <= 0.5 && afterKey.drawn[0].inWindow,
    'the ring of focus reaches outside the control that has the focus',
  );
  await shot('focus-by-keyboard');

  // 7. An option opened: the start, every stop with its name, its time and why it is here, and
  //    the finish; the map shows that option alone.
  await choice.getByRole('radio').first().click();
  await button(say('options.open')).click();
  const rows = page.getByRole('list', { name: say('options.stops') }).getByRole('listitem');
  await rows.first().waitFor();
  // The start, each stop, the finish, and between them the walk of each leg — but a leg of no
  // time and no length, which goes nowhere: a start in the cell of a stop's own node (S1.2-07).
  const walked = chosen.route.legs.filter(
    (/** @type {any} */ leg, /** @type {number} */ index) =>
      leg.travelSeconds > 0 || lineMetres(chosen.legLines[index] ?? []) > 0,
  ).length;
  const listed = chosen.route.stops.length + 2 + walked;
  expect(
    (await rows.count()) === listed,
    `${await rows.count()} rows are listed, the option has ${chosen.route.stops.length} stops and ${walked} legs that walk between its start and its finish`,
  );
  const shownAlone = {
    stops: await page.getByTestId('map-stop').count(),
    faint: await page.getByTestId('map-stop-faint').count(),
  };
  expect(
    shownAlone.stops === chosen.route.stops.length && shownAlone.faint === 0,
    `the opened option has ${chosen.route.stops.length} stops; the map shows ${shownAlone.stops}, and ${shownAlone.faint} of other options`,
  );
  await shot('opened');
  await rows.last().scrollIntoViewIfNeeded();
  await shot('opened-end');
  await accessible('an option opened');
  const placesOffered = new Map(
    (answers[0].body?.places ?? []).map((/** @type {any} */ place) => [place.placeId, place]),
  );
  await photographsShown(
    page,
    say,
    chosen.route.stops.flatMap((/** @type {any} */ stop) => {
      const photo = stop.type === 'place' ? placesOffered.get(stop.placeId)?.photo : undefined;
      return photo === undefined ? [] : [photo];
    }),
    shot,
  );
  await accessible('an option opened, with the credits of its photographs');

  // 8. Back to the options, and back to the form.
  await button(say('options.back')).click();
  await choice.waitFor();
  await button(say('options.back')).click();
  await build.waitFor();

  const from = run.walk === 'picked' ? 'a point picked on the map' : 'a position sent as its cell';
  return `set-up ${run.setUp}, member ${JSON.stringify(sent[0].body.members[0])}; ${asked}: ${variants} ${variants === 1 ? 'option' : 'options'} from ${from}; another option: ${more}; ${chosen.route.stops.length} stops opened`;
}

// ── The saved Route: the Guest, the person record, the network off ──────────

/** Where the browser keeps its saved Routes, and the mark that it holds a Guest (`apps/mobile/src/routes/collection`, `src/identity`). */
const ROUTES_STORAGE_KEY = 'promenade.routes';
const ROUTES_PENDING_STORAGE_KEY = 'promenade.routes.pending';
const GUEST_MARK = 'promenade.guest';

/** The Postgres and the Authentication emulator of the environment, as the integration tests reach them. */
const DATABASE_URL =
  process.env['PROMENADE_TEST_DATABASE_URL'] ??
  `postgres://promenade:promenade@127.0.0.1:${process.env['PROMENADE_POSTGRES_PORT'] ?? '5433'}/promenade`;
const AUTH_EMULATOR = `http://127.0.0.1:${process.env['PROMENADE_FIREBASE_AUTH_PORT'] ?? '9099'}`;
/** The API's package, whose Postgres driver the walk borrows to read the person records. */
const API_PACKAGE = fileURLToPath(new URL('../../../../../api/package.json', import.meta.url));

/** How many person records the server keeps. @returns {Promise<number>} */
async function personCount() {
  return (await onDatabase('select count(*)::int as count from identity.person', [])).rows[0].count;
}

/** One question to the environment's Postgres, with the driver of the API. @param {string} text @param {unknown[]} values */
async function onDatabase(text, values) {
  const { Client } = createRequire(API_PACKAGE)('pg');
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    return await client.query(text, values);
  } finally {
    await client.end();
  }
}

/** The claims of a token of the emulator, read without verifying it: it came from the emulator. @param {string} token */
function claimsOf(token) {
  return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
}

/** The length of a walking line in metres, as the application measures it (haversine). @param {readonly (readonly [number, number])[]} line */
function lineMetres(line) {
  const radians = Math.PI / 180;
  let length = 0;
  for (let index = 1; index < line.length; index += 1) {
    const [a, b] = [line[index - 1], line[index]];
    const halfLatitude = ((b[1] - a[1]) * radians) / 2;
    const halfLongitude = ((b[0] - a[0]) * radians) / 2;
    const h =
      Math.sin(halfLatitude) ** 2 +
      Math.cos(a[1] * radians) * Math.cos(b[1] * radians) * Math.sin(halfLongitude) ** 2;
    length += 2 * 6_371_008.8 * Math.asin(Math.sqrt(Math.min(1, h)));
  }
  return length;
}

/** A distance as the application says it. @param {(key: string, values?: object) => string} say @param {string} language @param {number} metres */
function distanceSaid(say, language, metres) {
  if (metres < 1000) return say('options.distance.m', { m: Math.round(metres / 10) * 10 });
  const km = new Intl.NumberFormat(Intl.getCanonicalLocales(language)[0], {
    maximumFractionDigits: 1,
  }).format(metres / 1000);
  return say('options.distance.km', { km });
}

/** A length of time as the application says it, to the minute. @param {(key: string, values?: object) => string} say @param {number} seconds */
function durationSaid(say, seconds) {
  const whole = Math.max(0, Math.round(seconds / 60));
  const [hours, minutes] = [Math.floor(whole / 60), whole % 60];
  if (hours === 0) return say('request.duration.minutes', { minutes });
  if (minutes === 0) return say('request.duration.hours', { hours });
  return say('request.duration.hoursMinutes', { hours, minutes });
}

/**
 * What the rows of the legs of the Route on the screen say, in order: the walk
 * of each, as a screen reader reads it. @param {import('playwright').Page} page
 * @param {(key: string, values?: object) => string} say
 */
async function legsSaid(page, say) {
  const prefix = say('options.leg', { leg: '' });
  return page.evaluate(
    ([name, start]) =>
      [...globalThis.document.querySelectorAll(`[aria-label="${name}"] [role=listitem]`)]
        .map((row) => row.getAttribute('aria-label') ?? '')
        .filter((label) => label.startsWith(start))
        .map((label) => label.slice(start.length)),
    [say('options.stops'), prefix],
  );
}

/** The value a measure of the Route's figures shows under its name. @param {import('playwright').Page} page @param {string} name */
async function figureSaid(page, name) {
  return page.evaluate((label) => {
    const item = [...globalThis.document.querySelectorAll('div')].find(
      (one) => one.childElementCount === 2 && one.firstElementChild?.textContent === label,
    );
    return item?.lastElementChild?.textContent ?? null;
  }, name);
}

/**
 * What the rows of the legs say of a version with every line, as the screen
 * says it: a leg of no time and no length has no row (S1.2-07).
 * @param {(key: string, values?: object) => string} say @param {string} language @param {any} version
 */
function legsOf(say, language, version) {
  return version.route.legs.flatMap((/** @type {any} */ leg, /** @type {number} */ index) => {
    const metres = lineMetres(version.legLines[index]);
    if (leg.travelSeconds === 0 && metres === 0) return [];
    const walk = leg.travelSeconds > 0 ? Math.max(leg.travelSeconds, 60) : 0;
    return [`${durationSaid(say, walk)} · ${distanceSaid(say, language, metres)}`];
  });
}

/** Whether `line` runs, point after point, inside a track read back from a file. @param {readonly (readonly [number, number])[]} track @param {readonly (readonly [number, number])[]} line */
function runsAlong(track, line) {
  const written = (/** @type {readonly [number, number]} */ [longitude, latitude]) =>
    `${Number(longitude.toFixed(7))},${Number(latitude.toFixed(7))}`;
  const own = line
    .map(written)
    .filter((point, index, points) => point !== points[index - 1])
    .join(' ');
  return track.map(written).join(' ').includes(own);
}

/**
 * From the first launch to an option opened and saved (`EDT-6`, `ACC-2`;
 * ADR-0019, point 1; the owner's decision of 4 December 2026), and the saved
 * Route with the network off.
 * @param {On} on
 */
async function toSaved(on) {
  const { say, accessible, context, page, sent, answers, shot, button, answered, tapMap } = on;
  /** A picture of the step that does not wait for the base map, which is not had with no network. */
  let pictures = 0;
  const picture = async (/** @type {string} */ name) => {
    if (options.shots === undefined) return;
    mkdirSync(options.shots, { recursive: true });
    pictures += 1;
    await page.screenshot({ path: join(options.shots, `save-phone-edit-${pictures}-${name}.png`) });
  };

  /** The saves the page sent straight to the server, with their answers, and its sign-ups at the emulator. */
  const actions = [];
  const signUps = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (request.method() === 'POST' && url.pathname === '/api/routes/actions') {
      actions.push({
        body: request.postDataJSON(),
        authorization: request.headers()['authorization'] ?? null,
      });
    }
    if (request.method() === 'POST' && url.pathname.endsWith('/accounts:signUp')) {
      signUps.push(url.pathname);
    }
  });
  const actionAnswers = [];
  page.on('response', async (response) => {
    if (new URL(response.url()).pathname === '/api/routes/actions') {
      actionAnswers.push({
        status: response.status(),
        body: await response.json().catch(() => null),
      });
    }
  });

  // 1. The first launch, the next morning, a point picked: the options.
  const { build } = await on.firstLaunch();
  const shownDay = await on.startInTheMorning();
  await build.click();
  await on.heading(say('request.pick.start')).waitFor();
  await tapMap(0.5, 0.5);
  await answered(1);
  expect(answers[0].status === 201, `the API answered ${answers[0].status}`);
  await on.expectMorning(sent[0].body.when, shownDay);
  const answer = answers[0].body.answer;
  expect(
    answer.outcome === 'options',
    `nothing fits a request for ten in the morning: ${JSON.stringify(answer)}`,
  );
  const choice = page.getByRole('radiogroup', { name: say('options.name') });
  await choice.waitFor();

  // 2. The first option opened, with the key that saves it.
  const chosen = answer.routes[0];
  await choice.getByRole('radio').first().click();
  await button(say('options.open')).click();
  await page
    .getByRole('list', { name: say('options.stops') })
    .getByRole('listitem')
    .first()
    .waitFor();
  const save = button(say('options.save'));
  await save.waitFor();
  await shot('opened-to-save');
  await accessible('an option opened, with the key that saves it');

  // Opening pages and asking for Routes made nobody: the save is the first action the server
  // must remember.
  expect(
    (await page.evaluate((key) => globalThis.localStorage.getItem(key), GUEST_MARK)) === null &&
      signUps.length === 0,
    'the browser holds a Guest before anything was saved',
  );
  const personsBefore = await personCount();

  // 3. Saved: the key says so, and the save reaches the server.
  await save.click();
  await button(say('options.saved')).waitFor();
  const deadline = Date.now() + STEP_MS;
  while (actionAnswers.length < 1 && Date.now() < deadline) await page.waitForTimeout(100);
  expect(actionAnswers.length >= 1, 'the save never reached the server');
  await page.waitForFunction(
    (key) => JSON.parse(globalThis.localStorage.getItem(key) ?? '[]').length === 0,
    ROUTES_PENDING_STORAGE_KEY,
  );
  await shot('saved');
  await accessible('an option saved');

  expect(
    actions.length === 1 && actionAnswers[0].status === 200,
    `the save was sent ${actions.length} times, answered ${actionAnswers[0]?.status}`,
  );
  const [action] = actions;
  expect(
    action.body.type === 'route.version-created',
    `the save was sent as "${action.body.type}"`,
  );
  // The entry names the option by its stored request and number: the server has the rest.
  const saved = action.body.payload;
  expect(
    saved.optionNumber === chosen.route.optionNumber && saved.parentVersionId === null,
    `the save names option ${saved.optionNumber}, where option ${chosen.route.optionNumber} was opened`,
  );

  // The Guest: one anonymous sign-up at the emulator, the user the save was sent as.
  expect(signUps.length === 1, `the browser signed up ${signUps.length} times`);
  const token = /^Bearer (.+)$/.exec(action.authorization ?? '')?.[1];
  expect(token !== undefined, 'the save was sent without a token');
  const claims = claimsOf(token);
  const personId = claims.user_id ?? claims.sub;
  expect(
    claims.firebase?.sign_in_provider === 'anonymous',
    `the save was sent as a user who signed in by "${claims.firebase?.sign_in_provider}", not as a Guest`,
  );
  const lookup = await (
    await fetch(
      `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(claims.aud)}/accounts:lookup`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
        body: JSON.stringify({ localId: [personId] }),
      },
    )
  ).json();
  expect(
    lookup.users?.length === 1 && (lookup.users[0].providerUserInfo ?? []).length === 0,
    `the emulator does not hold the Guest ${personId} as an anonymous user`,
  );

  // Exactly one person record, the Guest's, and the Route on the server once.
  const personsAfter = await personCount();
  const record = await onDatabase('select registered from identity.person where person_id = $1', [
    personId,
  ]);
  expect(
    personsAfter === personsBefore + 1 &&
      record.rows.length === 1 &&
      record.rows[0].registered === false,
    `the save left ${personsAfter - personsBefore} new person records, ${record.rows.length} of the Guest`,
  );
  const collection = await (
    await fetch(`${api}/api/routes`, {
      headers: { 'x-promenade-client': 'web/0.0.0', authorization: `Bearer ${token}` },
    })
  ).json();
  expect(
    collection.routes?.length === 1 && collection.routes[0].routeId === saved.routeId,
    `the server holds ${collection.routes?.length} Routes of the Guest, where the one saved is expected`,
  );

  // 4. The network off: the browser holds the saved Route whole — the version it opens as,
  //    with every stop and the walking line of every leg — and asks the network for nothing.
  const asked = [];
  const listen = (/** @type {import('playwright').Request} */ request) => asked.push(request.url());
  page.on('request', listen);
  await context.setOffline(true);
  try {
    const kept = JSON.parse(
      (await page.evaluate((key) => globalThis.localStorage.getItem(key), ROUTES_STORAGE_KEY)) ??
        'null',
    );
    const { currentRouteVersion, routeVersionSchema } = await import('@promenade/contracts');
    const versions = (kept?.versions ?? []).filter(
      (/** @type {any} */ one) => one.routeId === saved.routeId,
    );
    const opens = currentRouteVersion(versions.map((one) => routeVersionSchema.parse(one)));
    expect(
      kept?.routes?.[saved.routeId]?.deletedAt === null && opens !== null,
      'with the network off, the browser does not hold the saved Route',
    );
    expect(
      opens.versionId === saved.versionId &&
        same(opens.route, chosen.route) &&
        same(opens.legLines, chosen.legLines) &&
        opens.legLines.length === opens.route.stops.length + 1 &&
        opens.legLines.every((/** @type {unknown} */ line) => line !== null),
      'with the network off, the saved Route the browser holds is not the option saved, whole',
    );
    await shot('offline');
    expect(asked.length === 0, `with the network off the page asked for ${asked.join(', ')}`);
  } finally {
    page.off('request', listen);
  }

  // 5. Still with no network: the collection holds the Route, it opens, and a Place is removed
  //    from it — computed in the browser, re-timed and checked (`EDT-1`, `EDT-6`; `ACC-2`).
  const offlineFrom = on.problems.length;
  let removed;
  try {
    // The opened option is a step of its own, with the bar of the sections aside:
    // back to the form, as a person goes, and from there to the Routes tab.
    const routesTab = page.getByRole('tab', { name: say('shell.tab.routes') });
    for (let step = 0; step < 3 && !(await routesTab.isVisible()); step += 1) {
      await button(say('options.back')).click();
      await page.waitForTimeout(400);
    }
    await routesTab.click();
    await page.waitForURL(/\/routes$/);
    const card = page
      .getByRole('list', { name: say('routes.segment.saved') })
      .getByRole('button')
      .first();
    await card.waitFor();
    await picture('collection-offline');
    await accessible('the collection, with the network off');
    await card.click();
    await page.waitForURL(/\/route\//);
    const stops = page.getByRole('list', { name: say('options.stops') }).getByRole('listitem');
    await stops.first().waitFor();
    await picture('route-offline');
    await accessible('a saved Route, with the network off');

    await button(say('routes.route.edit')).click();
    await on.heading(say('routes.edit.title')).waitFor();
    const before = await stops.count();
    expect(before >= 2, `the saved Route has ${before} stops, where two are needed to remove one`);
    await picture('edit-offline');
    await accessible('a saved Route being edited, with the network off');
    await button(new RegExp(`^${escaped(say('routes.edit.remove'))}: `))
      .last()
      .click();
    await page.waitForFunction(
      ([key, routeId]) =>
        JSON.parse(globalThis.localStorage.getItem(key) ?? '{"versions":[]}').versions.filter(
          (/** @type {any} */ one) => one.routeId === routeId,
        ).length === 2,
      [ROUTES_STORAGE_KEY, saved.routeId],
    );
    await page.waitForFunction(
      ([name, count]) =>
        globalThis.document.querySelectorAll(`[aria-label="${name}"] [role=listitem]`).length ===
        count,
      [say('options.stops'), before - 1],
    );
    const kept = JSON.parse(
      (await page.evaluate((key) => globalThis.localStorage.getItem(key), ROUTES_STORAGE_KEY)) ??
        'null',
    );
    removed = kept.versions.find(
      (/** @type {any} */ one) => one.parentVersionId === saved.versionId,
    );
    expect(
      removed !== undefined &&
        removed.route.origin === 'edited' &&
        removed.violations.length === 0 &&
        removed.route.finishAt <= opensFinish(chosen),
      `removing a Place with the network off made ${JSON.stringify(removed?.violations)}, finishing at ${removed?.route.finishAt}`,
    );
    expect(
      (await page.getByText(say('routes.edit.breaks.lead')).count()) === 0,
      'removing a Place made the Route break a rule',
    );
    await picture('removed-offline');
    await accessible('a Place removed with the network off');

    // The leg the removal made has no walking line yet (ADR-0009, point 5): the version the
    // browser keeps holds none for it, and the map draws it straight between its two ends. Its
    // row says its walking time alone, and the Route's walk is its time: a straight segment is
    // no measure of a walk (S1.2-07).
    const straight = removed.legLines.flatMap(
      (/** @type {unknown} */ line, /** @type {number} */ leg) =>
        line === null && removed.route.legs[leg].travelSeconds > 0 ? [leg] : [],
    );
    expect(straight.length > 0, 'removing a Place with the network off made no leg without a line');
    await button(say('routes.edit.done')).first().click();
    await page.getByRole('list', { name: say('options.stops') }).waitFor();
    const offlineLegs = await legsSaid(page, say);
    expect(
      offlineLegs.filter((leg) => !leg.includes(' · ')).length === straight.length,
      `with no line for ${straight.length} legs, the rows of the legs said ${JSON.stringify(offlineLegs)}`,
    );
    const offlineWalk = await figureSaid(page, say('options.walk'));
    const walkSeconds = removed.route.legs.reduce(
      (/** @type {number} */ sum, /** @type {any} */ leg) => sum + leg.travelSeconds,
      0,
    );
    expect(
      offlineWalk === durationSaid(say, walkSeconds),
      `with a leg drawn straight, the Route's walk was said as "${offlineWalk}"`,
    );
    await picture('straight-offline');
    await page
      .getByRole('list', { name: say('options.stops') })
      .getByRole('listitem')
      .last()
      .scrollIntoViewIfNeeded();
    await picture('straight-offline-end');
    await accessible('a leg drawn straight, with the network off');
  } finally {
    // With no network, the map of the city and the time zones of the cities were not to be had.
    const missed = on.problems.splice(offlineFrom);
    const other = missed.filter(
      (text) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(text),
    );
    on.problems.push(...other);
    await context.setOffline(false);
  }

  // 6. The network back: the edit reaches the server as its entry, and the server, replaying it
  //    with the same code, holds the same version.
  await page.waitForFunction(
    (key) => JSON.parse(globalThis.localStorage.getItem(key) ?? '[]').length === 0,
    ROUTES_PENDING_STORAGE_KEY,
    { timeout: STEP_MS },
  );
  const edited = actions.find((one) => one.body.type === 'route.version-edited');
  expect(
    edited !== undefined && edited.body.payload.edit.op === 'remove',
    'the removal was not told to the server as an edit',
  );
  const onServer = await (
    await fetch(`${api}/api/routes/${saved.routeId}/versions/${removed.versionId}`, {
      headers: { 'x-promenade-client': 'web/0.0.0', authorization: `Bearer ${token}` },
    })
  ).json();
  expect(
    same(onServer.route, removed.route) && same(onServer.violations, removed.violations),
    'the server holds another version than the browser made',
  );

  // 6a. The server's lines taken in (`RTE-19`; ADR-0009, point 5; S1.2-07): the browser reads the
  //     version back and keeps, for each leg it held without a line, the line the server stored
  //     for that version — nothing else of it changes, and no version or action is made. The
  //     Route screen draws every leg with it, measures each leg and the Route along it, and the
  //     GPX and KML files saved then trace it.
  await page.waitForFunction(
    ([key, versionId]) => {
      const kept = JSON.parse(globalThis.localStorage.getItem(key) ?? '{"versions":[]}');
      const version = kept.versions.find((/** @type {any} */ one) => one.versionId === versionId);
      return (
        version !== undefined &&
        version.legLines.every((/** @type {unknown} */ line) => line !== null)
      );
    },
    [ROUTES_STORAGE_KEY, removed.versionId],
    { timeout: STEP_MS },
  );
  const takenIn = JSON.parse(
    (await page.evaluate((key) => globalThis.localStorage.getItem(key), ROUTES_STORAGE_KEY)) ??
      'null',
  );
  const withLines = takenIn.versions.find(
    (/** @type {any} */ one) => one.versionId === removed.versionId,
  );
  expect(
    same({ ...withLines, legLines: null }, { ...removed, legLines: null }) &&
      same(
        withLines.legLines,
        removed.legLines.map(
          (/** @type {unknown} */ line, /** @type {number} */ leg) =>
            line ?? onServer.legLines[leg],
        ),
      ),
    'taking the server’s lines in kept another version than the browser made, with the server’s lines',
  );
  expect(
    takenIn.versions.filter((/** @type {any} */ one) => one.routeId === saved.routeId).length ===
      2 &&
      new Set(
        actions
          .filter((one) => one.body.type === 'route.version-edited')
          .map((one) => one.body.payload.versionId),
      ).size === 1,
    'taking the server’s lines in made a version or an action',
  );
  await page.waitForFunction(
    ([name, start]) =>
      [...globalThis.document.querySelectorAll(`[aria-label="${name}"] [role=listitem]`)]
        .map((row) => row.getAttribute('aria-label') ?? '')
        .filter((label) => label.startsWith(start))
        .every((label) => label.includes(' · ')),
    [say('options.stops'), say('options.leg', { leg: '' })],
    { timeout: STEP_MS },
  );
  const onlineLegs = await legsSaid(page, say);
  const expectedLegs = legsOf(say, on.language, withLines);
  expect(
    same(onlineLegs, expectedLegs),
    `the rows of the legs said ${JSON.stringify(onlineLegs)}, where the lines give ${JSON.stringify(expectedLegs)}`,
  );
  const alongLines = withLines.legLines.reduce(
    (/** @type {number} */ sum, /** @type {any} */ line) => sum + lineMetres(line),
    0,
  );
  const onlineWalk = await figureSaid(page, say('options.walk'));
  expect(
    onlineWalk === distanceSaid(say, on.language, alongLines),
    `the Route's walk was said as "${onlineWalk}", where its lines are ${Math.round(alongLines)} m long`,
  );
  await picture('lines-taken-in');
  await page
    .getByRole('list', { name: say('options.stops') })
    .getByRole('listitem')
    .last()
    .scrollIntoViewIfNeeded();
  await picture('lines-taken-in-end');
  await accessible('a Route whose leg took in the server’s line');
  const { readGpx, readKml } = await import('@promenade/geo');
  await button(say('routes.share.title')).click();
  const sheet = page.getByRole('dialog', { name: say('routes.share.title') });
  await sheet.waitFor();
  /** @type {Record<string, any>} */
  const files = {};
  for (const format of ['gpx', 'kml']) {
    const download = page.waitForEvent('download');
    await sheet
      .getByRole('button', { name: new RegExp(`^${escaped(say(`routes.file.${format}`))}`) })
      .click();
    const text = readFileSync((await (await download).path()) ?? '', 'utf8');
    files[format] = format === 'gpx' ? readGpx(text) : readKml(text);
  }
  await sheet
    .getByRole('button', { name: say('routes.close') })
    .first()
    .click();
  for (const leg of removed.legLines.flatMap(
    (/** @type {unknown} */ line, /** @type {number} */ index) => (line === null ? [index] : []),
  )) {
    const line = onServer.legLines[leg];
    expect(
      line.length > 2 && runsAlong(files.gpx.track, line) && runsAlong(files.kml.track, line),
      `the files saved do not trace the server's line of leg ${leg} (${line.length} points)`,
    );
  }

  // 7. An own Place of three hours, which needs the server: the Route breaks the time, and the
  //    violation is listed with its size (`EDT-1`, `EDT-5`). The entry adopts the edit by its
  //    identifier and holds no point.
  const edits = [];
  page.on('response', async (response) => {
    if (new URL(response.url()).pathname === '/api/routes/edits') {
      edits.push({ status: response.status(), body: await response.json().catch(() => null) });
    }
  });
  // The map of the Route opened with no network has no streets to pick a point on: the
  // Route is opened again from the collection, now online, as a person comes back to it.
  await button(say('options.back')).first().click();
  await page.waitForURL(/\/routes$/);
  await page
    .getByRole('list', { name: say('routes.segment.saved') })
    .getByRole('button')
    .first()
    .click();
  await page.waitForURL(/\/route\//);
  await button(say('routes.route.edit')).click();
  await on.heading(say('routes.edit.title')).waitFor();
  await button(say('routes.edit.custom')).click();
  await on.heading(say('routes.custom.title')).waitFor();
  await page.getByRole('textbox', { name: say('routes.custom.name'), exact: true }).fill('Bench');
  await tapMap(0.5, 0.35);
  await page.getByText(say('routes.custom.point.picked')).waitFor();
  const more = button(say('routes.custom.more'));
  while ((await more.getAttribute('aria-disabled')) !== 'true') await more.click();
  await picture('custom');
  await accessible('an own Place being added');
  await button(say('routes.custom.add')).click();
  await on.heading(say('routes.edit.title')).waitFor();
  await page.getByText(say('routes.edit.breaks.lead')).waitFor();
  expect(
    edits.length === 1 && edits[0].status === 201 && edits[0].body.outcome === 'edited',
    `the server computed the own Place as ${JSON.stringify(edits[0])}`,
  );
  const over = edits[0].body.edited.violations.find(
    (/** @type {any} */ one) => one.code === 'over-time-budget',
  );
  expect(
    over !== undefined &&
      edits[0].body.edited.violations.length === 1 &&
      (await page.getByText(new RegExp(escaped(say('routes.verdict.over')))).count()) > 0,
    `the own Place of three hours broke ${JSON.stringify(edits[0].body.edited.violations)}`,
  );
  await picture('over-budget');
  await accessible('an edit that breaks the time');
  await page.waitForFunction(
    (key) => JSON.parse(globalThis.localStorage.getItem(key) ?? '[]').length === 0,
    ROUTES_PENDING_STORAGE_KEY,
    { timeout: STEP_MS },
  );
  const adopted = actions.filter((one) => one.body.type === 'route.version-edited').at(-1);
  expect(
    adopted?.body.payload.edit.op === 'adopt' &&
      adopted.body.payload.edit.editId === edits[0].body.editId &&
      !/latitude|longitude|location/.test(JSON.stringify(adopted.body)),
    `the own Place was told to the server as ${JSON.stringify(adopted?.body.payload.edit)}`,
  );

  // 8. A Place of the city from the map that the version neither visits nor offers as a
  //    spare (`EDT-2`): a tap where it stands, the server answering the Places there, and the
  //    Place added by the server with its travel times. Where it stands on the screen is
  //    found from two taps whose points the page asked about.
  await button(say('routes.edit.fromMap')).click();
  await on.heading(say('routes.add.title')).waitFor();
  const isNear = (/** @type {import('playwright').Response} */ response) =>
    response.request().method() === 'POST' &&
    /\/api\/cities\/[^/]+\/places\/near$/.test(new URL(response.url()).pathname);
  /** Taps the map and gives the point the page asked the server about, or null. */
  const tapAsked = async (/** @type {number} */ across, /** @type {number} */ down) => {
    const asked = page.waitForResponse(isNear, { timeout: 5000 }).catch(() => null);
    await tapMap(across, down);
    const response = await asked;
    return response === null ? null : { response, body: response.request().postDataJSON() };
  };
  const box = await page.getByTestId('map').filter({ visible: true }).first().boundingBox();
  expect(box !== null, 'the map of the sheet has no place on the page');
  const probes = [];
  for (const [across, down] of [
    [0.2, 0.15],
    [0.8, 0.4],
    [0.25, 0.4],
    [0.75, 0.15],
  ]) {
    const asked = await tapAsked(across, down);
    if (asked !== null) {
      const { places = [] } = await asked.response.json();
      probes.push({ across, down, point: asked.body.point, places });
    }
    if (probes.length === 2) break;
  }
  const [one, two] = probes;
  expect(
    one !== undefined && two !== undefined && one.across !== two.across && one.down !== two.down,
    `two taps on the map asked about ${probes.length} points`,
  );
  const longitudeAt = (/** @type {number} */ across) =>
    one.point.longitude +
    ((across - one.across) / (two.across - one.across)) *
      (two.point.longitude - one.point.longitude);
  const latitudeAt = (/** @type {number} */ down) =>
    one.point.latitude +
    ((down - one.down) / (two.down - one.down)) * (two.point.latitude - one.point.latitude);
  const shareAt = (/** @type {{ latitude: number, longitude: number }} */ point) => ({
    across:
      one.across +
      ((point.longitude - one.point.longitude) / (two.point.longitude - one.point.longitude)) *
        (two.across - one.across),
    down:
      one.down +
      ((point.latitude - one.point.latitude) / (two.point.latitude - one.point.latitude)) *
        (two.down - one.down),
  });
  const shown = JSON.parse(
    (await page.evaluate((key) => globalThis.localStorage.getItem(key), ROUTES_STORAGE_KEY)) ??
      'null',
  ).versions.filter((/** @type {any} */ version) => version.routeId === saved.routeId);
  const latest = shown.find(
    (/** @type {any} */ version) =>
      !shown.some((/** @type {any} */ other) => other.parentVersionId === version.versionId),
  );
  // What the map marks, where a tap would press a mark and ask nothing: the Places of the
  // Route, its spares, and the Place a probing tap chose — the nearest one there a Route may
  // stop at and does not.
  const onRoute = new Set(
    latest.route.stops.map((/** @type {any} */ stop) => stop.placeId).filter(Boolean),
  );
  const marked = [
    ...latest.places,
    ...(latest.travel?.spares ?? []),
    ...probes.flatMap((probe) =>
      probe.places
        .filter(
          (/** @type {any} */ place) =>
            place.role === 'stop' && !onRoute.has(place.placeId) && place.names.length > 0,
        )
        .slice(0, 1),
    ),
  ].map((/** @type {any} */ place) => shareAt(place.location));
  const carriedIds = new Set(
    latest.travel.problem.candidates.map((/** @type {any} */ candidate) => candidate.placeId),
  );
  const metres = (
    /** @type {{ latitude: number, longitude: number }} */ a,
    /** @type {{ latitude: number, longitude: number }} */ b,
  ) => {
    const toRad = Math.PI / 180;
    const x =
      (b.longitude - a.longitude) * toRad * Math.cos(((a.latitude + b.latitude) / 2) * toRad);
    const y = (b.latitude - a.latitude) * toRad;
    return Math.hypot(x, y) * 6_371_000;
  };
  const middle = { latitude: latitudeAt(0.3), longitude: longitudeAt(0.5) };
  const around = await (
    await fetch(`${api}/api/cities/${encodeURIComponent(town.cityId)}/places/near`, {
      method: 'POST',
      headers: { 'x-promenade-client': 'web/0.0.0', 'content-type': 'application/json' },
      body: JSON.stringify({ point: middle, radiusMeters: 5000, limit: 200 }),
    })
  ).json();
  // A Place a Route may stop at that the version does not carry, and a point by it — on it, or
  // a little aside where a mark covers it — clear of every mark and on the open part of the map.
  const MARK_CLEAR = 26;
  const ASIDE = [
    [0, 0],
    [32, 0],
    [-32, 0],
    [0, 32],
    [0, -32],
    [32, 32],
    [-32, -32],
  ];
  const tapBy = (/** @type {any} */ place) => {
    const on = shareAt(place.location);
    for (const [dx, dy] of ASIDE) {
      const point = { across: on.across + dx / box.width, down: on.down + dy / box.height };
      const clear = marked.every(
        (mark) =>
          Math.hypot(
            (mark.across - point.across) * box.width,
            (mark.down - point.down) * box.height,
          ) > MARK_CLEAR,
      );
      const where = { latitude: latitudeAt(point.down), longitude: longitudeAt(point.across) };
      if (
        clear &&
        point.across > 0.1 &&
        point.across < 0.9 &&
        point.down > 0.08 &&
        point.down < 0.88 &&
        metres(where, place.location) < 110
      ) {
        return point;
      }
    }
    return null;
  };
  const target = (around.places ?? []).find(
    (/** @type {any} */ place) =>
      place.role === 'stop' &&
      !carriedIds.has(place.placeId) &&
      place.names.length > 0 &&
      tapBy(place) !== null,
  );
  expect(
    target !== undefined,
    `no Place of the city off the Route and its spares can be tapped on the map among ${around.places?.length} near it`,
  );
  const at = tapBy(target);
  const tapped = await tapAsked(at.across, at.down);
  expect(tapped !== null, 'a tap where a Place of the city stands asked the server nothing');
  const nearAnswer = await tapped.response.json();
  expect(
    nearAnswer.versionId === latest.versions.cityVersion.versionId &&
      nearAnswer.places.some((/** @type {any} */ place) => place.placeId === target.placeId),
    `the server answered ${JSON.stringify(nearAnswer.places?.map((/** @type {any} */ p) => p.placeId))} near ${target.placeId}`,
  );
  await page.getByText(say('routes.add.found')).waitFor();
  await button(new RegExp(target.names.map((/** @type {any} */ n) => escaped(n.name)).join('|')))
    .first()
    .click();
  await page
    .getByText(new RegExp(`^${escaped(say('routes.add.chosen'))} · `))
    .first()
    .waitFor();
  await picture('add-found');
  await accessible('a Place of the city found on the map');
  const addsBefore = edits.length;
  const asksAdd = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname === '/api/routes/edits' &&
      request.postDataJSON()?.edit?.op === 'add',
  );
  await button(say('routes.add.add')).click();
  const addAsked = (await asksAdd).postDataJSON();
  await on.heading(say('routes.edit.title')).waitFor();
  const addDeadline = Date.now() + STEP_MS;
  while (edits.length === addsBefore && Date.now() < addDeadline) await page.waitForTimeout(100);
  const addAnswer = edits.at(-1);
  expect(
    addAsked.edit.placeId === target.placeId &&
      !addAsked.base.travel.problem.candidates.some(
        (/** @type {any} */ candidate) => candidate.placeId === target.placeId,
      ) &&
      addAnswer?.status === 201 &&
      addAnswer.body.outcome === 'edited',
    `the Place from the map was asked as ${JSON.stringify(addAsked.edit)} and answered ${JSON.stringify(addAnswer?.status)} ${addAnswer?.body?.outcome}`,
  );
  const addedRoute = addAnswer.body.edited.route;
  const stopAt = addedRoute.stops.findIndex(
    (/** @type {any} */ stop) => stop.type === 'place' && stop.placeId === target.placeId,
  );
  expect(
    stopAt >= 0 &&
      addedRoute.legs[stopAt].travelSeconds > 0 &&
      addedRoute.legs[stopAt + 1].travelSeconds > 0,
    `the Place from the map stands at ${stopAt} with legs ${JSON.stringify(addedRoute.legs)}`,
  );
  await page.waitForFunction(
    (key) => JSON.parse(globalThis.localStorage.getItem(key) ?? '[]').length === 0,
    ROUTES_PENDING_STORAGE_KEY,
    { timeout: STEP_MS },
  );
  const adoptedAdd = actions.filter((one) => one.body.type === 'route.version-edited').at(-1);
  expect(
    adoptedAdd?.body.payload.edit.op === 'adopt' &&
      adoptedAdd.body.payload.edit.editId === addAnswer.body.editId,
    `the Place from the map was told to the server as ${JSON.stringify(adoptedAdd?.body.payload.edit)}`,
  );
  await picture('added-from-map');

  // 9. Its versions, each with what it changed in the one it was made from (`EDT-8`).
  await button(say('routes.edit.done')).first().click();
  await button(say('routes.route.history')).click();
  const history = page.getByRole('list', { name: say('routes.versions.title') });
  await history.waitFor();
  expect(
    (await history.getByRole('listitem').count()) === 4,
    'the history of a Route edited three times does not list four versions',
  );
  await picture('versions');
  await accessible('the versions of a Route');
  await button(say('routes.close')).first().click();

  // 10. A name, shown at once and on the server once told (`EDT-6`).
  await button(say('routes.route.manage')).click();
  await page.getByRole('textbox', { name: say('routes.name'), exact: true }).fill('Morning walk');
  await picture('manage');
  await accessible('the name and the deletion of a Route');
  await button(say('routes.name.save')).click();
  await on.heading('Morning walk').waitFor();
  await page.waitForFunction(
    (key) => JSON.parse(globalThis.localStorage.getItem(key) ?? '[]').length === 0,
    ROUTES_PENDING_STORAGE_KEY,
    { timeout: STEP_MS },
  );
  const named = await (
    await fetch(`${api}/api/routes`, {
      headers: { 'x-promenade-client': 'web/0.0.0', authorization: `Bearer ${token}` },
    })
  ).json();
  expect(
    named.routes?.[0]?.name === 'Morning walk',
    `the server holds the Route as named "${named.routes?.[0]?.name}"`,
  );

  // 11. Deleted: it leaves the collection, here and on the server, and its versions stay. The
  //     sheet asks first, for a deletion cannot be undone.
  await button(say('routes.route.manage')).click();
  await button(say('routes.delete')).click();
  const question = page.getByRole('dialog', { name: say('routes.delete.ask') });
  await question.waitFor();
  await picture('delete-ask');
  await accessible('the question before a Route is deleted');
  await question.getByRole('button', { name: say('routes.delete') }).click();
  await page.waitForURL(/\/routes$/);
  await on.heading(say('routes.empty.title')).waitFor();
  await picture('deleted');
  await page.waitForFunction(
    (key) => JSON.parse(globalThis.localStorage.getItem(key) ?? '[]').length === 0,
    ROUTES_PENDING_STORAGE_KEY,
    { timeout: STEP_MS },
  );
  const left = await (
    await fetch(`${api}/api/routes`, {
      headers: { 'x-promenade-client': 'web/0.0.0', authorization: `Bearer ${token}` },
    })
  ).json();
  const stays = await fetch(`${api}/api/routes/${saved.routeId}/versions/${removed.versionId}`, {
    headers: { 'x-promenade-client': 'web/0.0.0', authorization: `Bearer ${token}` },
  });
  expect(
    left.routes?.length === 0 && stays.status === 200,
    `after the deletion the server lists ${left.routes?.length} Routes and answers ${stays.status} for a version`,
  );
  expect(
    (await personCount()) === personsBefore + 1,
    'editing, naming and deleting the Route made another person record',
  );

  return `the first save made the Guest ${personId.slice(0, 6)}… and one person record; with the network off the Route opened from the collection and lost a Place, which the server replayed alike; an own Place of three hours broke the time by ${Math.round(over.seconds / 60)} min, adopted by identifier; a Place of the city that was no spare found by a tap on the map and added by the server; four versions; renamed and deleted on the server too`;
}

/** When an offered Route reaches its finish. @param {any} offered */
function opensFinish(offered) {
  return offered.route.finishAt;
}

/** A text as a regular expression matches it, letter for letter. @param {string} text */
function escaped(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ── A Route handed over, and its Route Page ─────────────────────────────────

/** The map applications a link goes to: the walk answers for them, and the browser goes nowhere. */
const MAP_APPLICATIONS = /^https:\/\/(yandex\.ru|www\.google\.com|maps\.apple\.com)\//;

/**
 * Lets a context's tabs follow links to the map applications without leaving
 * the machine, and keeps the address of each, in order.
 * @param {import('playwright').BrowserContext} context @param {import('playwright').Page} page the page that hands over
 * @returns {Promise<string[]>}
 */
async function mapApplicationsOf(context, page) {
  /** @type {string[]} */
  const opened = [];
  await context.route(MAP_APPLICATIONS, async (route) => {
    opened.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>A map</title>',
    });
  });
  context.on('page', (tab) => {
    if (tab !== page)
      tab
        .waitForLoadState()
        .then(() => tab.close())
        .catch(() => undefined);
  });
  return opened;
}

/**
 * What an open sheet that hands a Route over gives (`EDT-9`; ADR-0032): for
 * each map application the links it opens, in order — a Route one link cannot
 * hold goes in parts, which the sheet says before the first part opens — and
 * the GPX and KML files it saves.
 * @param {import('playwright').Page} page @param {(key: string, values?: object) => string} say
 * @param {string[]} opened the addresses the tabs were sent to
 * @param {(name: string) => Promise<void>} [picture] keeps a picture of the parts a Route goes in
 */
async function handedOver(page, say, opened, picture = () => Promise.resolve()) {
  // The sheet's own keys: the page behind it has a "Back" of its own.
  const sheet = page.getByRole('dialog');
  const button = (/** @type {string | RegExp} */ name) => sheet.getByRole('button', { name });
  const starting = (/** @type {string} */ text) => new RegExp(`^${escaped(text)}`);
  const anyPart = new RegExp(
    escaped(say('routes.parts.open', { number: 1, count: 987 })).replace('987', '(\\d+)'),
  );
  /** @type {Record<string, string[]>} */
  const links = {};
  /** Waits until the tabs were sent to `count` addresses. @param {number} count */
  const openedTo = async (count) => {
    const deadline = Date.now() + STEP_MS;
    while (opened.length < count && Date.now() < deadline) await page.waitForTimeout(100);
    expect(opened.length >= count, `${count - opened.length} links never opened`);
  };
  for (const target of ['yandex', 'google', 'apple']) {
    const from = opened.length;
    await button(starting(say(`routes.open.${target}`))).click();
    const firstPart = sheet.getByRole('button', { name: anyPart });
    const deadline = Date.now() + STEP_MS;
    while (opened.length === from && (await firstPart.count()) === 0 && Date.now() < deadline) {
      await page.waitForTimeout(100);
    }
    if ((await firstPart.count()) > 0) {
      await page.waitForTimeout(300);
      expect(opened.length === from, `${target}: a link opened before the parts were said`);
      const count = Number(anyPart.exec((await firstPart.first().textContent()) ?? '')?.[1]);
      await sheet.getByText(say('routes.parts.note', { parts: count })).waitFor();
      await picture(`parts-${target}`);
      for (let number = 1; number <= count; number += 1) {
        await button(starting(say('routes.parts.open', { number, count }))).click();
        await openedTo(from + number);
      }
      await button(say('options.back')).first().click();
    } else {
      await openedTo(from + 1);
    }
    links[target] = opened.slice(from);
  }
  /** @type {Record<string, { name: string, text: string }>} */
  const files = {};
  for (const format of ['gpx', 'kml']) {
    const download = page.waitForEvent('download');
    await button(starting(say(`routes.file.${format}`))).click();
    const got = await download;
    files[format] = {
      name: got.suggestedFilename(),
      text: readFileSync((await got.path()) ?? '', 'utf8'),
    };
  }
  return { links, files };
}

/** Where a point stands, as the handover writes it, to compare by. @param {number} latitude @param {number} longitude */
const pointKey = (latitude, longitude) => `${latitude.toFixed(6)},${longitude.toFixed(6)}`;

/**
 * Every point a link names, as `latitude,longitude` — a lone point of Yandex
 * Maps is written the other way round, and is taken both ways.
 * @param {string} link @returns {string[][]}
 */
function pointsOfLink(link) {
  return [...decodeURIComponent(link).matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)].map(
    ([, a, b]) => [pointKey(Number(a), Number(b)), pointKey(Number(b), Number(a))],
  );
}

/**
 * The texts of a page as the server wrote them, with the few entities React
 * writes turned back. @param {string} html
 */
function textOfHtml(html) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** The content of a `<meta>` of `html` by its property. @param {string} html @param {string} property */
function metaOf(html, property) {
  const tag = [...html.matchAll(/<meta\b[^>]*>/g)]
    .map(([found]) => found)
    .find(
      (found) => found.includes(`property="${property}"`) || found.includes(`name="${property}"`),
    );
  const content = tag === undefined ? null : /content="([^"]*)"/.exec(tag)?.[1];
  return content === undefined || content === null ? null : textOfHtml(content);
}

/** Whether `names` stand in `text` in this order. @param {string} text @param {string[]} names */
function inOrder(text, names) {
  let from = 0;
  for (const name of names) {
    const at = text.indexOf(name, from);
    if (at < 0) return false;
    from = at + name.length;
  }
  return true;
}

/**
 * A Route planned from the position, saved and handed over from the Route
 * screen, then opened by its link in a browser that has never been here: the
 * Route Page shows its stops in order on the map with its walking line, hands
 * over the same links and files as the application did, none of them with a
 * point the position gave, and its copy lands in the visitor's own collection
 * (`EDT-7`, `EDT-9`, `CAT-1`, `RTE-19`; ADR-0007, point 2; ADR-0032). Last,
 * the page as the API's own server writes it for a messenger: its title, its
 * stops in order and its preview picture.
 * @param {On} on @param {(typeof RUNS)[number]} run @param {import('playwright').Browser} browser
 * @param {string} origin
 */
async function toShared(on, run, browser, origin) {
  const { say, accessible, context, page, sent, answers, shot, button, answered } = on;
  const { locationOfSharedStop, routeVersionSchema, currentRouteVersion } =
    await import('@promenade/contracts');
  const { readGpx, readKml } = await import('@promenade/geo');
  const opened = await mapApplicationsOf(context, page);
  /** @type {{ body: any, authorization: string | null }[]} */
  const actions = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/routes/actions') {
      actions.push({
        body: request.postDataJSON(),
        authorization: request.headers()['authorization'] ?? null,
      });
    }
  });
  const asClient = { 'x-promenade-client': 'web/0.0.0' };

  // 1. From the position, the next morning: the first option opened and saved.
  const { build } = await on.firstLaunch();
  const shownDay = await on.startInTheMorning();
  await build.click();
  await answered(1);
  expect(sent[0].body.start.kind === 'cell', `the start was sent as "${sent[0].body.start.kind}"`);
  await on.expectMorning(sent[0].body.when, shownDay);
  expect(
    answers[0].status === 201 && answers[0].body.answer.outcome === 'options',
    `the API answered ${answers[0].status}, ${answers[0].body?.answer?.outcome}`,
  );
  await page
    .getByRole('radiogroup', { name: say('options.name') })
    .getByRole('radio')
    .first()
    .click();
  await button(say('options.open')).click();
  await button(say('options.save')).click();
  await button(say('options.saved')).waitFor();
  await page.waitForFunction(
    (key) => JSON.parse(globalThis.localStorage.getItem(key) ?? '[]').length === 0,
    ROUTES_PENDING_STORAGE_KEY,
    { timeout: STEP_MS },
  );
  const save = actions.find((one) => one.body.type === 'route.version-created');
  expect(save !== undefined, 'the save never reached the server');
  const { routeId } = save.body.payload;
  const owner = save.authorization ?? '';
  const kept = JSON.parse(
    (await page.evaluate((key) => globalThis.localStorage.getItem(key), ROUTES_STORAGE_KEY)) ??
      'null',
  );
  const version = currentRouteVersion(
    (kept?.versions ?? [])
      .filter((/** @type {any} */ one) => one.routeId === routeId)
      .map((/** @type {any} */ one) => routeVersionSchema.parse(one)),
  );
  expect(version !== null, 'the browser does not hold the saved Route');

  // 2. The Route screen: the link of its Route Page, once the server holds it, and what it
  //    hands to the map applications.
  await page.goto(`${origin}/route/${routeId}`);
  await page
    .getByRole('list', { name: say('options.stops') })
    .getByRole('listitem')
    .first()
    .waitFor();
  // The walking line follows the streets onto the map a moment after them.
  await page.waitForTimeout(1500);
  await shot('route-screen');
  // The saved version keeps the photographs its Places were offered with, and shows them.
  const keptPlaces = new Map(version.places.map((place) => [place.placeId, place]));
  await photographsShown(
    page,
    say,
    version.route.stops.flatMap((stop) => {
      const photo = stop.type === 'place' ? keptPlaces.get(stop.placeId)?.photo : undefined;
      return photo === undefined ? [] : [photo];
    }),
    shot,
  );
  await button(say('routes.share.title')).click();
  await page.getByRole('dialog', { name: say('routes.share.title') }).waitFor();
  await button(new RegExp(`^${escaped(say('routes.share.copy'))}`)).click();
  await page.getByRole('status').getByText(say('routes.share.copied')).waitFor();
  const link = await page.evaluate(() => globalThis.navigator.clipboard.readText());
  const told = await fetch(`${api}/api/routes/${routeId}/page`, {
    headers: { ...asClient, authorization: owner },
  });
  const { pageId } = await told.json();
  expect(
    told.status === 200 && link === `${origin}/r/${pageId}`,
    `the link copied is "${link}", where the server keeps the page ${pageId} (${told.status})`,
  );
  await shot('share');
  await accessible('the sheet that hands a saved Route over');
  const fromApp = await handedOver(page, say, opened, shot);
  await button(say('routes.close')).first().click();

  // 3. What anyone reads of it: no request, and nothing the position gave.
  const read = await fetch(`${api}/api/route-pages/${pageId}`, { headers: asClient });
  const shared = await read.json();
  expect(read.status === 200, `the Route Page was read with ${read.status}`);
  expect(
    !('request' in shared) &&
      !('requestId' in shared) &&
      shared.start === null &&
      shared.legs[0] === null &&
      shared.legLines[0] === null,
    'the Route Page tells the start the position gave, or its leg',
  );
  const stopPoints = shared.stops
    .map((/** @type {any} */ stop) => locationOfSharedStop(shared, stop))
    .filter((/** @type {any} */ at) => at !== null);
  const own = new Set(
    [...stopPoints, ...(shared.finish === null ? [] : [shared.finish])].map((at) =>
      pointKey(at.latitude, at.longitude),
    ),
  );
  const joining = new Set(
    shared.legLines
      .filter(
        (/** @type {any} */ line, /** @type {number} */ index) =>
          shared.legs[index] !== null && line !== null,
      )
      .flat()
      .map(([longitude, latitude]) => pointKey(latitude, longitude)),
  );
  const cell = version.request.start;
  const positionOnly = [
    pointKey(cell.centerLatitude, cell.centerLongitude),
    ...(version.legLines[0] ?? []).map(([longitude, latitude]) => pointKey(latitude, longitude)),
  ].filter((at) => !own.has(at) && !joining.has(at));
  for (const [target, sentTo] of Object.entries(fromApp.links)) {
    for (const address of sentTo) {
      for (const either of pointsOfLink(address)) {
        expect(
          either.some((at) => own.has(at)),
          `the ${target} link ${address} names ${either[0]}, which is no stop of the Route`,
        );
      }
    }
  }
  /** @type {Record<string, import('@promenade/geo').ReadFile>} */
  const readBack = { gpx: readGpx(fromApp.files.gpx.text), kml: readKml(fromApp.files.kml.text) };
  for (const [format, file] of Object.entries(readBack)) {
    expect(
      same(
        file.points.map((at) => pointKey(at.latitude, at.longitude)),
        stopPoints.map((/** @type {any} */ at) => pointKey(at.latitude, at.longitude)),
      ),
      `the ${format} file holds ${file.points.length} points, not the ${stopPoints.length} stops in order`,
    );
    const outside = file.track
      .map(([longitude, latitude]) => pointKey(latitude, longitude))
      .filter((at) => !joining.has(at) && !own.has(at));
    expect(
      outside.length === 0,
      `the ${format} file's line passes ${outside.slice(0, 3).join(' ')}, on no leg between two stops`,
    );
    const text = fromApp.files[format].text;
    expect(
      positionOnly.every((at) => !file.track.some(([lo, la]) => pointKey(la, lo) === at)) &&
        !text.includes(String(cell.centerLatitude)),
      `the ${format} file holds a point the position gave`,
    );
  }
  const names = readBack.gpx.points.map((at) => at.name.replace(/^\d+\.\s*/, ''));

  // 4. The Route Page in a browser that has never been here: no cookie, nothing kept.
  const visitor = await browser.newContext({ viewport: PHONE, locale: run.language });
  const guest = await visitor.newPage();
  guest.setDefaultTimeout(STEP_MS);
  guest.on('pageerror', (error) =>
    on.problems.push(`the Route Page: ${String(error.stack ?? error)}`),
  );
  guest.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) {
      on.problems.push(`the Route Page: ${message.text()}`);
    }
  });
  const visitorOpened = await mapApplicationsOf(visitor, guest);
  let visitorStep = 0;
  /** A picture of the visitor's page, once its map is drawn where one is in sight. @param {string} name */
  const visitorShot = async (name) => {
    if ((await guest.locator('[data-map-base]').filter({ visible: true }).count()) > 0) {
      await guest.locator(MAP_DRAWN).filter({ visible: true }).first().waitFor();
    }
    if (options.shots === undefined) return;
    mkdirSync(options.shots, { recursive: true });
    visitorStep += 1;
    await guest.screenshot({
      path: join(options.shots, `${run.name}-page-${visitorStep}-${name}.png`),
    });
  };
  /** @type {{ body: any, authorization: string | null }[]} */
  const copies = [];
  guest.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/routes/actions') {
      copies.push({
        body: request.postDataJSON(),
        authorization: request.headers()['authorization'] ?? null,
      });
    }
  });
  try {
    expect((await visitor.cookies()).length === 0, 'the visitor has a cookie');
    await guest.goto(link);
    const list = guest.getByRole('list', { name: say('options.stops') });
    await list.getByRole('listitem').first().waitFor();
    await guest.waitForSelector(MAP_DRAWN);
    expect(
      inOrder((await list.textContent()) ?? '', names),
      `the Route Page does not list the stops ${names.join(', ')} in order`,
    );
    const marks = await guest.getByTestId('map-stop').count();
    const termini = await guest.getByTestId('map-terminus').count();
    expect(
      marks === shared.stops.length && termini === (shared.finish === null ? 0 : 1),
      `the map of the Route Page marks ${marks} stops and ${termini} ends, where the Route has ${shared.stops.length} stops and no start of its own`,
    );
    expect(
      shared.legs.every(
        (/** @type {any} */ leg, /** @type {number} */ index) =>
          leg === null || Array.isArray(shared.legLines[index]),
      ),
      'a leg of the Route Page has no walking line to draw',
    );
    expect(
      (await guest.evaluate(() => globalThis.document.documentElement.scrollWidth)) <= PHONE.width,
      'the Route Page scrolls sideways on a phone',
    );
    await visitorShot('route-page');
    await accessibleOn(guest, 'the Route Page');
    await photographsShown(
      guest,
      say,
      (shared.photos ?? []).filter((/** @type {any} */ photo) =>
        shared.stops.some(
          (/** @type {any} */ stop) => stop.type === 'place' && stop.placeId === photo.placeId,
        ),
      ),
      visitorShot,
    );

    // 5. Handed over from the Route Page: the same links and files as from the application.
    await guest
      .getByRole('button', { name: new RegExp(`^${escaped(say('routes.page.open'))}`) })
      .click();
    await guest.getByRole('dialog', { name: say('routes.page.open') }).waitFor();
    await visitorShot('open-in-maps');
    // By the keyboard to the grabber, the sheet's first key: its ring is seen and covers no word of the head.
    const grabberRing = await (async () => {
      for (let step = 0; step < 12; step += 1) {
        await guest.keyboard.press('Shift+Tab');
        const ring = await guest.evaluate(() => {
          const dialog = globalThis.document.querySelector('[role="dialog"]');
          const first = dialog?.querySelector('[role="button"]');
          if (first == null || globalThis.document.activeElement !== first) return null;
          const drawn = first.querySelector('[data-testid="focus-ring"]');
          const head = dialog?.querySelector('[role="heading"]');
          if (drawn == null || head == null) return { drawn: false, clear: false };
          // Nor a ring of the browser's own, which Chrome draws for an outline of style `auto`.
          const outline = globalThis.getComputedStyle(first);
          return {
            drawn: true,
            clear:
              drawn.getBoundingClientRect().bottom <= head.getBoundingClientRect().top &&
              outline.outlineStyle !== 'auto' &&
              (outline.outlineStyle === 'none' || parseFloat(outline.outlineWidth) === 0),
          };
        });
        if (ring !== null) return ring;
      }
      return null;
    })();
    expect(
      grabberRing?.drawn === true && grabberRing.clear,
      `the grabber of the sheet, reached by the keyboard: ${JSON.stringify(grabberRing)}`,
    );
    await visitorShot('grabber-focused');
    await accessibleOn(guest, 'the Route Page handing its Route over');
    const fromPage = await handedOver(guest, say, visitorOpened, visitorShot);
    expect(
      same(fromPage.links, fromApp.links),
      `the Route Page opens ${JSON.stringify(fromPage.links)}, the Route screen ${JSON.stringify(fromApp.links)}`,
    );
    for (const format of ['gpx', 'kml']) {
      const reader = format === 'gpx' ? readGpx : readKml;
      const [mine, theirs] = [fromPage, fromApp].map((one) => reader(one.files[format].text));
      expect(
        same(mine.points, theirs.points) && same(mine.track, theirs.track),
        `the ${format} file of the Route Page is not the one of the Route screen`,
      );
    }
    await guest
      .getByRole('button', { name: say('routes.close') })
      .first()
      .click();

    // 6. A copy: the visitor becomes a Guest, and the server keeps the copy in their collection.
    await guest
      .getByRole('button', { name: new RegExp(`^${escaped(say('routes.page.copy'))}`) })
      .click();
    const openCopy = guest.getByRole('button', {
      name: new RegExp(`^${escaped(say('routes.page.copied'))}`),
    });
    await openCopy.waitFor();
    await visitorShot('copied');
    await guest.waitForFunction(
      (key) => JSON.parse(globalThis.localStorage.getItem(key) ?? '[]').length === 0,
      ROUTES_PENDING_STORAGE_KEY,
      { timeout: STEP_MS },
    );
    const copy = copies.find((one) => one.body.type === 'route.copied');
    expect(
      copy?.body.payload.pageId === pageId &&
        copy.body.payload.sourceVersionId === shared.versionId,
      `the copy was sent as ${JSON.stringify(copy?.body)}`,
    );
    expect(copy.authorization !== owner, 'the copy was sent as the person who shared the Route');
    const theirs = await (
      await fetch(`${api}/api/routes`, {
        headers: { ...asClient, authorization: copy.authorization ?? '' },
      })
    ).json();
    const copied = await (
      await fetch(
        `${api}/api/routes/${copy.body.payload.routeId}/versions/${copy.body.payload.versionId}`,
        {
          headers: { ...asClient, authorization: copy.authorization ?? '' },
        },
      )
    ).json();
    expect(
      theirs.routes?.length === 1 &&
        theirs.routes[0].routeId === copy.body.payload.routeId &&
        copy.body.payload.routeId !== routeId &&
        same(copied.route?.stops, shared.stops),
      `the visitor's collection on the server holds ${JSON.stringify(theirs.routes)}, the copy's stops ${JSON.stringify(copied.route?.stops?.length)}`,
    );
    await openCopy.click();
    await guest.waitForURL(new RegExp(`/route/${copy.body.payload.routeId}$`));
    await guest
      .getByRole('list', { name: say('options.stops') })
      .getByRole('listitem')
      .first()
      .waitFor();
    await visitorShot('copy-in-collection');
    // The page left the start out: the copy begins at its first Place, with no end of its own.
    const copyEnds = await guest.getByTestId('map-terminus').count();
    const copyRows =
      (await guest.getByRole('list', { name: say('options.stops') }).textContent()) ?? '';
    expect(
      copyEnds === (shared.finish === null ? 0 : 1) &&
        !copyRows.includes(say('map.terminus.start')),
      `the copy shows ${copyEnds} ends on its map, and its stops read "${copyRows.slice(0, 80)}"`,
    );
    await accessibleOn(guest, "the copy, opened in the visitor's collection");
    // The collection holds the copy, under the name it was shared with.
    await guest.goto(`${origin}/routes`);
    await guest
      .getByRole('list', { name: say('routes.segment.saved') })
      .getByRole('button')
      .first()
      .waitFor();
    await visitorShot('collection');
  } finally {
    await visitor.close();
  }

  // 7. The page as the API's own server writes it, for a messenger that fetches the link:
  //    its title, its stops in order, and its picture.
  const written = await fetch(`${api}/r/${pageId}`, {
    headers: { 'accept-language': run.language },
  });
  const html = await written.text();
  const image = metaOf(html, 'og:image');
  const description = metaOf(html, 'og:description') ?? '';
  expect(
    written.status === 200 &&
      metaOf(html, 'og:title') !== null &&
      inOrder(description, names) &&
      image?.endsWith(`/r/${pageId}/preview.png`) === true,
    `the API writes the Route Page with ${written.status}, og:description "${description}", og:image ${image}`,
  );
  expect(
    inOrder(textOfHtml(html), names),
    'the Route Page the API writes does not list the stops in order',
  );
  const picture = await fetch(image ?? '');
  const png = Buffer.from(await picture.arrayBuffer());
  expect(
    picture.status === 200 &&
      picture.headers.get('content-type') === 'image/png' &&
      png.subarray(1, 4).toString('latin1') === 'PNG' &&
      png.readUInt32BE(16) === 1200 &&
      png.readUInt32BE(20) === 630,
    `the preview answers ${picture.status} ${picture.headers.get('content-type')}`,
  );

  const parts = Object.entries(fromApp.links)
    .map(([target, sentTo]) => `${target} ${sentTo.length}`)
    .join(', ');
  return `a Route from the position, ${shared.stops.length} stops, handed over as links (${parts}) and GPX and KML with only its stops and the legs between them; its Route Page opened with no cookie showed them in order on the map and handed over the same; the visitor's copy is on the server; the API writes the page with its stops and a 1200 × 630 preview`;
}

/**
 * From the first launch to a request nothing fits, and the one tap that relaxes it.
 * @param {On} on @param {(typeof RUNS)[number]} run @param {Town} town
 */
async function toRelaxation(on, run, town) {
  const { say, accessible, page, sent, answers, shot, button, answered, tapMap } = on;
  const { build, member } = await on.firstLaunch();

  // 1. Where: the published city, chosen from the list.
  await button(new RegExp(`^${say('request.where')}`)).click();
  const cities = page.getByRole('dialog', { name: say('request.where') });
  await shot('where');
  await accessible('the choice of where');
  await cities.getByRole('radio', { name: cityNameIn(town, run.language), exact: true }).click();

  // 2. The start near one corner of the city, the finish near the opposite one, each chosen to
  // be picked on the map: a change of the form, which sends nothing.
  await button(new RegExp(`^${say('request.start')}`)).click();
  const starts = page.getByRole('dialog', { name: say('request.start') });
  await starts.getByRole('radio', { name: say('request.end.picked') }).click();
  await on.heading(say('request.pick.start')).waitFor();
  await tapMap(0.12, 0.84);
  await build.waitFor();
  expect(sent.length === 0, `picking the start sent ${sent.length} requests`);
  await button(new RegExp(`^${say('request.finish')}`)).click();
  const finishes = page.getByRole('dialog', { name: say('request.finish') });
  await shot('finish');
  await accessible('the choice of the finish');
  await finishes.getByRole('radio', { name: say('request.end.picked') }).click();
  await on.heading(say('request.pick.finish')).waitFor();
  await tapMap(0.88, 0.16);
  await build.waitFor();

  // 3. A quarter of an hour: the shortest Outing the form takes.
  for (let step = 0; step < 11; step += 1) await button(say('request.duration.less')).click();
  await page.getByText(say('request.duration.minutes', { minutes: 15 }), { exact: true }).waitFor();
  await shot('form');

  // When: the next morning, stated through the form, so that the hour of the run changes nothing.
  const shownDay = await on.startInTheMorning();

  // 4. Nothing fits: the message of the reason, and how much time to add.
  await build.click();
  await answered(1);
  expectMember(on, member);
  await on.expectMorning(sent[0].body.when, shownDay);
  const answer = answers[0].body.answer;
  expect(
    answer.outcome === 'infeasible',
    `the walk expects a request nothing fits, and was answered "${answer.outcome}"`,
  );
  await on.heading(say(`options.infeasible.${answer.reason}`)).waitFor();
  await page.getByText(say(`planning.infeasible.${answer.reason}`)).waitFor();
  const first = answer.relaxations[0];
  expect(
    first?.relax === 'time-budget',
    `the first way out is "${first?.relax}", where more time is expected`,
  );
  await shot('nothing-fits');
  await accessible('the state in which nothing fits');

  // 5. One tap: the request is changed by exactly that, and sent again.
  // The time asked for is offered in whole quarters of an hour, the step of the form.
  const step = 15 * 60;
  const duration = Math.min(
    24 * 60 * 60,
    Math.ceil((sent[0].body.durationSeconds + first.addSeconds) / step) * step,
  );
  const minutes = (duration - sent[0].body.durationSeconds) / 60;
  // A browser reads the no-break space between a number and its unit as a plain one in a name.
  const more = say('planning.relax.time-budget', { minutes }).replace(/\s+/gu, ' ');
  await button(new RegExp(`^${more}`)).click();
  await answered(2);
  expect(
    same(sent[1].body, {
      ...sent[0].body,
      durationSeconds: duration,
    }),
    'the relaxed request differs from the first by more than the time added',
  );
  const after = answers[1].body.answer.outcome;
  expect(answers[1].status === 201, `the API answered ${answers[1].status}`);
  await page.waitForTimeout(300);
  await shot('relaxed');

  return `set-up ${run.setUp}; asked for the next morning, planned for ${on.clockText(answers[0].body.startAt)} by the clock of the city: ${answer.reason}; "${say('planning.relax.time-budget', { minutes })}" tapped; then: ${after}`;
}

/**
 * The sections as the server rendered them, taken over by the browser: the
 * bar of the sections the server drew is the designed one and is the one the
 * browser keeps, on every section, before and after the first launch.
 * @param {On} on @param {(typeof RUNS)[number]} run @param {string} origin
 */
async function throughSections(on, run, origin) {
  const { say, page, shot } = on;
  const names = [say('shell.tab.plan'), say('shell.tab.routes'), say('shell.tab.profile')];
  const sections = [
    { path: '/profile', chosen: 2, title: say('profile.title') },
    { path: '/routes', chosen: 1, title: say('routes.title') },
  ];

  /** Opens a section by its address and compares what the server wrote with what the browser holds. */
  const takenOver = async (/** @type {(typeof sections)[number]} */ { path, chosen, title }) => {
    const response = await fetch(`${origin}${path}`, {
      headers: { cookie: `promenade_language=${run.language}` },
    });
    const html = await response.text();
    expect(response.status === 200, `${path}: status ${response.status}`);
    const written = tabsOfServer(html, say('shell.navigation'));
    expect(written !== null, `${path}: the server did not render the designed bar of the sections`);
    expect(
      same(
        written,
        names.map((_, index) => index === chosen),
      ),
      `${path}: the bar of the server has its tabs chosen as ${JSON.stringify(written)}`,
    );
    for (const name of names) {
      expect(html.includes(name), `${path}: the bar rendered by the server lacks "${name}"`);
    }
    expect(
      new RegExp(`<h1[^>]*>${title}</h1>`).test(html),
      `${path}: the page of the server has no first-level heading "${title}"`,
    );

    // The browser takes the page over: it must find what the server drew.
    await page.goto(`${origin}${path}`, { waitUntil: 'networkidle' });
    await page.getByRole('tablist', { name: say('shell.navigation') }).waitFor();
    await page.waitForTimeout(300);
    expect(page.url() === `${origin}${path}`, `${path} led to ${page.url()}`);
    expect(
      same(
        await on.tabsOfPage(),
        names.map((name, index) => [name, index === chosen]),
      ),
      `${path}: the bar of the browser is not the bar of the server`,
    );
    await on.heading(title).first().waitFor();
    await shot(path.slice(1));
  };

  // 1. A browser that has never been here opens a section by its address: it is shown the
  //    section, not the set-up, and nothing of the page is drawn again.
  for (const section of sections) await takenOver(section);

  // 2. The designed bar leads from one section to another.
  await page.getByRole('tab', { name: names[2] }).click();
  await page.waitForURL(`${origin}/profile`);
  expect(
    same(
      await on.tabsOfPage(),
      names.map((name, index) => [name, index === 2]),
    ),
    'the bar does not show the section it led to as chosen',
  );

  // 3. The first section is rendered by the server as the form with its heading and its bar;
  //    this browser is led from it to the set-up, and back to the form.
  const html = await (
    await fetch(`${origin}/`, { headers: { cookie: `promenade_language=${run.language}` } })
  ).text();
  expect(
    same(tabsOfServer(html, say('shell.navigation')), [true, false, false]),
    '/: the server did not render the designed bar with the first section chosen',
  );
  expect(
    new RegExp(`<h1[^>]*>${say('shell.plan.title')}</h1>`).test(html),
    '/: the page of the server has no first-level heading of the section',
  );
  await on.firstLaunch();
  await shot('form');

  // 4. The same sections again, by a person who has been here.
  for (const section of sections) await takenOver(section);
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' });
  await on.formReady();
  expect(page.url() === `${origin}/`, `after the set-up, "/" led to ${page.url()}`);

  return 'the bar of the server is the designed one and is kept by the browser on /profile, /routes and /, before and after the first launch';
}

/**
 * @param {import('playwright').Browser} browser @param {string} origin
 * @param {(typeof RUNS)[number]} run @param {Town} town
 * @param {string} at when the walk was told it is, for the report: empty at the real time
 */
async function walk(browser, origin, run, town, at) {
  const name = `${run.name}${at}`;
  const on = await openPage(browser, origin, run, town);
  try {
    const said =
      run.walk === 'sections'
        ? await throughSections(on, run, origin)
        : run.walk === 'infeasible'
          ? await toRelaxation(on, run, town)
          : run.walk === 'saved'
            ? await toSaved(on)
            : run.walk === 'shared'
              ? await toShared(on, run, browser, origin)
              : await toOptions(on, run, town, origin);
    const mismatch = [...on.problems, ...on.warnings].filter((text) => HYDRATION.test(text));
    expect(
      mismatch.length === 0,
      `the page of the server and the page of the browser disagreed: ${mismatch.join('; ')}`,
    );
    expect(on.problems.length === 0, `the page reported errors: ${on.problems.join('; ')}`);
    console.log(`ok    ${name}: ${said}`);
  } catch (error) {
    failures.push(name);
    await on.shot('failed').catch(() => undefined);
    const refused = on.answers.find((answer) => answer.status === 429);
    console.error(
      refused === undefined
        ? `FAIL  ${name}: ${error instanceof Error ? error.message : String(error)}`
        : `FAIL  ${name}: the API is at its limit of Route requests for this address; it takes them again in ${refused.body?.error?.retryAfterSeconds} s`,
    );
    console.error(`      at ${on.page.url()}`);
    for (const problem of on.problems) console.error(`      the page: ${problem}`);
    for (const [index, { body }] of on.sent.entries()) {
      console.error(`      request ${index + 1}: ${JSON.stringify(body)}`);
      console.error(
        `      answer ${index + 1}: ${JSON.stringify(on.answers[index]).slice(0, 300)}`,
      );
    }
  } finally {
    // What the page warned of is said with the walk, passed or failed.
    for (const warning of new Set(on.warnings)) console.log(`      warning: ${warning}`);
    await on.context.close();
  }
}

// ── Run ─────────────────────────────────────────────────────────────────────

await refuseUnlessFixedTown(api, 'Guests, saved Routes and Route requests', 'web/0.0.0');

const list = await (
  await fetch(`${api}/api/cities`, { headers: { 'x-promenade-client': 'web/0.0.0' } })
).json();
const published = (list.cities ?? []).find((city) => city.versionId !== null);
expect(published !== undefined, `no city has a published version at ${api}`);
const cityMap = await (
  await fetch(`${api}/api/cities/${encodeURIComponent(published.cityId)}/map`, {
    headers: { 'x-promenade-client': 'web/0.0.0' },
  })
).json();
const town = { ...published, attribution: cityMap.attribution };

/** The day it is by the clock of the city when the script starts, so that a sweep over midnight keeps its days. */
const today = wallClockAt(Date.now() / 1000, town.timeZone);

/**
 * The instant the clock of the city shows `hour`:`minute` on the day `day`
 * days after today.
 * @param {number} day @param {number} hour @param {number} minute
 */
function toldInstant(day, hour, minute) {
  return instantOf({ ...daysLater(today, day), hour, minute }, town.timeZone);
}

/** The days of the week a sweep walks: each once, from today. */
const SWEEP_DAYS = 7;

/**
 * What a sweep walks: for each walk that depends on the clock, the instants it
 * is told. A walk that asks for "now" is told every `step` hours on each day,
 * begun an hour later on each next day, so that the hours of the day are all
 * visited; a walk that asks for the next morning is told noon on each day.
 * @param {number} hoursBetween hours between two instants of a day
 * @returns {{ run: (typeof RUNS)[number], told: number, at: string }[]}
 */
function sweepOf(hoursBetween) {
  /** @type {{ run: (typeof RUNS)[number], told: number, at: string }[]} */
  const points = [];
  const pad = (/** @type {number} */ number) => String(number).padStart(2, '0');
  for (const run of RUNS) {
    for (let day = 0; day < SWEEP_DAYS; day += 1) {
      const hours =
        run.sweeps === 'hours'
          ? Array.from(
              { length: Math.ceil(24 / hoursBetween) },
              (_, index) => (day + index * hoursBetween) % 24,
            )
          : run.sweeps === 'days'
            ? [12]
            : [];
      for (const hour of new Set(hours)) {
        points.push({
          run,
          told: toldInstant(day, hour, 0),
          at: ` (+${day}d ${pad(hour)}:00)`,
        });
      }
    }
  }
  return points;
}

const swept = options.sweep === true;
expect(
  !swept || (options.clock === undefined && options.day === undefined),
  '--sweep chooses the instants itself: it takes neither --clock nor --day',
);
expect(
  options['sweep-step'] === undefined || swept,
  '--sweep-step is the step of a sweep: it goes with --sweep',
);
expect(
  options.day === undefined || options.clock !== undefined,
  '--day goes with --clock: it says which day the hour is of',
);
const sweepStep = Number(options['sweep-step'] ?? 3);
expect(
  Number.isInteger(sweepStep) && sweepStep >= 1 && sweepStep <= 24,
  '--sweep-step takes hours, 1 to 24',
);
const daysAhead = Number(options.day ?? 0);
expect(
  Number.isInteger(daysAhead) && daysAhead >= 0 && daysAhead <= 13,
  '--day takes a number of days from today, 0 to 13: the city holds its hours for a fortnight',
);
if (options.clock !== undefined) {
  const told = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(options.clock);
  expect(told !== null, `--clock takes an hour as HH:MM, not "${options.clock}"`);
  toldNow = toldInstant(daysAhead, Number(told[1]), Number(told[2]));
}

const { server, origin } = await serveWebBuild();
const browser = await chromium.launch({
  channel: process.env['CHROME_CHANNEL'] ?? 'chrome',
  headless: true,
  // A machine without a graphics card draws the map in software.
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
let walked = 0;
try {
  console.log(`The web build of ${exported} at ${origin}, the API at ${api}`);
  const really = formatTime('en-GB', Date.now(), town.timeZone);
  if (swept) {
    console.log(
      `It is ${really} by the clock of the city (${town.timeZone}); a sweep tells each walk the instants it depends on, over ${SWEEP_DAYS} days from today.`,
    );
    for (const { run, told, at } of sweepOf(sweepStep)) {
      toldNow = told;
      walked += 1;
      await walk(browser, origin, run, town, at);
    }
  } else {
    console.log(
      toldNow === null
        ? `It is ${really} by the clock of the city (${town.timeZone}).`
        : `It is ${really} by the clock of the city (${town.timeZone}); the walks are told it is ${formatDate('en-GB', toldNow * 1000, town.timeZone)} ${formatTime('en-GB', toldNow * 1000, town.timeZone)}: the clock of the browser is moved there, and a request for "now" is handed to the API as a request for that instant.`,
    );
    for (const run of RUNS) {
      walked += 1;
      await walk(browser, origin, run, town, '');
    }
  }
} finally {
  await browser.close();
  await new Promise((done) => server.close(() => done(undefined)));
}

if (failures.length > 0) {
  console.error(`${failures.length} of ${walked} walks failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log(
  swept
    ? `${walked} walks over the day and the week, each from a first launch to what it set out to see`
    : `${walked} walks, each from a first launch to what it set out to see`,
);
