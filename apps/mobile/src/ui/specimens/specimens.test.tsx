// @vitest-environment jsdom
import { supportedLocales } from '@promenade/i18n';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ThemeProvider } from '../theme/theme';
import type { Scheme, System } from '../tokens.generated';
import { listed, specimenById, specimens } from './index';
import { Stage } from './Stage';

afterEach(cleanup);

const SCHEMES: readonly Scheme[] = ['light', 'dark', 'sun'];
const SYSTEMS: readonly System[] = ['ios', 'android', 'web'];

describe('the components of the design system in code', () => {
  it('has a counterpart for every component of design/system, and nothing else', () => {
    const inCode = specimens.map((specimen) => specimen.id);
    expect(new Set(inCode).size, 'an id is used twice').toBe(inCode.length);
    expect([...inCode].sort()).toEqual(listed.map((specimen) => specimen.id).sort());
  });

  describe.each(listed.filter((specimen) => specimenById.has(specimen.id)))(
    '$id',
    ({ id, height, variants }) => {
      const specimen = specimenById.get(id);
      const states = variants.length > 0 ? variants.map((variant) => variant.id) : [''];

      it.each(supportedLocales)(
        'draws every state in every theme on every system, in "%s"',
        (lang) => {
          if (specimen === undefined) throw new Error(`no specimen ${id}`);
          for (const variant of states) {
            for (const scheme of SCHEMES) {
              for (const system of SYSTEMS) {
                const { container, unmount } = render(
                  <ThemeProvider scheme={scheme} system={system}>
                    <Stage backdrop={specimen.backdrop} height={height}>
                      {specimen.render({ lang, variant })}
                    </Stage>
                  </ThemeProvider>,
                );
                expect(container.textContent, `${variant} ${scheme} ${system}`).not.toContain(
                  'undefined',
                );
                unmount();
              }
            }
          }
        },
      );
    },
  );
});
