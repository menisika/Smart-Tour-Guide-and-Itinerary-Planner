/// <reference types="vite/client" />
import type { PartyView } from '@promenade/contracts';
import { supportedLocales, type Locale } from '@promenade/i18n';
import axe from 'axe-core';
import { createRoot, type Root } from 'react-dom/client';
import { View } from 'react-native';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';

import { LocaleProvider } from '../i18n/LocaleProvider';
import type { MapViewProps } from '../map';
import type { RouteCollection } from '../routes/collection';
import { fontNames } from '../ui/theme/fonts';
import { ThemeProvider } from '../ui/theme/theme';
import type { Scheme } from '../ui/tokens.generated';
import { InvitationScreen } from './InvitationScreen';
import { PartyCreateScreen } from './PartyCreateScreen';
import type { PartyApi } from '../api/party';
import type { PartyOption, RouteRequest } from '@promenade/contracts';
import {
  classicRoute,
  inTown,
  otherRoute,
  response,
  START_AT,
  TOWN_TIME_ZONE,
  town,
  planningDouble,
} from '../routes/request/testing/answers';

/**
 * The Party's screens in a real browser (`NFR-27`; S1.11-01): every state of
 * the Invitation — the answer form, the answer given, the Organizer waiting
 * for answers, the options planned and late, the vote of a member and of the
 * Organizer, the choice, the Outing, nothing fitting — and creating an
 * Outing, held to WCAG 2.2 level AA by axe-core in both languages, light and
 * dark, on a phone and on a desk, with no horizontal scroll at 390 pixels.
 * The map is the map's own suite; here it stands as a box.
 */
vi.mock('../map', () => ({
  creditReach: () => 0,
  MapView: (props: MapViewProps) => (
    <div role="img" aria-label={props.accessibilityLabel} style={{ flex: 1 }} />
  ),
}));

// ── The Party at each state ────────────────────────────────────────────────

/** Members of a Party of four: the Organizer and three Participants, two languages. */
const MEMBER_IDS = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  '44444444-4444-4444-8444-444444444444',
] as const;
const [ORGANIZER, ANYA, OLYA, PAVEL] = MEMBER_IDS;

const TOKEN = 'k7m2SaturdayInvitationToken_0123456789ABCDE';

const request: RouteRequest = {
  cityId: town.cityId,
  travelMode: 'foot',
  members: MEMBER_IDS.map((memberId) => ({
    memberId,
    interests: [],
    dealbreakers: [],
    pace: 'normal',
  })),
  start: { kind: 'point', latitude: inTown[1], longitude: inTown[0] },
  finish: { kind: 'point', latitude: inTown[1], longitude: inTown[0] },
  when: { kind: 'at', startAt: START_AT },
  durationSeconds: 3 * 3600,
  goInside: true,
  unusualPercent: 50,
  excludeUnknownHours: false,
  pinnedPlaceIds: [],
  requestedKindIds: [],
  break: 'auto',
  optionNumber: 0,
};

const optionsResponse = response({
  outcome: 'options',
  routes: [classicRoute(0), otherRoute(1, 'unusual'), otherRoute(2, 'relaxed')],
});

const sharesOf = (optionNumber: number): PartyOption => ({
  optionNumber,
  votesFor: optionNumber === 0 ? 3 : 1,
  votesAgainst: optionNumber === 2 ? 2 : 0,
  shares: [
    {
      memberId: ORGANIZER,
      satisfaction: 1000,
      themes: [{ themeId: 'history', stops: 2 }],
      missing: ['food'],
      least: false,
      dealbreakers: [],
    },
    {
      memberId: ANYA,
      satisfaction: 3000,
      themes: [{ themeId: 'architecture', stops: 3 }],
      missing: [],
      least: false,
      dealbreakers: [],
    },
    {
      memberId: OLYA,
      satisfaction: 0,
      themes: [],
      missing: ['nature'],
      least: true,
      dealbreakers: ['no-alcohol'],
    },
    {
      memberId: PAVEL,
      satisfaction: 0,
      themes: [],
      missing: [],
      least: false,
      dealbreakers: ['no-paid-entry'],
    },
  ],
});

