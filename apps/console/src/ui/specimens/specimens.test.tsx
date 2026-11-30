import { supportedLocales } from '@promenade/i18n';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { listed, specimenById, specimens } from './index.ts';

afterEach(cleanup);

describe('the components of the console in code', () => {
  it('has a counterpart for every component of the console in design/system, and nothing else', () => {
    const inCode = specimens.map((specimen) => specimen.id);
    expect(new Set(inCode).size, 'an id is used twice').toBe(inCode.length);
    expect([...inCode].sort()).toEqual(listed.map((specimen) => specimen.id).sort());
  });

  describe.each(listed.filter((specimen) => specimenById.has(specimen.id)))('$id', ({ id }) => {
    it.each(supportedLocales)('draws in light and dark, in "%s"', (lang) => {
      const specimen = specimenById.get(id);
      if (specimen === undefined) throw new Error(`no specimen ${id}`);
      for (const theme of ['light', 'dark'] as const) {
        const { container, unmount } = render(specimen.render({ lang, theme }));
        expect(container.textContent, theme).not.toBe('');
        expect(container.textContent, theme).not.toContain('undefined');
        unmount();
      }
    });
  });
});
