import { join } from 'node:path';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

import { repositoryRoot } from './repository.ts';

/**
 * Lints deliberately wrong code with the real `eslint.config.mjs` — the one
 * `pnpm lint` uses — as if it were a file of a given package, and checks that
 * the rule fires there and nowhere else.
 *
 * The files do not exist on disk, so rules that need type information are
 * switched off for these runs. The rules under test do not need it.
 */
const eslint = new ESLint({
  cwd: repositoryRoot,
  overrideConfig: [tseslint.configs.disableTypeChecked],
});

async function ruleIdsFor(repositoryPath: string, code: string): Promise<readonly string[]> {
  const [result] = await eslint.lintText(code, {
    filePath: join(repositoryRoot, repositoryPath),
  });
  if (!result) throw new Error(`ESLint ignored ${repositoryPath}`);
  return result.messages.map((message) => message.ruleId ?? '(no rule)');
}

const FLOAT_RULE = 'promenade/no-floating-point';

describe('floating-point code fails in planner, verifier and routing (ADR-0006)', () => {
  it.each(['planner', 'verifier', 'routing'])('catches a float literal in %s', async (name) => {
    const ruleIds = await ruleIdsFor(
      `packages/${name}/src/violation.ts`,
      'export const weight = 0.5;\n',
    );

    expect(ruleIds).toEqual([FLOAT_RULE]);
  });

  it.each(['planner', 'verifier', 'routing'])(
    'catches a transcendental Math function in %s',
    async (name) => {
      const ruleIds = await ruleIdsFor(
        `packages/${name}/src/violation.ts`,
        'export const distance = (dx: number, dy: number): number => Math.hypot(dx, dy);\n',
      );

      expect(ruleIds).toEqual([FLOAT_RULE]);
    },
  );

  it('catches a division that is not rounded', async () => {
    const ruleIds = await ruleIdsFor(
      'packages/planner/src/violation.ts',
      'export const share = (part: number, total: number): number => part / total;\n',
    );

    expect(ruleIds).toEqual([FLOAT_RULE]);
  });

  it.each(['planning.ts', 'planning-rules.ts', 'planning-wire.ts'])(
    'catches a float in the description of a planning problem, contracts/src/%s',
    async (file) => {
      const ruleIds = await ruleIdsFor(
        `packages/contracts/src/${file}`,
        'export const scale = 0.001;\n',
      );

      expect(ruleIds).toEqual([FLOAT_RULE]);
    },
  );

  it('cannot be switched off with a comment inside the file', async () => {
    const ruleIds = await ruleIdsFor(
      'packages/planner/src/violation.ts',
      '// eslint-disable-next-line promenade/no-floating-point\nexport const weight = 0.5;\n',
    );

    expect(ruleIds).toContain(FLOAT_RULE);
  });

  it('accepts integer arithmetic', async () => {
    const ruleIds = await ruleIdsFor(
      'packages/planner/src/violation.ts',
      'export const half = (seconds: number): number => Math.trunc(seconds / 2);\n',
    );

    expect(ruleIds).toEqual([]);
  });

  it('does not apply to the rest of the contracts', async () => {
    const ruleIds = await ruleIdsFor(
      'packages/contracts/src/violation.ts',
      'export const share = 0.5;\n',
    );

    expect(ruleIds).toEqual([]);
  });

  it('does not apply to packages that may use floats', async () => {
    const ruleIds = await ruleIdsFor(
      'packages/triggers/src/violation.ts',
      'export const accuracyMeters = 7.5;\n',
    );

    expect(ruleIds).toEqual([]);
  });

  it('does not apply to tests of the integer-only packages', async () => {
    const ruleIds = await ruleIdsFor(
      'packages/planner/src/violation.test.ts',
      'export const tolerance = 0.5;\n',
    );

    expect(ruleIds).toEqual([]);
  });
});

describe('the verifier may not import the planner (ADR-0006)', () => {
  it('catches an import by package name', async () => {
    const ruleIds = await ruleIdsFor(
      'packages/verifier/src/violation.ts',
      "import { planRoute } from '@promenade/planner';\n\nexport const stolen = planRoute;\n",
    );

    expect(ruleIds).toEqual(['no-restricted-imports']);
  });

  it('catches a relative import', async () => {
    const ruleIds = await ruleIdsFor(
      'packages/verifier/src/violation.ts',
      "import { planRoute } from '../../planner/src/index.ts';\n\nexport const stolen = planRoute;\n",
    );

    expect(ruleIds).toEqual(['no-restricted-imports']);
  });

  it('lets the planner import the verifier, as its tests do', async () => {
    const ruleIds = await ruleIdsFor(
      'packages/planner/src/violation.test.ts',
      "import { verifyRoute } from '@promenade/verifier';\n\nexport const check = verifyRoute;\n",
    );

    expect(ruleIds).toEqual([]);
  });
});

