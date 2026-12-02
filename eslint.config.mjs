// @ts-check
import js from '@eslint/js';
import promenade from '@promenade/eslint-plugin';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Packages whose results must be identical on every JavaScript engine
 * (ADR-0006, point 2). Tests are exempt: they do not ship.
 */
const INTEGER_ONLY_SOURCES = [
  'packages/planner/src/**/*.ts',
  'packages/verifier/src/**/*.ts',
  'packages/routing/src/**/*.ts',
  // The description of a planning problem that the three are written against,
  // with the rules they share. Its test-only generator lies in `src/testing`.
  'packages/contracts/src/planning*.ts',
];

export default defineConfig(
  globalIgnores([
    '**/node_modules/**',
    '**/dist/**',
    '**/coverage/**',
    '**/.expo/**',
    '**/expo-env.d.ts',
    // Generated copies of the map's files, the renderer's minified worker among them.
    'apps/mobile/public/map-files/**',
    // Deliberately wrong code that the architecture tests feed to the checks.
    'tools/architecture-tests/fixtures/**',
    // Not part of the workspace, and not ours to lint.
    'spikes/**',
    'docs/**',
    'infra/.terraform/**',
    // Worktrees of sessions: each is a whole copy of the repository on
    // another branch, linted where it is checked out.
    '.claude/worktrees/**',
  ]),

  { linterOptions: { reportUnusedDisableDirectives: 'error' } },

  js.configs.recommended,

  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Numbers and booleans in a template are unambiguous.
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        { allowNumber: true, allowBoolean: true },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // A NestJS module is an empty class that carries a decorator.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
    },
  },

  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: globals.node },
  },

  // The design mockups are pages: their scripts run in a browser.
  {
    files: [
      'design/directions/**/*.js',
      'design/system/**/*.js',
      'design/screens/**/*.js',
      'design/walkthrough/**/*.js',
    ],
    languageOptions: { globals: globals.browser },
  },

  {
    files: ['apps/mobile/**/*.{ts,tsx}', 'apps/console/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
  },

  // ADR-0006, point 2 — no floating-point code where results must be
  // reproducible. `noInlineConfig` means the rule cannot be switched off with a
  // comment inside these files; an exception has to be made here, in review.
  {
    files: INTEGER_ONLY_SOURCES,
    ignores: ['**/*.test.ts'],
    plugins: { promenade },
    linterOptions: { noInlineConfig: true },
    rules: {
      'promenade/no-floating-point': 'error',
    },
  },

  // S1.0-07 — screens take colour, type and spacing from the tokens of the
  // design system only. The generated tokens themselves and the tests are
  // exempt; everything else in the two client applications is held to it.
  {
    files: ['apps/mobile/src/**/*.{ts,tsx}', 'apps/console/src/**/*.{ts,tsx}'],
    ignores: ['**/*.generated.ts', '**/*.test.{ts,tsx}'],
    plugins: { promenade },
    rules: {
      'promenade/tokens-only': 'error',
    },
  },

  // S1.1-08 — a screen writes out no text of its own: every word a person
  // reads or hears comes from the catalogue of `@promenade/i18n`. The
  // components pages and their specimens are samples of the design system in
  // two languages and carry their own words; generated files and tests are
  // exempt.
  {
    files: ['apps/mobile/src/**/*.{ts,tsx}', 'apps/console/src/**/*.{ts,tsx}'],
    ignores: [
      '**/*.generated.ts',
      '**/*.test.{ts,tsx}',
      'apps/mobile/src/ui/specimens/**',
      'apps/mobile/src/ui/page/**',
      'apps/console/src/ui/specimens/**',
      'apps/console/src/ui/ComponentsPage.tsx',
    ],
    plugins: { promenade },
    rules: {
      'promenade/no-literal-text': 'error',
    },
  },

  // ADR-0006, point 7 — the verifier may not import the planner. This gives
  // the message in the editor; `.dependency-cruiser.cjs` holds the full rule,
  // which also follows imports through other packages.
  {
    files: ['packages/verifier/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@promenade/planner', '@promenade/planner/*', '**/planner/**'],
              message:
                'The verifier may not import the planner: it must share no code with it (ADR-0006, point 7).',
            },
          ],
        },
      ],
    },
  },
);
