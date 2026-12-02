// The Route request, end to end, in a real browser (S1.1-09): the web build of
// the application from this working tree, against a running API with a city
// published — from the form, with a point picked on the map, to the Routes
// offered on the map, "another option" and one of them opened; from a position
// of the browser, sent as its cell; and from a request nothing fits to the one
// tap that relaxes it. Each step is also held to WCAG 2.2 level AA by axe-core.
//
//   pnpm build && pnpm --filter @promenade/mobile export:web
//   node apps/mobile/src/routes/request/e2e/request-to-options.mjs
//
// The API is the one of the local environment (`pnpm up`), or the one
// `PROMENADE_API` names. The API serves a web build of its own image, which
// may be older than this working tree; so the script serves the export of
// this tree itself — its pages rendered by Expo's server build, its files as
// they are — on a free port, and hands `/api` and `/health` on to the API.
// The page and the API are then one origin, as in the image.
//
// It needs Chrome on the machine (`CHROME_CHANNEL` names another channel
// Playwright knows). `--shots <folder>` keeps a picture of every step, and
// `--only <walk>` runs one walk. Nothing here names a city: the script asks
// the API which city is published.
//
// A run sends eight Route requests, and they count towards the limit of the
// caller's network address (ADR-0028): sixty an hour as the local environment
// is configured. Over it the walks fail and say so.
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const { translate } = await import('@promenade/i18n');

const { values: options } = parseArgs({
  options: { shots: { type: 'string' }, only: { type: 'string' } },
});
const api = (process.env['PROMENADE_API'] ?? 'http://127.0.0.1:8080').replace(/\/+$/, '');
const exported = resolve(fileURLToPath(new URL('../../../../dist', import.meta.url)));
const clientDir = join(exported, 'client');
const serverDir = join(exported, 'server');

/** WCAG 2.2 level AA, as axe-core tags its rules. */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** How long a step may take: a cold planner answers within seconds. */
const STEP_MS = 30_000;

const failures = [];
/** @param {boolean} condition @param {string} message */
function expect(condition, message) {
  if (!condition) throw new Error(message);
}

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
  const answer = await fetch(`${api}${request.url}`, {
    method: request.method,
    headers,
    ...(chunks.length === 0 ? {} : { body: Buffer.concat(chunks) }),
  });
  const body = Buffer.from(await answer.arrayBuffer());
  response.writeHead(answer.status, {
    'content-type': answer.headers.get('content-type') ?? 'application/octet-stream',
    ...(answer.headers.has('retry-after')
      ? { 'retry-after': answer.headers.get('retry-after') }
      : {}),
  });
  response.end(body);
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

/**
 * The walks.
 *
 * - `picked` — the browser gives no position: "near me" asks for a point, and
 *   the start is a point tapped on the map. To the options, another option,
 *   and one of them opened.
 * - `position` — the browser says where it is, in the middle of the published
 *   city: the start is taken from it, and leaves the browser as a cell.
 * - `infeasible` — a quarter of an hour from one corner of the city to the
 *   opposite one: nothing fits, the planner says how much time to add, and
 *   one tap adds it and asks again.
 */
const RUNS = [
  { name: 'phone-ru', language: 'ru', viewport: { width: 390, height: 844 }, walk: 'picked' },
  { name: 'wide-ru', language: 'ru', viewport: { width: 1280, height: 800 }, walk: 'picked' },
  { name: 'phone-en', language: 'en', viewport: { width: 390, height: 844 }, walk: 'position' },
  { name: 'wide-en', language: 'en', viewport: { width: 1280, height: 800 }, walk: 'infeasible' },
].filter((run) => options.only === undefined || run.name === options.only);

/** @typedef {{ cityId: string, boundary: any, attribution: string }} Town */

/** The middle of the boundary of a city. @param {Town} town @param {0 | 1} axis */
function middleOf(town, axis) {
  const ring = town.boundary.coordinates[0][0];
  return (
    ring.reduce((/** @type {number} */ sum, /** @type {number[]} */ at) => sum + at[axis], 0) /
    ring.length
  );
}

