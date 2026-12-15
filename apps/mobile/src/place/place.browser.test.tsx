/// <reference types="vite/client" />
import type { PlaceKnowledge } from '@promenade/contracts';
import { supportedLocales, translate, type Locale, type MessageKey } from '@promenade/i18n';
import { screen } from '@testing-library/dom';
import axe from 'axe-core';
import { createRoot, type Root } from 'react-dom/client';
import { View } from 'react-native';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';

import type { ApiAnswer } from '../api/endpoint';
import type { KnowledgeApi } from '../api/knowledge';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { fontNames } from '../ui/theme/fonts';
import { ThemeProvider } from '../ui/theme/theme';
import type { Scheme } from '../ui/tokens.generated';
import { PlaceScreen } from './PlaceScreen';

/**
 * The screen of a Place and its Story in a real browser (S1.11-01; `KNW-15…17`,
 * `NFR-27`): WCAG 2.2 level AA by axe-core in each state and with the source
 * of a sentence open, in both languages and two themes, on a phone and at
 * desk width, and no horizontal scroll on a phone. What it shows is the
 * shape the API answers, for an invented town.
 */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const PHONE = { width: 390, height: 844 } as const;
const DESK = { width: 1280, height: 800 } as const;
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';

const fontFiles = import.meta.glob<string>(
  '../../node_modules/@expo-google-fonts/{onest,unbounded,source-serif-4}/*/*.ttf',
  { eager: true, query: '?url', import: 'default' },
);

const told: PlaceKnowledge = {
  placeId: '11',
  kindId: 'church',
  names: [
    { locale: 'ru', name: 'Костёл Святого Аркадия и Святой Елены' },
    { locale: 'en', name: 'Church of Saints Arkady and Helena' },
  ],
  photo: {
    url: PIXEL,
    largeUrl: PIXEL,
    author: 'A. Photographer',
    licence: 'CC BY-SA 4.0',
    licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    sourcePage: 'https://commons.wikimedia.org/wiki/File:Church.jpg',
  },
  since: 1910,
  sources: [
    {
      sourceId: '1',
      kind: 'wikidata',
      title: 'Church of Saints Arkady and Helena',
      language: null,
      url: 'https://www.wikidata.org/wiki/Q900001',
      revision: '555',
      revisedOn: '2026-11-30',
      retrievedOn: '2026-12-15',
      licence: 'CC0 1.0',
      licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    },
    {
      sourceId: '2',
      kind: 'wikipedia',
      title: 'Костёл Святого Аркадия и Святой Елены',
      language: 'ru',
      url: 'https://ru.wikipedia.org/wiki/Example',
      revision: '156199395',
      revisedOn: '2026-11-14',
      retrievedOn: '2026-12-15',
      licence: 'CC BY-SA 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    },
  ],
  facts: [
    {
      factId: '101',
      statements: [
        { locale: 'ru', text: 'Время создания: 1910.' },
        { locale: 'en', text: 'Built or founded: 1910.' },
      ],
      sourceId: '1',
      quote: null,
    },
    {
      factId: '102',
      statements: [
        { locale: 'ru', text: 'Костёл получил имена святых в память двух детей основателя.' },
      ],
      sourceId: '2',
      quote:
        'Костёл получил имена святых Аркадия и Елены в память двух рано умерших детей основателя.',
    },
  ],
  stories: (['ru', 'en'] as const).map((language) => ({
    language,
    sentences: [
      {
        text:
          language === 'ru'
            ? 'Этот краснокирпичный храм назван в память двух рано умерших детей своего основателя.'
            : 'This church was named in memory of two children of its founder who died young.',
        factIds: ['102'],
      },
      {
        text: language === 'ru' ? 'Остановимся здесь на минуту.' : 'Let us stop here for a minute.',
        factIds: [],
      },
      {
        text: language === 'ru' ? 'Его построили в 1910 году.' : 'It was built in 1910.',
        factIds: ['101'],
      },
    ],
    model: 'openai/gpt-oss-120b',
    modelVersion: 'fp_test',
    writtenOn: '2026-12-15',
    verified: false,
    narration: {
      voice: language === 'ru' ? 'ru_RU-dmitri-medium' : 'en_GB-alba-medium',
      sentences: [4200, 1800, 2300].map((durationMs, index) => ({
        url: `https://files.example/narrations/${language}-${String(index)}.m4a`,
        durationMs,
      })),
    },
  })),
};

/** The same Place with no Story and no photograph: its facts are what it shows. */
const factsOnly: PlaceKnowledge = { ...told, photo: null, since: null, stories: [] };

function apiOf(answer: ApiAnswer<PlaceKnowledge> | null): KnowledgeApi {
  return {
    place: () => (answer === null ? new Promise(() => undefined) : Promise.resolve(answer)),
  };
}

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
  answer: ApiAnswer<PlaceKnowledge> | null,
) {
  root?.unmount();
  host?.remove();
  await page.viewport(size.width, size.height);
  host = document.createElement('div');
  host.style.cssText = `position:relative;width:${String(size.width)}px;height:${String(size.height)}px`;
  document.body.append(host);
  document.documentElement.lang = lang;
  root = createRoot(host);
  root.render(
    <ThemeProvider system="web" scheme={scheme}>
      <LocaleProvider locale={lang}>
        <View style={size}>
          <PlaceScreen placeId="11" onBack={() => undefined} api={apiOf(answer)} />
        </View>
      </LocaleProvider>
    </ThemeProvider>,
  );
  await settled();
}

