import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, describe, it } from 'vitest';

import rule from './tokens-only.js';

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    ecmaVersion: 'latest',
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

ruleTester.run('tokens-only', rule, {
  valid: [
    // A token arrives as an expression.
    'const style = { color: theme.color.ink, backgroundColor: theme.color.surface };',
    'const style = { padding: theme.space[16], gap: space[8], marginTop: wide ? space[24] : space[16] };',
    'const style = { ...theme.text("body"), letterSpacing: tracking * size };',
    'const view = <Txt type="title" tone="ink2" />;',
    // What names no colour and no distance.
    'const style = { backgroundColor: "transparent", borderColor: "transparent" };',
    'const drawing = <Svg fill="none" stroke={colour} />;',
    'const style = { margin: 0, padding: 0, marginLeft: "auto", gap: "0px" };',
    // Measures of one component that belong to no scale.
    'const style = { width: 19, height: 19, borderWidth: 2.5, opacity: 0.4, flex: 1 };',
    // A word that happens to be a colour is only a colour in a colour property.
    'const tone = "tan"; const label = { title: "Orange", kind: "red" };',
    // Not every `#` begins a colour.
    'const link = "/components#lists"; const issue = "see #12"; const id = "#header-bar";',
    // A name destructured or passed on is not a value.
    'function f({ padding, color }) { return { padding, color }; }',
    'const shadow = `0 6px 14px ${withAlpha(color.accent, 0.24)}`;',
  ],
  invalid: [
    { code: 'const style = { color: "#19d36b" };', errors: [{ messageId: 'colour' }] },
    { code: 'const style = { backgroundColor: "#fff" };', errors: [{ messageId: 'colour' }] },
    { code: 'const fill = "#0b0c0f52";', errors: [{ messageId: 'colour' }] },
    { code: 'const style = { color: "rgb(11 12 15)" };', errors: [{ messageId: 'colour' }] },
    { code: 'const style = { color: "rgba(0, 0, 0, 0.4)" };', errors: [{ messageId: 'colour' }] },
    {
      code: 'const style = { borderColor: "hsl(140 80% 40%)" };',
      errors: [{ messageId: 'colour' }],
    },
    { code: 'const style = { color: "white" };', errors: [{ messageId: 'colour' }] },
    {
      code: 'const style = { color: dark ? "white" : theme.color.ink };',
      errors: [{ messageId: 'colour' }],
    },
    { code: 'const drawing = <Path stroke="black" />;', errors: [{ messageId: 'colour' }] },
    {
      code: 'const view = <View style={{ backgroundColor: "#ffffff" }} />;',
      errors: [{ messageId: 'colour' }],
    },
    { code: 'const shadow = `0 1px 2px #0000004d`;', errors: [{ messageId: 'colour' }] },
    {
      code: 'const edge = `inset 0 0 0 1px rgb(255 255 255 / 0.3), ${lift}`;',
      errors: [{ messageId: 'colour' }],
    },
    { code: 'const style = { fontSize: 17 };', errors: [{ messageId: 'type' }] },
    {
      code: 'const style = { lineHeight: 22, letterSpacing: -0.2 };',
      errors: [{ messageId: 'type' }, { messageId: 'type' }],
    },
    { code: 'const style = { fontFamily: "Onest" };', errors: [{ messageId: 'type' }] },
    { code: 'const style = { fontWeight: "700" };', errors: [{ messageId: 'type' }] },
    {
      code: 'const style = { fontSize: large ? 23 : 19 };',
      errors: [{ messageId: 'type' }, { messageId: 'type' }],
    },
    { code: 'const style = { padding: 16 };', errors: [{ messageId: 'spacing' }] },
    {
      code: 'const style = { marginTop: -4, gap: 8 };',
      errors: [{ messageId: 'spacing' }, { messageId: 'spacing' }],
    },
    { code: 'const style = { paddingHorizontal: "12px" };', errors: [{ messageId: 'spacing' }] },
    {
      code: 'const style = { padding: wide ? 24 : theme.space[16] };',
      errors: [{ messageId: 'spacing' }],
    },
    { code: 'const style = { gap: compact ?? 6 };', errors: [{ messageId: 'spacing' }] },
    { code: 'const style = { "padding": 16 };', errors: [{ messageId: 'spacing' }] },
    { code: 'const view = <Stack gap={12} />;', errors: [{ messageId: 'spacing' }] },
    { code: 'const style = { padding: 16 as number };', errors: [{ messageId: 'spacing' }] },
  ],
});