/**
 * A page of the web build with everything a walk needs: its words, what it
 * sent and was answered, what went wrong on it, and a picture of every step.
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
  const context = await browser.newContext({
    viewport: run.viewport,
    locale: run.language,
    ...(run.walk === 'position' ? { geolocation: here, permissions: ['geolocation'] } : {}),
  });
  await context.addCookies([{ name: 'promenade_language', value: run.language, url: origin }]);
  const page = await context.newPage();
  page.setDefaultTimeout(STEP_MS);

  /** Every Route request the page sent, and every answer it got. */
  const sent = [];
  const answers = [];
  const problems = [];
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
  page.on('pageerror', (error) => problems.push(String(error)));
  page.on('console', (message) => {
    // A browser asks every site for an icon of its own accord; the build has none yet.
    if (message.type() !== 'error' || message.location().url.endsWith('/favicon.ico')) return;
    problems.push(`${message.text()} ${message.location().url}`);
  });
  page.on('requestfailed', (request) => problems.push(`not loaded: ${request.url()}`));

  let step = 0;
  const shot = async (/** @type {string} */ name) => {
    if (options.shots === undefined) return;
    mkdirSync(options.shots, { recursive: true });
    step += 1;
    await page.screenshot({ path: join(options.shots, `${run.name}-${step}-${name}.png`) });
  };
  const button = (/** @type {string | RegExp} */ name) => page.getByRole('button', { name });
  /**
   * Holds the page as it stands to WCAG 2.2 level AA, by axe-core (`NFR-27`;
   * ADR-0007, point 6): the rules the components page is held to. The map
   * itself is left out: what stands on it — two stops a few metres apart, one
   * mark over the other — is the map's own to answer for.
   * @param {string} name what the page shows now
   */
  const accessible = async (name) => {
    await page.addScriptTag({ path: require.resolve('axe-core') });
    const violations = await page.evaluate(
      async (tags) =>
        (
          await globalThis.axe.run(
            { exclude: ['[data-testid="map"]'] },
            {
              runOnly: { type: 'tag', values: tags },
              resultTypes: ['violations'],
            },
          )
        ).violations.map(
          (/** @type {any} */ violation) =>
            `${violation.id} (${violation.help}): ${violation.nodes
              .slice(0, 4)
              .map((/** @type {any} */ node) => node.target.join(' '))
              .join(', ')}`,
        ),
      WCAG_22_AA,
    );
    expect(violations.length === 0, `${name} is not accessible: ${violations.join('; ')}`);
  };
  /** Waits until the page has been answered `count` times. @param {number} count */
  const answered = async (count) => {
    const deadline = Date.now() + STEP_MS;
    while (answers.length < count && Date.now() < deadline) await page.waitForTimeout(100);
    expect(answers.length >= count, `the API answered ${answers.length} of ${count} requests`);
  };
  /** Taps the map at a share of its width and of its height. @param {number} across @param {number} down */
  const tapMap = async (across, down) => {
    await page.waitForSelector('[data-map-drawn="true"]');
    const box = await page.getByTestId('map').boundingBox();
    expect(box !== null, 'the map has no place on the page');
    await page.mouse.click(box.x + box.width * across, box.y + box.height * down);
  };
  /** Opens the application at its first section and waits until a Route can be asked for. */
  const openForm = async () => {
    await page.goto(`${origin}/`);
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

  return {
    say,
    accessible,
    here,
    context,
    page,
    sent,
    answers,
    problems,
    shot,
    button,
    answered,
    tapMap,
    openForm,
  };
}

/**
 * From the form to the options on the map, another option, and one opened.
 * @param {Awaited<ReturnType<typeof openPage>>} on
 * @param {(typeof RUNS)[number]} run @param {Town} town @param {string} origin
 */
