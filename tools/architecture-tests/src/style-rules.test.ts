import { join } from 'node:path';

import stylelint from 'stylelint';
import { describe, expect, it } from 'vitest';

import { repositoryRoot } from './repository.ts';

/**
 * Lints deliberately wrong CSS with the real `stylelint.config.mjs` — the one
 * `pnpm lint` uses — as if it were a style sheet of the console.
 */
async function rulesFor(repositoryPath: string, code: string): Promise<readonly string[]> {
  const { results } = await stylelint.lint({
    code,
    codeFilename: join(repositoryRoot, repositoryPath),
    configFile: join(repositoryRoot, 'stylelint.config.mjs'),
  });
  return results.flatMap((result) => result.warnings.map((warning) => warning.rule));
}

const SHEET = 'apps/console/src/ui/styles/violation.css';
const STRICT = 'scale-unlimited/declaration-strict-value';

describe('the style sheets of the console take colour, type and spacing from the tokens only (S1.0-07)', () => {
  it.each([
    ['a hex colour', '.a { color: #19d36b; }', 'color-no-hex'],
    ['a colour by its name', '.a { background: white; }', 'color-named'],
    ['a colour function', '.a { border-color: rgb(11 12 15 / 0.2); }', 'function-disallowed-list'],
    ['a colour inside a shadow', '.a { box-shadow: 0 1px 2px #0000004d; }', 'color-no-hex'],
    ['a size of text', '.a { font-size: 13px; }', STRICT],
    ['a face', ".a { font-family: 'Onest', sans-serif; }", STRICT],
    ['a font written in full', '.a { font: 500 13px/16px sans-serif; }', STRICT],
    ['a distance', '.a { padding: 12px; }', STRICT],
    ['a distance inside a shorthand', '.a { margin: 0 var(--space-12) 6px; }', STRICT],
    ['a gap', '.a { gap: 8px; }', STRICT],
  ])('catches %s', async (_what, code, rule) => {
    expect(await rulesFor(SHEET, `${code}\n`)).toEqual([rule]);
  });

  it('accepts a style sheet written from the tokens', async () => {
    const code = [
      '.a {',
      '  color: var(--ink-2);',
      '  background: color-mix(in srgb, var(--accent) 86%, transparent);',
      '  box-shadow: 0 0 0 1px var(--rule), var(--lift-md-1);',
      '  font: var(--type-label);',
      '  font-weight: 650;',
      '  padding: 0 var(--space-12);',
      '  margin: 0 auto;',
      '  gap: calc(var(--space-4) * 3);',
      '  min-height: var(--cs-control);',
      '}',
      '',
    ].join('\n');

    expect(await rulesFor(SHEET, code)).toEqual([]);
  });

  it('refuses an exception that gives no reason', async () => {
    const code = '/* stylelint-disable-next-line color-no-hex */\n.a { color: #19d36b; }\n';

    expect(await rulesFor(SHEET, code)).toContain('--report-descriptionless-disables');
  });

  it('does not apply to the tokens as generated, which are where the values are written', async () => {
    expect(
      await rulesFor(
        'apps/console/src/ui/violation.generated.css',
        ':root { --accent: #19d36b; --space-8: 8px; }\n',
      ),
    ).toEqual([]);
  });
});
