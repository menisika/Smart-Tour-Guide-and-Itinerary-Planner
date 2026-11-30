/// <reference types="vite/client" />
import { supportedLocales } from '@promenade/i18n';
import axe from 'axe-core';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { fontNames } from '../theme/fonts';
import { ComponentsPage, defaultPageSettings, type PageSettings } from './ComponentsPage';

/**
 * The automated accessibility check of the components page (`NFR-27`;
 * ADR-0007, point 6): WCAG 2.2 level AA, by axe-core, in a real browser — so
 * that contrast is measured on the colours a browser draws and target sizes on
 * the boxes it lays out.
 */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const fontFiles = import.meta.glob<string>(
  '../../../node_modules/@expo-google-fonts/{onest,unbounded,source-serif-4}/*/*.ttf',
  { eager: true, query: '?url', import: 'default' },
);

let root: Root | undefined;
let host: HTMLElement | undefined;

async function show(settings: PageSettings) {
  host = document.createElement('div');
  host.style.cssText = 'display:flex;flex-direction:column;min-height:100vh';
  document.body.append(host);
  root = createRoot(host);
  root.render(<ComponentsPage initial={settings} />);
  // Rendered, laid out, and the faces in place.
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  await document.fonts.ready;
}

beforeAll(async () => {
  document.documentElement.lang = 'en';
  document.title = 'Components';
  // The faces of the product, under the names the components ask for.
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

const cases: readonly { readonly name: string; readonly settings: Partial<PageSettings> }[] = [
  { name: 'iOS', settings: { system: 'ios' } },
  { name: 'Android', settings: { system: 'android' } },
  { name: 'the web', settings: { system: 'web' } },
  { name: 'bright sunlight', settings: { sun: true } },
  { name: 'text at 200 %', settings: { textScale: 2 } },
];

describe.each(supportedLocales)('the components page in "%s"', (lang) => {
  it.each(cases)('passes WCAG 2.2 level AA, light and dark: $name', async ({ settings }) => {
    await show({ ...defaultPageSettings, ...settings, lang });
    document.documentElement.lang = lang;

    const results = await axe.run(document.body, {
      runOnly: { type: 'tag', values: WCAG_22_AA },
      resultTypes: ['violations'],
    });

    const report = results.violations.map(
      (violation) =>
        `${violation.id} (${violation.help})\n${violation.nodes
          .slice(0, 6)
          .map((node) =>
            `    ${node.target.join(' ')} — ${node.failureSummary ?? ''}`.replace(/\n\s*/g, ' '),
          )
          .join('\n')}`,
    );
    expect(report, report.join('\n\n')).toEqual([]);
  });
});