async function toOptions(on, run, town, origin) {
  const { say, accessible, here, page, sent, answers, shot, button, answered, tapMap, openForm } =
    on;

  // 1. The sections are rendered on the server, each with the bar of the sections; the first
  //    with its heading. Then the form comes alive in the browser.
  for (const path of ['/', '/outing', '/profile']) {
    const response = await fetch(`${origin}${path}`, {
      headers: { cookie: `promenade_language=${run.language}` },
    });
    const html = await response.text();
    expect(response.status === 200, `${path}: status ${response.status}`);
    expect(html.includes('role="tablist"'), `${path}: the server rendered no bar of the sections`);
    for (const tab of ['shell.tab.routes', 'shell.tab.outing', 'shell.tab.profile']) {
      expect(
        html.includes(say(tab)),
        `${path}: the bar rendered by the server lacks "${say(tab)}"`,
      );
    }
    if (path === '/') {
      expect(
        new RegExp(`<h1[^>]*>${say('routes.title')}</h1>`).test(html),
        'the page of the server has no first-level heading of the section',
      );
    }
  }
  const build = await openForm();
  await page.getByRole('tablist', { name: say('shell.navigation') }).waitFor();
  expect(
    (await page.getByRole('tab').allTextContents()).join('|') ===
      [say('shell.tab.routes'), say('shell.tab.outing'), say('shell.tab.profile')].join('|'),
    'the bar of the sections does not hold the three sections',
  );
  await shot('form');
  await accessible('the form of the request');

  if (run.walk === 'picked') {
    // 2. "Near me" with no permission in this browser: the person is asked to pick a point.
    await build.click();
    await page.getByRole('heading', { name: say('request.pick.start') }).waitFor();
    await page.getByText(say('request.noPermission')).waitFor();
    await shot('pick');

    // 3. A point picked on the map: a tap in the middle of what the map shows — the city.
    await tapMap(0.5, 0.5);
    await build.waitFor();
    await page.getByText(say('request.end.picked')).first().waitFor();
    await shot('picked');
  }

  // 4. The request goes off and the options arrive.
  await build.click();
  const choice = page.getByRole('radiogroup', { name: say('options.name') });
  await choice.waitFor();
  const variants = await choice.getByRole('radio').count();
  expect(variants >= 2, `${variants} option, where two or three are expected`);
  expect(sent.length === 1, `${sent.length} requests were sent for the first options`);
  const request = sent[0].body;
  expect(request.cityId === town.cityId, `the request is for "${request.cityId}"`);
  expect(request.optionNumber === 0, 'the first request does not ask for option number 0');
  expect(new URL(sent[0].url).search === '', 'something stands in the address of the request');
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
  await answered(1);
  expect(answers[0].status === 201, `the API answered ${answers[0].status}`);
  const offered = answers[0].body.answer.routes;
  expect(offered.length === variants, 'the options shown are not the options answered');

  // 5. On the map: the stops of the chosen option in order, the walking line of every leg, and
  //    the attribution the map of the city states.
  await page.waitForSelector('[data-map-drawn="true"]');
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
  await shot('options');
  await accessible('the Routes offered');

  // 6. "Another option" asks for the next number.
  await button(new RegExp(say('options.another'))).click();
  await answered(2);
  expect(
    sent[1].body.optionNumber === offered.length,
    `"another option" asked for number ${sent[1].body.optionNumber}, after ${offered.length} shown`,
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

  // 7. An option opened: every stop with its name, its time and why it is here.
  await choice.getByRole('radio').first().click();
  await button(say('options.open')).click();
  const stops = page.getByRole('list', { name: say('options.stops') }).getByRole('listitem');
  await stops.first().waitFor();
  expect(
    (await stops.count()) === chosen.route.stops.length,
    `${await stops.count()} stops are listed, the option has ${chosen.route.stops.length}`,
  );
  await shot('opened');
  await accessible('an option opened');

  // 8. Back to the options, and back to the form.
  await button(say('options.back')).click();
  await choice.waitFor();
  await button(say('options.back')).click();
  await build.waitFor();

  return `${variants} options from a ${run.walk === 'picked' ? 'point picked on the map' : 'position sent as its cell'}; another option: ${more}; ${chosen.route.stops.length} stops opened`;
}

/**
 * A request nothing fits, and the one tap that relaxes it.
 * @param {Awaited<ReturnType<typeof openPage>>} on @param {Town} town
 */
async function toRelaxation(on, town) {
  const { say, accessible, page, sent, answers, shot, button, answered, tapMap, openForm } = on;
  const build = await openForm();

  // 1. Where: the published city, chosen from the list.
  await button(new RegExp(say('request.where.nearMe'))).click();
  const cities = page.getByRole('dialog', { name: say('request.where') });
  await shot('where');
  await accessible('the choice of where');
  await cities.getByRole('radio', { name: town.cityId, exact: true }).click();

  // 2. The start near one corner of the city, the finish near the opposite one.
  await build.click();
  await page.getByRole('heading', { name: say('request.pick.start') }).waitFor();
  await tapMap(0.12, 0.84);
  await build.waitFor();
  await button(new RegExp(say('request.ends'))).click();
  const ends = page.getByRole('dialog', { name: say('request.ends.title') });
  await shot('ends');
  await ends
    .getByRole('radiogroup', { name: say('request.finish') })
    .getByRole('radio', { name: say('request.end.pick') })
    .click();
  await page.getByRole('heading', { name: say('request.pick.finish') }).waitFor();
  await tapMap(0.88, 0.16);
  await build.waitFor();

  // 3. A quarter of an hour: the shortest Outing the form takes.
  for (let step = 0; step < 11; step += 1) await button(say('request.duration.less')).click();
  await page.getByText(say('request.duration.minutes', { minutes: 15 }), { exact: true }).waitFor();
  await shot('form');

  // 4. Nothing fits: the message of the reason, and how much time to add.
  await build.click();
  await answered(1);
  const answer = answers[0].body.answer;
  expect(
    answer.outcome === 'infeasible',
    `the walk expects a request nothing fits, and was answered "${answer.outcome}"`,
  );
  await page.getByRole('heading', { name: say(`options.infeasible.${answer.reason}`) }).waitFor();
  await page.getByText(say(`planning.infeasible.${answer.reason}`)).waitFor();
  const first = answer.relaxations[0];
  expect(
    first?.relax === 'time-budget',
    `the first way out is "${first?.relax}", where more time is expected`,
  );
  await shot('nothing-fits');
  await accessible('the state in which nothing fits');

  // 5. One tap: the request is changed by exactly that, and sent again.
  const minutes = Math.ceil(first.addSeconds / 60);
  await button(new RegExp(`^${say('planning.relax.time-budget', { minutes })}`)).click();
  await answered(2);
  expect(
    JSON.stringify(sent[1].body) ===
      JSON.stringify({
        ...sent[0].body,
        durationSeconds: sent[0].body.durationSeconds + first.addSeconds,
      }),
    'the relaxed request differs from the first by more than the time added',
  );
  const after = answers[1].body.answer.outcome;
  expect(answers[1].status === 201, `the API answered ${answers[1].status}`);
  await page.waitForTimeout(300);
  await shot('relaxed');

  return `${answer.reason}; "${say('planning.relax.time-budget', { minutes })}" tapped; then: ${after}`;
}

/**
 * @param {import('playwright').Browser} browser @param {string} origin
 * @param {(typeof RUNS)[number]} run @param {Town} town
 */
async function walk(browser, origin, run, town) {
  const on = await openPage(browser, origin, run, town);
  try {
    const said =
      run.walk === 'infeasible'
        ? await toRelaxation(on, town)
        : await toOptions(on, run, town, origin);
    expect(on.problems.length === 0, `the page reported errors: ${on.problems.join('; ')}`);
    console.log(`ok    ${run.name}: ${said}`);
  } catch (error) {
    failures.push(run.name);
    await on.shot('failed').catch(() => undefined);
    const refused = on.answers.find((answer) => answer.status === 429);
    console.error(
      refused === undefined
        ? `FAIL  ${run.name}: ${error instanceof Error ? error.message : String(error)}`
        : `FAIL  ${run.name}: the API is at its limit of Route requests for this address; it takes them again in ${refused.body?.error?.retryAfterSeconds} s`,
    );
    for (const problem of on.problems) console.error(`      the page: ${problem}`);
    for (const [index, { body }] of on.sent.entries()) {
      console.error(`      request ${index + 1}: ${JSON.stringify(body)}`);
      console.error(
        `      answer ${index + 1}: ${JSON.stringify(on.answers[index]).slice(0, 300)}`,
      );
    }
  } finally {
    await on.context.close();
  }
}

// ── Run ─────────────────────────────────────────────────────────────────────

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

const { server, origin } = await serveWebBuild();
const browser = await chromium.launch({
  channel: process.env['CHROME_CHANNEL'] ?? 'chrome',
  headless: true,
  // A machine without a graphics card draws the map in software.
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
try {
  console.log(`The web build of ${exported} at ${origin}, the API at ${api}`);
  for (const run of RUNS) await walk(browser, origin, run, town);
} finally {
  await browser.close();
  await new Promise((done) => server.close(() => done(undefined)));
}

if (failures.length > 0) {
  console.error(`${failures.length} of ${RUNS.length} walks failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log(`${RUNS.length} walks, each from the form to what the planner answered`);