const TOKENS_RULE = 'promenade/tokens-only';

describe('screens take colour, type and spacing from the tokens only (S1.0-07)', () => {
  const screens = [
    'apps/mobile/src/screens/violation.tsx',
    'apps/mobile/src/ui/controls/violation.tsx',
    'apps/console/src/violation.tsx',
  ];

  it.each(screens)('catches a hard-coded colour in %s', async (path) => {
    const ruleIds = await ruleIdsFor(
      path,
      "export const style = { backgroundColor: '#19d36b' };\n",
    );

    expect(ruleIds).toEqual([TOKENS_RULE]);
  });

  it.each(screens)('catches a colour by its name in %s', async (path) => {
    const ruleIds = await ruleIdsFor(path, "export const style = { color: 'white' };\n");

    expect(ruleIds).toEqual([TOKENS_RULE]);
  });

  it.each(screens)('catches a hard-coded size of text in %s', async (path) => {
    const ruleIds = await ruleIdsFor(path, 'export const style = { fontSize: 17 };\n');

    expect(ruleIds).toEqual([TOKENS_RULE]);
  });

  it.each(screens)('catches a hard-coded distance in %s', async (path) => {
    const ruleIds = await ruleIdsFor(path, 'export const style = { padding: 16, gap: 8 };\n');

    expect(ruleIds).toEqual([TOKENS_RULE, TOKENS_RULE]);
  });

  it('accepts a style written from the tokens', async () => {
    const ruleIds = await ruleIdsFor(
      'apps/mobile/src/screens/violation.tsx',
      [
        "import { useTheme } from '../ui/theme/theme';",
        '',
        'export function useStyle() {',
        '  const theme = useTheme();',
        '  return {',
        '    backgroundColor: theme.color.surface,',
        '    padding: theme.space[16],',
        "    ...theme.text('body'),",
        '  };',
        '}',
        '',
      ].join('\n'),
    );

    expect(ruleIds).toEqual([]);
  });

  it('does not apply to the tokens as generated, which are where the values are written', async () => {
    const ruleIds = await ruleIdsFor(
      'apps/mobile/src/ui/violation.generated.ts',
      "export const color = { light: { accent: '#19d36b' } } as const;\n",
    );

    expect(ruleIds).toEqual([]);
  });

  it('does not apply outside the two client applications', async () => {
    const ruleIds = await ruleIdsFor(
      'packages/triggers/src/violation.ts',
      "export const debugColour = '#19d36b';\n",
    );

    expect(ruleIds).toEqual([]);
  });
});

const TEXT_RULE = 'promenade/no-literal-text';

describe('a screen writes out no text of its own (S1.1-08)', () => {
  const screens = [
    'apps/mobile/src/screens/violation.tsx',
    'apps/mobile/src/app/violation.tsx',
    'apps/mobile/src/ui/controls/violation.tsx',
    'apps/console/src/violation.tsx',
    'apps/console/src/ui/components/violation.tsx',
  ];

  it.each(screens)('catches words between the tags of an element in %s', async (path) => {
    const ruleIds = await ruleIdsFor(path, 'export const view = <p>Nothing is built yet.</p>;\n');

    expect(ruleIds).toEqual([TEXT_RULE]);
  });

  it.each(screens)('catches a label that is read aloud in %s', async (path) => {
    const ruleIds = await ruleIdsFor(
      path,
      'export const view = <button aria-label="Back to the Profile" />;\n',
    );

    expect(ruleIds).toEqual([TEXT_RULE]);
  });

  it.each(screens)('catches a text kept in a constant in %s', async (path) => {
    const ruleIds = await ruleIdsFor(
      path,
      "const TITLE = 'Settings';\n\nexport const view = <h1>{TITLE}</h1>;\n",
    );

    expect(ruleIds).toEqual([TEXT_RULE]);
  });

  it('accepts a screen that takes its texts from the catalogue', async () => {
    const ruleIds = await ruleIdsFor(
      'apps/mobile/src/screens/violation.tsx',
      [
        "import { useTranslator } from '../i18n/LocaleProvider';",
        '',
        'export function Screen() {',
        '  const { t } = useTranslator();',
        "  return <p aria-label={t('settings.title')}>{t('settings.title')}</p>;",
        '}',
        '',
      ].join('\n'),
    );

    expect(ruleIds).toEqual([]);
  });

  it.each([
    'apps/mobile/src/ui/specimens/violation.tsx',
    'apps/mobile/src/ui/page/violation.tsx',
    'apps/console/src/ui/specimens/violation.tsx',
    'apps/console/src/ui/ComponentsPage.tsx',
    'apps/mobile/src/screens/violation.test.tsx',
  ])('does not apply to %s: a sample of the design system, or a test', async (path) => {
    const ruleIds = await ruleIdsFor(path, 'export const view = <p>Nothing is built yet.</p>;\n');

    expect(ruleIds).toEqual([]);
  });
});
