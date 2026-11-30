// @ts-check
/**
 * The style sheets of the console take colour, type and spacing from the
 * tokens of the design system only (work package F-12). It is the same rule
 * that `promenade/tokens-only` holds in TypeScript, for the one client that
 * writes CSS; the tokens arrive as custom properties from
 * `apps/console/src/ui/tokens.generated.css`.
 *
 * - No colour is written out: no `#…`, no named colour, no `rgb()` or its
 *   kin. `color-mix()` of tokens and `transparent` name no colour of their own.
 * - Type is a role of the type scale: `font`, `font-size`, `font-family`,
 *   `line-height` and `letter-spacing` take a custom property or inherit.
 *   The weight alone may be set, as the design does for the console's density.
 * - A distance is a step of the tokens: the paddings, the margins and the
 *   gaps take a custom property, a calculation, zero or `auto`.
 *
 * An exception is made where it is needed, with its reason beside it; a
 * `stylelint-disable` without a reason, or one that disables nothing, fails.
 */

/** @type {import('stylelint').Config} */
export default {
  plugins: ['stylelint-declaration-strict-value'],
  reportDescriptionlessDisables: true,
  reportNeedlessDisables: true,
  reportInvalidScopeDisables: true,
  rules: {
    'color-no-hex': true,
    'color-named': 'never',
    'function-disallowed-list': [
      ['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color'],
    ],
    'scale-unlimited/declaration-strict-value': [
      [
        'font',
        'font-size',
        'font-family',
        'line-height',
        'letter-spacing',
        '/^padding/',
        '/^margin/',
        'gap',
        'row-gap',
        'column-gap',
      ],
      {
        expandShorthand: true,
        ignoreValues: ['0', 'auto', 'inherit', 'initial', 'unset', 'normal'],
        message:
          '"${value}" is written out for "${property}": take it from the tokens — var(--type-…), var(--space-…) or var(--cs-…).',
      },
    ],
  },
  overrides: [
    {
      // Where the values are written: generated from design/system/tokens.json.
      files: ['**/*.generated.css'],
      rules: {
        'color-no-hex': null,
        'function-disallowed-list': null,
        'scale-unlimited/declaration-strict-value': null,
      },
    },
    {
      // The files of the faces declare a family by its name.
      files: ['**/styles/fonts.css'],
      rules: { 'scale-unlimited/declaration-strict-value': null },
    },
  ],
};