/** A Party at Gathering, as the Organizer reads it: four members answered, nothing planned yet. */
const gathering: PartyView = {
  outingId: '99999999-9999-4999-8999-999999999999',
  invitationToken: TOKEN,
  state: 'gathering',
  outing: {
    cityId: town.cityId,
    startAt: START_AT,
    durationSeconds: 3 * 3600,
    meetingPoint: { latitude: inTown[1], longitude: inTown[0] },
    meetingPointName: null,
    mode: 'guided',
    travelMode: 'foot',
    timeZone: TOWN_TIME_ZONE,
  },
  organizerName: 'Дима',
  members: [
    { memberId: ORGANIZER, name: 'Дима', role: 'organizer', language: 'ru', answered: true },
    { memberId: ANYA, name: 'Аня', role: 'participant', language: 'ru', answered: true },
    { memberId: OLYA, name: 'Olya', role: 'participant', language: 'en', answered: true },
    {
      memberId: PAVEL,
      name: 'Константинопольский',
      role: 'participant',
      language: 'ru',
      answered: true,
    },
  ],
  viewer: 'organizer',
  you: {
    memberId: ORGANIZER,
    answer: {
      name: 'Дима',
      language: 'ru',
      likedThemes: ['history', 'food'],
      dealbreakers: [],
      pace: 'normal',
      wish: null,
    },
    votes: [],
  },
  options: null,
  choice: null,
};

/** The same Party as a visitor with the link reads it. */
const visited: PartyView = { ...gathering, viewer: 'visitor', you: null };

/** As a Participant who answered reads it. */
const answered: PartyView = {
  ...gathering,
  viewer: 'member',
  you: {
    memberId: ANYA,
    answer: {
      name: 'Аня',
      language: 'ru',
      likedThemes: ['architecture'],
      dealbreakers: ['no-stairs'],
      pace: 'relaxed',
      wish: 'Закончить кофе',
    },
    votes: [],
  },
};

const plannedOptions = {
  requestId: optionsResponse.requestId,
  plannedAt: START_AT - 3600,
  offered: false,
  late: false,
  response: optionsResponse,
  request,
  options: [sharesOf(0), sharesOf(1), sharesOf(2)],
};

/** The options planned, as the Organizer looks at them before offering (`party-options`). */
const planned: PartyView = { ...gathering, options: plannedOptions };
/** The same, with an answer that came after (`party-options`, `late`). */
const late: PartyView = { ...gathering, options: { ...plannedOptions, late: true } };

/** The options offered: a Participant votes (`party-vote`). */
const voting: PartyView = {
  ...answered,
  state: 'deciding',
  options: { ...plannedOptions, offered: true, request: null },
  you:
    answered.you === null ? null : { ...answered.you, votes: [{ optionNumber: 0, side: 'for' }] },
};
/** The Organizer's view of the vote (`party-vote`, `organizer`). */
const choosing: PartyView = {
  ...gathering,
  state: 'deciding',
  options: { ...plannedOptions, offered: true },
};
/** The Party agreed (`party-vote`, `chosen`). */
const agreed: PartyView = {
  ...voting,
  state: 'agreed',
  choice: {
    requestId: optionsResponse.requestId,
    optionNumber: 0,
    routeId: '55555555-5555-4555-8555-555555555555',
    versionId: '66666666-6666-4666-8666-666666666666',
    chosenAt: START_AT - 1800,
  },
};
/** The Organizer's Outing once agreed (`party-outing`). */
const outing: PartyView = { ...choosing, state: 'agreed', choice: agreed.choice };

/** Nothing fits everyone: a Dealbreaker blocks (`PTY-9`). */
const nothingFits: PartyView = {
  ...gathering,
  options: {
    ...plannedOptions,
    response: response({
      outcome: 'infeasible',
      reason: 'nothing-fits',
      relaxations: [
        { relax: 'dealbreaker', dealbreaker: 'no-alcohol' },
        { relax: 'time-budget', addSeconds: 1200 },
      ],
    }),
    options: [],
  },
};

/** A Party API that answers every read with `party`, and never answers an action. */
function partyDouble(party: PartyView): PartyApi {
  const never = () => new Promise<never>(() => undefined);
  return {
    create: never,
    outings: () => Promise.resolve({ kind: 'ok', data: { outings: [] } }),
    read: () => Promise.resolve({ kind: 'ok', data: party }),
    answer: never,
    vote: never,
    plan: never,
    offer: never,
    choose: never,
    replaceInvitation: never,
    remove: never,
  };
}

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const PHONE = { width: 390, height: 844 } as const;
const DESK = { width: 1280, height: 800 } as const;

const fontFiles = import.meta.glob<string>(
  '../../node_modules/@expo-google-fonts/{onest,unbounded,source-serif-4}/*/*.ttf',
  { eager: true, query: '?url', import: 'default' },
);

const collection: RouteCollection = {
  save: () => Promise.resolve(),
  copy: () => Promise.resolve(),
  collection: () => Promise.resolve({ routes: [] }),
  open: () => Promise.resolve(null),
  versions: () => Promise.resolve([]),
  rename: () => Promise.resolve('renamed'),
  remove: () => Promise.resolve('unknown'),
  takeLines: () => Promise.resolve([]),
};

