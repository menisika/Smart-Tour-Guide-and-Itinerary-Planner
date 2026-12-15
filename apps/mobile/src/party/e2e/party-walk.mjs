// The Party end to end (S1.11-01; the "Done when" of S1.10-04 on the web
// build): against a running environment that publishes the fixed town and
// serves the web build of its own image, an Organizer — a Guest of the
// Authentication emulator — creates an Outing with a Party; three
// Participants open the Invitation in browsers that have never been here and
// answer it with no account, in two languages; the Organizer has the options
// planned for every member, each telling what is in it for whom and keeping
// every Dealbreaker, and offers them; the Participants vote in their
// browsers; the Organizer saves the option in their collection, as any
// offered option is saved, and chooses it; every browser then reads the
// choice. Each page is held to WCAG 2.2 level AA by axe-core.
//
//   PROMENADE_API=http://localhost:8580 PROMENADE_FIREBASE_AUTH_PORT=9599 \
//     node apps/mobile/src/party/e2e/party-walk.mjs [--shots <folder>]
//
// The Organizer's own screens are walked in the browser tests of
// `party.browser.test.tsx`; here the Organizer acts through the API, with the
// token their device would send. It writes — Guests, Outings, answers — so it
// refuses an API that publishes any city but the fixed town.
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { chromium } from 'playwright';

import { fixedTownId, refuseUnlessFixedTown } from '../../../../../scripts/fixed-town.mjs';

const require = createRequire(import.meta.url);
const { translate } = await import('@promenade/i18n');
const { values: options } = parseArgs({ options: { shots: { type: 'string' } } });
const api = (process.env['PROMENADE_API'] ?? 'http://127.0.0.1:8080').replace(/\/+$/, '');
const auth = `127.0.0.1:${process.env['PROMENADE_FIREBASE_AUTH_PORT'] ?? '9099'}`;
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const CLIENT = { 'x-promenade-client': 'web/1.0.0', 'content-type': 'application/json' };
const axeSource = require('fs').readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
if (options.shots !== undefined) mkdirSync(options.shots, { recursive: true });

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

async function call(method, path, body, token) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { ...CLIENT, ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = await response.json();
  expect(response.ok, `${method} ${path} answered ${response.status}: ${JSON.stringify(json)}`);
  return json;
}

async function shoot(page, name) {
  if (options.shots !== undefined)
    await page.screenshot({ path: join(options.shots, `${name}.png`) });
}

async function accessible(page, name) {
  await page.addScriptTag({ content: axeSource });
  const found = await page.evaluate(
    (tags) =>
      globalThis.axe
        .run(globalThis.document.body, {
          runOnly: { type: 'tag', values: tags },
          resultTypes: ['violations'],
        })
        .then((result) => result.violations.map((one) => `${one.id}: ${one.nodes.length}`)),
    WCAG_22_AA,
  );
  expect(found.length === 0, `${name} breaks WCAG 2.2 AA: ${found.join('; ')}`);
}

await refuseUnlessFixedTown(api, 'Guests, Outings and answers', 'web/1.0.0');
const cityId = fixedTownId();
const { cities } = await call('GET', '/api/cities');
const town = cities.find((city) => city.cityId === cityId);
const ring = town.boundary.coordinates[0][0];
const middle = {
  longitude: ring.reduce((sum, point) => sum + point[0], 0) / ring.length,
  latitude: ring.reduce((sum, point) => sum + point[1], 0) / ring.length,
};
// The meeting point: the Place of the town nearest its middle, as the Organizer would pick it.
const { places: near } = await call('POST', `/api/cities/${cityId}/places/near`, {
  point: middle,
  radiusMeters: 2000,
  limit: 1,
});
const meeting = near[0]?.location ?? middle;

// The Organizer: a Guest, as the application makes one before it creates the Outing.
const signedUp = await (
  await fetch(`http://${auth}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=emulator`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true }),
  })
).json();
const organizer = signedUp.idToken;
// Ten in the morning of tomorrow by the town's clock (UTC+3): a time with Places open.
const tomorrowMorning = (Math.floor(Date.now() / 86_400_000) + 1) * 86_400 + 7 * 3600;
const created = await call(
  'POST',
  '/api/outings',
  {
    outing: {
      cityId,
      startAt: tomorrowMorning,
      durationSeconds: 3 * 3600,
      meetingPoint: { longitude: meeting.longitude, latitude: meeting.latitude },
      meetingPointName: null,
      mode: 'guided',
      travelMode: 'foot',
    },
    organizer: {
      name: 'Dima',
      language: 'en',
      likedThemes: ['history'],
      dealbreakers: [],
      pace: 'normal',
      wish: null,
    },
  },
  organizer,
);
const token = created.party.invitationToken;
const outingId = created.party.outingId;
console.log(`ok    The Organizer created the Outing; its Invitation is /i/${token}.`);

// The page as the server writes it for a messenger: who invites, with no account.
const html = await (
  await fetch(`${api}/i/${token}`, { headers: { 'accept-language': 'en' } })
).text();
expect(
  html.includes('Dima invites you for a walk'),
  'The page the server writes names who invites.',
);
expect(html.includes('og:description'), 'The page the server writes has its link-preview tags.');
console.log('ok    The server writes the Invitation page with its link-preview tags.');

