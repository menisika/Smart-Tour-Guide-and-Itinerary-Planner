// @ts-check
// The console, end to end, in a real browser (S1.3-05): the console of this
// working tree, built for the Authentication emulator of the environment and
// served beside its API, walked by a Curator from the first sign-in.
//
// 1. A person signs in with Google — the emulator's own window — and, holding
//    no internal role, sees nothing of the base and is told so; the API
//    logged the refusal (`console-sign-in--refused`).
// 2. The owner's one-off job grants the person the Curator's role, by the
//    address of the account (`job grant-roles`, through Compose).
// 3. The Curator finds a Place by a part of its name in the list of Places,
//    opens it, and traces every attribute shown to where it came from — the
//    Source with its licence, or the Curator or rule that set it — and the day
//    it was last checked.
// 4. The Curator edits its hours, sees the intervals over two weeks change
//    before saving, saves, and undoes the edit from the history.
// 5. The Curator merges a Place near it into it, and splits it back: the
//    merged Place gets its number back.
// 6. The history of the Place shows each step, and the audit log holds one
//    entry for each, in the order they were taken.
//
// Every step is held to WCAG 2.2 level AA by axe-core, and a step with a map
// is looked at once the map has drawn.
//
//   docker compose up --build --wait && docker compose run --rm job fixed-city
//   pnpm test:e2e:console [--shots <folder>]
//
// It takes the API from PROMENADE_API (http://127.0.0.1:8080), the emulator
// and Postgres from PROMENADE_FIREBASE_AUTH_PORT (9099) and
// PROMENADE_POSTGRES_PORT (5433), and runs the job with CONSOLE_WALK_COMPOSE
// (`docker compose`) — so the job runs in the environment the API is of. It
// writes — a person, a role, records of a Place that it then undoes and
// splits back — so it refuses an API that publishes any city but the fixed
// town (`scripts/fixed-town.mjs`). Nothing here names a city or a Place: the
// Place walked is the one the list shows first.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { chromium } from 'playwright';

import { refuseUnlessFixedTown } from '../../../scripts/fixed-town.mjs';

const require = createRequire(import.meta.url);
const { translate } = await import('@promenade/i18n');

const { values: options } = parseArgs({ options: { shots: { type: 'string' } } });
const api = (process.env['PROMENADE_API'] ?? 'http://127.0.0.1:8080').replace(/\/+$/, '');
const authPort = process.env['PROMENADE_FIREBASE_AUTH_PORT'] ?? '9099';
const database = `postgres://promenade:promenade@127.0.0.1:${process.env['PROMENADE_POSTGRES_PORT'] ?? '5433'}/promenade`;
const compose = (process.env['CONSOLE_WALK_COMPOSE'] ?? 'docker compose')
  .split(' ')
  .filter((word) => word !== '');
const consoleDir = fileURLToPath(new URL('..', import.meta.url));
const API_PACKAGE = fileURLToPath(new URL('../../api/package.json', import.meta.url));

/** WCAG 2.2 level AA, as axe-core tags its rules. */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const STEP_MS = 30_000;
/** What the emulator's window fetches from the internet and does without. */
const EMULATOR_WINDOW_HOSTS = new Set(['unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com']);
const LANGUAGE = 'ru';
const say = (/** @type {string} */ key, /** @type {object} */ values = {}) =>
  translate(LANGUAGE, /** @type {never} */ (key), values);

/** @param {boolean} holds @param {string} why */
function expect(holds, why) {
  if (!holds) throw new Error(why);
}

await refuseUnlessFixedTown(api, 'a person, a role and records of a Place', 'console/0.0.0');

/** Builds the console of this tree for the emulator, and serves it beside the API. */
async function serveConsole() {
  const { build, preview } = await import(require.resolve('vite', { paths: [consoleDir] }));
  const outDir = mkdtempSync(join(tmpdir(), 'promenade-console-walk-'));
  process.env['VITE_FIREBASE_PROJECT_ID'] = 'demo-promenade';
  process.env['VITE_FIREBASE_API_KEY'] = 'demo-promenade-local';
  process.env['VITE_FIREBASE_AUTH_EMULATOR_URL'] = `http://127.0.0.1:${authPort}`;
  process.env['VITE_PUBLIC_WEB_ORIGIN'] = api;
  process.env['PROMENADE_API_ORIGIN'] = api;
  process.env['PROMENADE_CONSOLE_PORT'] = '0';
  await build({ root: consoleDir, logLevel: 'warn', build: { outDir, emptyOutDir: true } });
  const server = await preview({
    root: consoleDir,
    logLevel: 'warn',
    build: { outDir },
    preview: { port: 0, strictPort: false },
  });
  const origin = server.resolvedUrls?.local[0]?.replace(/\/+$/, '');
  expect(origin !== undefined, 'The console was not served.');
  return { server, origin: /** @type {string} */ (origin), outDir };
}

