import noFloatingPoint from './rules/no-floating-point.js';
import noLiteralText from './rules/no-literal-text.js';
import tokensOnly from './rules/tokens-only.js';

/** @type {import('eslint').ESLint.Plugin} */
const plugin = {
  meta: { name: '@promenade/eslint-plugin', version: '0.0.0' },
  rules: {
    'no-floating-point': noFloatingPoint,
    'no-literal-text': noLiteralText,
    'tokens-only': tokensOnly,
  },
};

export default plugin;