const browser = await chromium.launch({ channel: process.env['CHROME_CHANNEL'] ?? 'chrome' });
const participants = [
  { name: 'Anya', locale: 'ru', likes: ['architecture'], dealbreakers: ['no-alcohol'] },
  { name: 'Olya', locale: 'en', likes: ['nature'], dealbreakers: [] },
  { name: 'Pavel', locale: 'en', likes: [], dealbreakers: ['no-paid-entry'] },
];
const pages = [];
try {
  for (const [index, person] of participants.entries()) {
    const context = await browser.newContext({
      locale: person.locale,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    const say = (key) => translate(person.locale, key);
    page.on('pageerror', (error) => {
      throw error;
    });
    await page.goto(`${api}/i/${token}`);
    await page.getByRole('textbox', { name: say('party.answer.name') }).fill(person.name);
    for (const theme of person.likes)
      await page.getByRole('button', { name: say(`theme.${theme}`) }).click();
    for (const dealbreaker of person.dealbreakers) {
      await page.getByRole('switch', { name: say(`dealbreaker.${dealbreaker}`) }).click();
    }
    await accessible(page, `${person.name}'s answer form`);
    await shoot(page, `${index + 1}-${person.name}-answer`);
    await page.getByRole('button', { name: say('party.answer.send') }).click();
    await page.getByText(say('party.answered'), { exact: true }).waitFor();
    await accessible(page, `${person.name}'s answer received`);
    await shoot(page, `${index + 1}-${person.name}-answered`);
    // No account: the browser holds no Guest, only its member token.
    const kept = await page.evaluate(() => Object.keys(localStorage));
    expect(!kept.includes('promenade.guest'), `${person.name}'s browser made a Guest.`);
    pages.push({ page, person, say });
  }
  console.log('ok    Three Participants answered in browsers with no account, in two languages.');

  // The Organizer has the options planned for every member, and offers them.
  const planned = await call('POST', `/api/outings/${outingId}/options`, undefined, organizer);
  expect(
    planned.options.response.answer.outcome === 'options',
    'The town has Routes for the Party.',
  );
  expect(planned.options.request.members.length === 4, 'Every member who answered is planned for.');
  const places = new Map(planned.options.response.places.map((place) => [place.placeId, place]));
  for (const option of planned.options.options) {
    expect(option.shares.length === 4, 'Each option tells what it gives each member.');
  }
  for (const offered of planned.options.response.answer.routes) {
    for (const stop of offered.route.stops) {
      const candidate = offered.travel.problem.candidates.find(
        (one) => one.placeId === stop.placeId,
      );
      if (stop.type !== 'place' || candidate === undefined) continue;
      expect(
        !candidate.flags.alcohol && !candidate.flags.paidEntry,
        `${stop.placeId} breaks a Dealbreaker.`,
      );
      expect(places.has(stop.placeId), 'Every stop is a Place of the answer.');
    }
  }
  await call(
    'POST',
    `/api/outings/${outingId}/offer`,
    { requestId: planned.options.requestId },
    organizer,
  );
  console.log(
    'ok    The options keep every Dealbreaker and tell what is in each for whom; offered.',
  );

  for (const [index, { page, person, say }] of pages.entries()) {
    await page.reload();
    await page.getByRole('heading', { name: say('party.vote.title') }).waitFor();
    await accessible(page, `${person.name}'s vote`);
    await page
      .getByRole('button', { name: new RegExp(`^${say('party.vote.for')}`) })
      .first()
      .click();
    await page
      .getByRole('button', { name: new RegExp(`^${say('party.vote.for')}`), pressed: true })
      .first()
      .waitFor();
    await shoot(page, `${index + 4}-${person.name}-voted`);
  }
  const tallied = await call('GET', `/api/invitations/${token}`, undefined, organizer);
  expect(
    tallied.options.options[0].votesFor === 3,
    'Three votes for the first option are counted.',
  );
  console.log('ok    The members voted in their browsers; the tally holds three votes for.');

  // The Organizer saves the option in their collection as any offered option is saved, and chooses it.
  const routeId = randomUUID();
  const versionId = randomUUID();
  await call(
    'POST',
    '/api/routes/actions',
    {
      type: 'route.version-created',
      version: 1,
      payload: {
        routeId,
        versionId,
        parentVersionId: null,
        createdAt: Math.floor(Date.now() / 1000),
        requestId: planned.options.requestId,
        optionNumber: 0,
      },
    },
    organizer,
  );
  const agreed = await call(
    'POST',
    `/api/outings/${outingId}/choice`,
    { requestId: planned.options.requestId, optionNumber: 0, routeId, versionId },
    organizer,
  );
  expect(agreed.state === 'agreed', 'The Party agreed.');
  const saved = await call('GET', '/api/routes', undefined, organizer);
  expect(
    saved.routes.some((route) => route.routeId === routeId),
    'The Outing is a saved Route of the Organizer.',
  );
  for (const [index, { page, person, say }] of pages.entries()) {
    await page.reload();
    await page.getByText(say('party.chosen'), { exact: true }).waitFor();
    await accessible(page, `${person.name}'s choice`);
    await shoot(page, `${index + 7}-${person.name}-chosen`);
  }
  console.log(
    "ok    The Organizer's choice became the Outing: a saved Route; every browser reads it.",
  );
} finally {
  await browser.close();
}
