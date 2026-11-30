import { supportedLocales } from '@promenade/i18n';
import axe from 'axe-core';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { ComponentsPage } from './ComponentsPage.tsx';

/**
 * The automated accessibility check of the console's components page
 * (`NFR-27`; ADR-0007, point 6): WCAG 2.2 level AA, by axe-core, in a real
 * browser, in light and dark.
 */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  root?.unmount();
  host?.remove();
});

describe('the components page of the console', () => {
  it.each(supportedLocales)('passes WCAG 2.2 level AA, light and dark, in "%s"', async (lang) => {
    document.documentElement.lang = lang;
    document.title = 'Components of the console';
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    root.render(<ComponentsPage initialLang={lang} />);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    await document.fonts.ready;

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
