/// <reference types="vite/client" />
import { supportedLocales } from '@promenade/i18n';
import axe from 'axe-core';
import { createRoot, type Root } from 'react-dom/client';
import { View } from 'react-native';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import { fontNames } from '../../ui/theme/fonts';
import { ThemeProvider } from '../../ui/theme/theme';
import { color, type Scheme } from '../../ui/tokens.generated';
import { SaveAction, type SaveState } from './SaveAction';

/**
 * The key that saves an opened option (`EDT-6`), in each of its states, held
 * to WCAG 2.2 level AA by axe-core in a real browser (`NFR-27`; ADR-0007,
 * point 6): in the three themes, both languages, on a phone's width and at
 * 200 % text. Contrast is measured on the ground the panel of the option is
 * drawn on.
 */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const fontFiles = import.meta.glob<string>(
  '../../../node_modules/@expo-google-fonts/{onest,unbounded,source-serif-4}/*/*.ttf',
  { eager: true, query: '?url', import: 'default' },
);

let root: Root | undefined;
let host: HTMLElement | undefined;

beforeAll(async () => {
  document.title = 'Save';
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

async function show(
  state: SaveState | undefined,
  scheme: Scheme,
  lang: string,
  textScale: number,
  width: number,
) {
  document.documentElement.lang = lang;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  root.render(
    <ThemeProvider scheme={scheme} system="web" textScale={textScale}>
      <LocaleProvider locale={lang}>
        <View style={{ width, padding: 16, backgroundColor: color[scheme].surface }}>
          <SaveAction state={state} onSave={() => undefined} />
        </View>
      </LocaleProvider>
    </ThemeProvider>,
  );
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  await document.fonts.ready;
}

const states: readonly (SaveState | undefined)[] = [undefined, 'saving', 'saved', 'failed'];
const schemes: readonly Scheme[] = ['light', 'dark', 'sun'];
const sizes = [
  { name: 'a phone', width: 375, textScale: 1 },
  { name: 'text at 200 %', width: 640, textScale: 2 },
];

describe.each(supportedLocales)('the key that saves an option, in "%s"', (lang) => {
  describe.each(sizes)('on $name', ({ width, textScale }) => {
    it.each(states.flatMap((state) => schemes.map((scheme) => ({ state, scheme }))))(
      'passes WCAG 2.2 level AA: $state, $scheme',
      async ({ state, scheme }) => {
        await show(state, scheme, lang, textScale, width);

        const key = document.querySelector('[role="button"]');
        expect(key).not.toBeNull();
        // Nothing of the key is cut: its words fit inside it.
        const box = key?.getBoundingClientRect();
        expect(box?.right).toBeLessThanOrEqual(width);
        expect(key?.scrollWidth).toBeLessThanOrEqual(Math.ceil(box?.width ?? 0) + 1);

        const results = await axe.run(document.body, {
          runOnly: { type: 'tag', values: WCAG_22_AA },
          resultTypes: ['violations'],
        });
        const report = results.violations.map(
          (violation) =>
            `${violation.id} (${violation.help}) ${violation.nodes
              .slice(0, 4)
              .map((node) => `${node.target.join(' ')} — ${node.failureSummary ?? ''}`)
              .join('; ')}`,
        );
        expect(report).toEqual([]);
      },
    );
  });
});