async function violations(): Promise<string[]> {
  const results = await axe.run(document.body, {
    runOnly: { type: 'tag', values: WCAG_22_AA },
    resultTypes: ['violations'],
  });
  return results.violations.map(
    (violation) =>
      `${violation.id} (${violation.help})\n${violation.nodes
        .slice(0, 6)
        .map((node) =>
          `    ${node.target.join(' ')} — ${node.failureSummary ?? ''}`.replace(/\n\s*/g, ' '),
        )
        .join('\n')}`,
  );
}

beforeAll(async () => {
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
  root = undefined;
  host = undefined;
});

const schemes: readonly Scheme[] = ['light', 'dark'];

describe.each(supportedLocales)('the screen of a Place in "%s"', (lang) => {
  const say = (key: MessageKey) => translate(lang, key);
  const story = told.stories.find((one) => one.language === lang);
  if (story === undefined) throw new Error('No Story.');
  const [cited, spoken] = story.sentences;

  it.each(schemes)(
    'passes WCAG 2.2 level AA in each state and with a source open: %s',
    async (scheme) => {
      const report: string[] = [];
      const seen = async (name: string) => {
        for (const found of await violations()) report.push(`${name}: ${found}`);
      };
      for (const [where, size] of [
        ['phone', PHONE],
        ['desk', DESK],
      ] as const) {
        await show(lang, scheme, size, { kind: 'ok', data: told });
        await seen(`the Story, ${where}`);
        screen.getByRole('link', { name: cited?.text ?? '' }).click();
        await settled();
        await seen(`the source of a sentence, ${where}`);
        await show(lang, scheme, size, { kind: 'ok', data: factsOnly });
        await seen(`the facts only, ${where}`);
      }
      await show(lang, scheme, PHONE, null);
      await seen('loading');
      await show(lang, scheme, PHONE, { kind: 'unreachable' });
      await seen('offline');
      await show(lang, scheme, PHONE, {
        kind: 'refused',
        code: 'knowledge.place-unknown',
        retryAfterSeconds: null,
      });
      await seen('unknown');
      expect(report).toEqual([]);
    },
  );

  it('shows the Story with its sources one tap away, and says it was written automatically', async () => {
    await show(lang, 'light', PHONE, { kind: 'ok', data: told });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      told.names.find((one) => one.locale === lang)?.name,
    );
    expect(screen.getByText(say('place.story.made'))).toBeTruthy();
    // The photograph's author and licence are where it stands, and lead to its page (KNW-17).
    expect(
      screen.getByRole('link', { name: new RegExp(`A\\. Photographer · CC BY-SA 4\\.0`) }),
    ).toBeTruthy();
    // A sentence that is not factual leads nowhere (KNW-8).
    expect(screen.queryByRole('link', { name: spoken?.text ?? '' })).toBeNull();
    screen.getByRole('link', { name: cited?.text ?? '' }).click();
    await settled();
    const sheet = screen.getByRole('dialog', { name: say('place.source.title') });
    expect(sheet.textContent).toContain('156199395');
    expect(sheet.textContent).toContain('CC BY-SA 4.0');
    expect(sheet.textContent).toContain(say('place.source.open'));
    // Nothing is cut on a phone: the page does not scroll sideways.
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(PHONE.width);
  });

  it('shows the facts with their sources when there is no Story, and says nothing is missing', async () => {
    await show(lang, 'light', PHONE, { kind: 'ok', data: factsOnly });
    expect(screen.getByRole('heading', { level: 2, name: say('place.facts') })).toBeTruthy();
    expect(screen.queryByText(say('place.story.made'))).toBeNull();
    const facts = screen.getAllByRole('link', { name: /./ });
    expect(facts.length).toBeGreaterThanOrEqual(2);
    expect(document.body.textContent).not.toMatch(/missing|нет рассказа/i);
  });
});