let root: Root | undefined;
let host: HTMLElement | undefined;

async function settled() {
  for (let turn = 0; turn < 4; turn += 1) {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }
  await document.fonts.ready;
}

async function show(
  lang: Locale,
  scheme: Scheme,
  size: { readonly width: number; readonly height: number },
  screenOf: () => React.ReactNode,
) {
  await page.viewport(size.width, size.height);
  host = document.createElement('div');
  host.style.cssText = `position:relative;width:${String(size.width)}px;height:${String(size.height)}px`;
  document.body.append(host);
  document.documentElement.lang = lang;
  root = createRoot(host);
  root.render(
    <ThemeProvider system="web" scheme={scheme}>
      <LocaleProvider locale={lang}>
        <View style={size}>{screenOf()}</View>
      </LocaleProvider>
    </ThemeProvider>,
  );
  await settled();
}

function invitation(party: PartyView | null) {
  return () => (
    <InvitationScreen
      invitationToken={TOKEN}
      initial={party === null ? null : { ok: true, party }}
      onOpenRoute={() => undefined}
      onStart={() => undefined}
      onBack={() => undefined}
      onReplaced={() => undefined}
      api={
        party === null
          ? { ...partyDouble(visited), read: () => new Promise(() => undefined) }
          : partyDouble(party)
      }
      planning={planningDouble()}
      collection={collection}
      tokens={null}
    />
  );
}

function creating() {
  return (
    <PartyCreateScreen
      onBack={() => undefined}
      onCreated={() => undefined}
      api={partyDouble(gathering)}
      planning={planningDouble()}
      tokens={null}
    />
  );
}

async function violations(): Promise<string[]> {
  const results = await axe.run(document.body, {
    runOnly: { type: 'tag', values: WCAG_22_AA },
    resultTypes: ['violations'],
  });
  return results.violations.map(
    (violation) =>
      `${violation.id} (${violation.help}): ${violation.nodes
        .slice(0, 4)
        .map((node) => node.target.join(' '))
        .join(', ')}`,
  );
}

beforeAll(async () => {
  document.title = 'Party';
  await Promise.all(
    fontNames.map(async (name) => {
      const url = Object.entries(fontFiles).find(([path]) => path.endsWith(`/${name}.ttf`))?.[1];
      if (url === undefined) throw new Error(`No font file for ${name}`);
      const face = new FontFace(name, `url(${url})`);
      document.fonts.add(await face.load());
    }),
  );
});

afterEach(() => {
  root?.unmount();
  host?.remove();
});

const states: readonly (readonly [string, () => React.ReactNode])[] = [
  ['the answer form', invitation(visited)],
  ['the answer given', invitation(answered)],
  ['the Organizer waiting for answers', invitation(gathering)],
  ['the options planned', invitation(planned)],
  ['a late answer', invitation(late)],
  ['a member voting', invitation(voting)],
  ['the Organizer choosing', invitation(choosing)],
  ['the choice, to a member', invitation(agreed)],
  ['the Outing, to the Organizer', invitation(outing)],
  ['nothing fits', invitation(nothingFits)],
  ['loading', invitation(null)],
  ['creating an Outing', creating],
];

describe.each(supportedLocales)('the Party in "%s"', (lang) => {
  it.each(['light', 'dark'] as const)(
    'passes WCAG 2.2 level AA in every state, on a phone and on a desk: %s',
    async (scheme) => {
      const report: string[] = [];
      for (const [name, screenOf] of states) {
        for (const [where, size] of [
          ['phone', PHONE],
          ['desk', DESK],
        ] as const) {
          await show(lang, scheme, size, screenOf);
          for (const found of await violations()) report.push(`${name}, ${where}: ${found}`);
          root?.unmount();
          host?.remove();
        }
      }
      expect(report).toEqual([]);
    },
    120_000,
  );

  it('has no horizontal scroll on a phone 390 pixels wide in any state', async () => {
    const wide: string[] = [];
    for (const [name, screenOf] of states) {
      await show(lang, 'light', PHONE, screenOf);
      // Words and controls: the shimmer of a placeholder slides inside its own clip.
      for (const element of Array.from(host?.querySelectorAll('[role], div[dir], span') ?? [])) {
        if (element.closest('[aria-busy="true"]') !== null) continue;
        const box = element.getBoundingClientRect();
        if (box.width > 0 && box.right > PHONE.width + 0.5) {
          wide.push(`${name}: ${element.outerHTML.slice(0, 100)}`);
        }
      }
      root?.unmount();
      host?.remove();
    }
    expect(wide.slice(0, 5)).toEqual([]);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(PHONE.width);
  }, 60_000);
});