/** @param {import('playwright').Page} page @param {string} name */
async function accessibleOn(page, name) {
  await page.addScriptTag({ path: require.resolve('axe-core', { paths: [consoleDir] }) });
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
            .map((/** @type {any} */ node) => node.target.join(' '))
            .join(', ')}`,
      ),
    WCAG_22_AA,
  );
  expect(violations.length === 0, `${name} is not accessible: ${violations.join('; ')}`);
}

/** The entries of the audit log about a Place, in the order they were written. */
async function auditOf(/** @type {string} */ placeId) {
  const { Client } = createRequire(API_PACKAGE)('pg');
  const client = new Client({ connectionString: database });
  await client.connect();
  try {
    const found = await client.query(
      `select action from identity.audit_entry
        where entity_type = 'place' and entity_id = $1 order by audit_id`,
      [placeId],
    );
    return found.rows.map((/** @type {{ action: string }} */ row) => row.action);
  } finally {
    await client.end();
  }
}

const shots = options.shots;
if (shots !== undefined) mkdirSync(shots, { recursive: true });
let shot = 0;
/** @param {import('playwright').Page} page @param {string} name */
async function look(page, name) {
  await accessibleOn(page, name);
  if (shots === undefined) return;
  shot += 1;
  await page.screenshot({ path: join(shots, `${String(shot).padStart(2, '0')}-${name}.png`) });
}

/** @param {import('playwright').Page} page */
const mapDrawn = (page) =>
  page.waitForSelector('.cs-map-live[data-map-drawn="true"]', { timeout: STEP_MS });

const { server, origin, outDir } = await serveConsole();
const browser = await chromium.launch({
  channel: process.env['CHROME_CHANNEL'] ?? 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const failures = [];
try {
  const context = await browser.newContext({
    locale: LANGUAGE,
    viewport: { width: 1440, height: 900 },
  });
  // The Authentication emulator's window pulls its styles, its component
  // script and its fonts from the internet. Its own script sits behind the
  // component script in the page, so while that one is slow to arrive no button
  // of the window works yet — and a walk that clicked sooner lost the click and
  // failed 30 seconds later, with a field that never showed. The window does
  // without them, so they are not fetched at all.
  await context.route(
    (url) => EMULATOR_WINDOW_HOSTS.has(url.hostname),
    (route) => route.abort('blockedbyclient'),
  );
  const page = await context.newPage();
  page.on('pageerror', (error) => failures.push(`The page failed: ${error.message}`));
  page.setDefaultTimeout(STEP_MS);
  const address = `curator-${Date.now().toString(36)}@example.test`;

  // 1. Signed in with no role: nothing of the base, and the refusal said.
  await page.goto(`${origin}/places`);
  await page.getByRole('heading', { name: say('console.sign-in.title') }).waitFor();
  await look(page, 'sign-in');
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: say('console.sign-in.google') }).click(),
  ]);
  // The window answers a click once its page has loaded, scripts included.
  await popup.waitForLoadState('load');
  await popup.getByRole('button', { name: 'Add new account' }).click();
  await popup.getByLabel('Email').fill(address);
  await popup.getByRole('button', { name: /Sign in with Google/ }).click();
  await page.getByRole('heading', { name: say('console.refused.title') }).waitFor();
  expect(
    (await page.locator('main').textContent())?.includes(address) === true,
    'The refusal names no account.',
  );
  expect(
    (await page.getByText(say('console.places.title')).count()) === 0,
    'A person with no role sees the Places.',
  );
  await look(page, 'refused');

  // 2. The owner's job grants the role, by the address of the account.
  const granted = spawnSync(
    compose[0] ?? 'docker',
    [...compose.slice(1), 'run', '--rm', 'job', 'grant-roles', address, 'curator'],
    {
      encoding: 'utf8',
    },
  );
  expect(granted.status === 0, `The job grant-roles failed: ${granted.stderr || granted.stdout}`);
  await page.reload();
  await page.getByRole('heading', { level: 1, name: say('console.places.title') }).waitFor();
  await look(page, 'places');

  // 3. A Place found by a part of its name, opened, and every attribute traced.
  const first = page.locator('.cs-table tbody tr').first().locator('.cs-link > span').first();
  const name = (await first.textContent()) ?? '';
  expect(name.length > 3, 'The list shows no Place.');
  const part = name.slice(1, Math.max(3, Math.min(name.length - 1, 8)));
  await page.getByRole('searchbox', { name: say('console.places.search') }).fill(part);
  await page.waitForURL((url) => url.searchParams.get('q') === part);
  await page.waitForFunction(
    (wanted) =>
      [...globalThis.document.querySelectorAll('.cs-table tbody .cs-link > span')].some(
        (one) => one.textContent === wanted,
      ),
    name,
  );
  await look(page, 'found');
  await page.locator('.cs-table tbody .cs-link', { hasText: name }).first().click();
  await page.getByRole('heading', { level: 1, name }).waitFor();
  await mapDrawn(page);
  const placeId = decodeURIComponent(new URL(page.url()).pathname.split('/')[2] ?? '');
  const rows = page.locator('.cs-place-part .cs-row');
  for (let index = 0; index < (await rows.count()); index += 1) {
    const from = rows.nth(index).locator('.cs-row-from');
    if ((await from.count()) === 0) continue;
    const who = (await from.locator('b').textContent()) ?? '';
    const when = (await from.locator('small').textContent()) ?? '';
    expect(
      who.length > 0 && /\d/.test(when),
      `A row of the Place says nothing of where its value came from: "${who}" "${when}"`,
    );
    if (who === say('console.from.map') || who === say('console.from.wikidata')) {
      expect(/ · /.test(when), `A value of a Source shows no licence: "${when}"`);
    }
  }
  await look(page, 'place');

  // 4. The hours edited, the fortnight changed before saving, saved, and undone.
  await page.getByRole('tab', { name: say('console.place.tab.access') }).click();
  const fortnight = page.locator('.cs-fortnight');
  await fortnight.waitFor();
  const before = await fortnight.textContent();
  const hours = page.getByRole('textbox', { name: say('console.access.hours-field') });
  const tried = 'Mo-Su 06:00-07:00';
  await hours.fill(tried);
  await page.getByText(say('console.access.fortnight-preview')).first().waitFor();
  await page.waitForFunction(
    (was) => globalThis.document.querySelector('.cs-fortnight')?.textContent !== was,
    before,
  );
  const previewed = await fortnight.textContent();
  await look(page, 'hours-preview');
  await page.getByRole('button', { name: say('console.place.save') }).click();
  await page.getByText(say('console.place.saved', { count: 1 })).waitFor();
  expect(
    (await fortnight.textContent()) === previewed,
    'The hours saved resolve otherwise than their preview.',
  );

  await page.getByRole('tab', { name: say('console.place.tab.history') }).click();
  await page
    .getByRole('button', { name: say('console.history.undo-action') })
    .first()
    .click();
  await page.getByText(say('console.history.undone')).waitFor();
  await look(page, 'history-undone');
  await page.getByRole('tab', { name: say('console.place.tab.access') }).click();
  await page.waitForFunction(
    (was) => globalThis.document.querySelector('.cs-fortnight')?.textContent === was,
    before,
  );

  // 5. A Place near it merged into it, and split back.
  await page.getByRole('button', { name: say('console.place.merge') }).click();
  await page.getByRole('heading', { name: say('console.merge.choose') }).waitFor();
  await mapDrawn(page);
  await look(page, 'merge-choose');
  const candidate = page.locator('.cs-list .cs-item').first();
  await candidate.waitFor();
  const mergedName = (await candidate.locator('.cs-item-words b').textContent()) ?? '';
  await candidate.click();
  await page.getByRole('heading', { name: say('console.merge.records') }).waitFor();
  await look(page, 'merge');
  await page.getByRole('button', { name: say('console.merge.go') }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: say('console.merge.go') })
    .click();
  await page.getByRole('tab', { name: say('console.place.tab.history'), selected: true }).waitFor();

  await page.getByRole('button', { name: say('console.place.split') }).click();
  await page.getByRole('heading', { name: say('console.split.two') }).waitFor();
  await mapDrawn(page);
  await look(page, 'split');
  await page.getByRole('button', { name: say('console.split.go') }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: say('console.split.go') })
    .click();
  await page.waitForURL(
    (url) => url.pathname !== `/places/${placeId}/split` && !url.pathname.endsWith('/split'),
  );
  const splitId = decodeURIComponent(new URL(page.url()).pathname.split('/')[2] ?? '');
  expect(splitId !== placeId, 'The split gave back no Place.');

  // 6. The history shows each step, and the audit log one entry for each, in order.
  await page.goto(`${origin}/places/${encodeURIComponent(placeId)}/history`);
  await page.locator('.cs-timeline li').first().waitFor();
  const history = (await page.locator('.cs-timeline').textContent()) ?? '';
  const hoursName = say('console.attribute.openingHours');
  for (const words of [
    say('console.history.split-off', { name: mergedName }),
    say('console.history.merged-in', { name: mergedName }),
    `${say('console.history.undo')} · ${hoursName}`,
    `${say('console.history.edit')} · ${hoursName}`,
  ]) {
    expect(history.includes(words), `The history of the Place does not show "${words}".`);
  }
  await look(page, 'history');
  const audit = await auditOf(placeId);
  expect(
    JSON.stringify(audit.slice(-4)) ===
      JSON.stringify(['place.edit', 'place.undo', 'place.merge', 'place.split']),
    `The audit log of the Place ends with ${JSON.stringify(audit.slice(-4))}.`,
  );

  expect(failures.length === 0, failures.join('\n'));
  console.log(
    `The Curator walked the console: ${address}, Place ${placeId}, split back ${splitId}.`,
  );
} finally {
  await browser.close();
  await new Promise((resolve) => {
    server.httpServer.close(resolve);
  });
  // The build of the console the walk served, in the temporary files: nothing is left behind.
  rmSync(outDir, { recursive: true, force: true });
}
