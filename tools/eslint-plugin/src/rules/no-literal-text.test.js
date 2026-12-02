import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, describe, it } from 'vitest';

import rule from './no-literal-text.js';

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

const text = { messageId: 'text' };

ruleTester.run('no-literal-text', rule, {
  valid: [
    // A text of the catalogue arrives as an expression.
    'const view = <Text>{t("settings.title")}</Text>;',
    'const view = <Text role="heading" aria-level={1}>{title}</Text>;',
    'const view = <Link href="/profile" role="link" aria-label={t("settings.back")}>{t("settings.back")}</Link>;',
    'const view = <Tabs.Screen name="index" options={{ title: t("shell.tab.routes") }} />;',
    'const view = <Text>{translator.error(code)}</Text>;',
    'const view = <Text>{`${t("count.places", { count })} · ${duration}`}</Text>;',
    'const view = <Text>{ready ? t("a.ready") : t("a.waiting")}</Text>;',
    // What has no letter is no word: a number, a dash, a sign between two values.
    'const view = <Text>{count} · {total} — 100 %</Text>;',
    'const view = <Text>{"—"}</Text>;',
    'const view = <Text aria-label="…">+</Text>;',
    // A name of a kind, a size, an address or an icon is not a text.
    'const view = <Txt type="title" tone="ink2" align="center" />;',
    'const view = <Icon name="arrowRight" size="large" />;',
    'const view = <Link href="/settings#language" target="_blank" rel="noopener noreferrer" />;',
    'const view = <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" />;',
    'const view = <View role="main" aria-live="polite" aria-current={true} />;',
    // Notation, however much it looks like words.
    'const view = <div className="Card is active" data-state="Open now" />;',
    'const view = <path d="M 0 0 L 10 10" transform="translate(4 4) rotate(45)" />;',
    {
      code: 'const view = <Grid columns="auto auto" />;',
      options: [{ notation: ['columns'] }],
    },
    // A string that is not shown: the key of a text, an address, a setting.
    'const key = "settings.title"; const path = "/health"; const mode = "light";',
    'const settings = { title: "Routes" }; export const SETTING = "Interface language";',
    'const view = <Screen options={{ animation: "fade", presentation: "modal" }} />;',
    // A name destructured or passed on is not a value.
    'function Row({ label }) { return <Field label={label} />; }',
    'const label = t("a.b"); const view = <Field label={label} />;',
    'let label = "Save"; label = t("a.b"); const view = <Field label={label} />;',
  ],
  invalid: [
    // Words between the tags of an element.
    { code: 'const view = <Text>Settings</Text>;', errors: [text] },
    { code: 'const view = <p>The API answers. {status}</p>;', errors: [text] },
    {
      code: 'const view = <p>{ok} Postgres {postgres}, PostGIS {postgis}.</p>;',
      errors: [text, text],
    },
    { code: 'const view = <><b>N</b></>;', errors: [text] },
    // A string as a child.
    { code: 'const view = <Text>{"Settings"}</Text>;', errors: [text] },
    { code: 'const view = <Text>{`Stop ${number}`}</Text>;', errors: [text] },
    { code: 'const view = <Text>{ready ? "Ready" : t("a.waiting")}</Text>;', errors: [text] },
    { code: 'const view = <Text>{failed && "It failed"}</Text>;', errors: [text] },
    { code: 'const view = <Text>{name ?? "nobody"}</Text>;', errors: [text] },
    { code: 'const view = <Text>{"Stop " + number}</Text>;', errors: [text] },
    { code: 'const view = <Text>{["a", t("a.b")]}</Text>;', errors: [text] },
    { code: 'const view = <Text>{"ok" as string}</Text>;', errors: [text] },
    // A constant of the same file does not hide it.
    { code: 'const TITLE = "Routes"; const view = <Text>{TITLE}</Text>;', errors: [text] },
    {
      code: 'const WORDS = ["one", "two"]; function View() { return <Text>{WORDS}</Text>; }',
      errors: [text, text],
    },
    // The value of a property that is read or heard as text.
    { code: 'const view = <Touch aria-label="Back" />;', errors: [text] },
    {
      code: 'const view = <Touch accessibilityLabel="back" accessibilityHint="x" />;',
      errors: [text, text],
    },
    { code: 'const view = <img alt="map" title={"map"} />;', errors: [text, text] },
    {
      code: 'const view = <Field label={wide ? "name" : t("a.b")} placeholder="name" />;',
      errors: [text, text],
    },
    {
      code: 'const view = <Tabs.Screen name="index" options={{ title: "routes" }} />;',
      errors: [text],
    },
    {
      code: 'const view = <Tabs.Screen options={{ tabBarLabel: "a", tabBarAccessibilityLabel: "b" }} />;',
      errors: [text, text],
    },
    {
      code: 'const view = <Segments options={[{ value: "ru", label: "ru" }, { value: "en", label: t("a.b") }]} />;',
      errors: [text],
    },
    {
      code: 'const OPTIONS = [{ value: "a", label: "first" }]; const view = <Segments options={OPTIONS} />;',
      errors: [text],
    },
    { code: 'const view = <Meter aria-valuetext="half" />;', errors: [text] },
    // The value of any property, when it reads as words.
    { code: 'const view = <Chip word="Save" />;', errors: [text] },
    { code: 'const view = <Ask yes="go on" no="Stop" />;', errors: [text, text] },
    { code: 'const view = <Empty say={quiet ? "nothing here" : undefined} />;', errors: [text] },
    { code: 'const view = <Grid columns="auto auto" />;', errors: [text] },
    // A letter of a script other than Latin, wherever it stands.
    { code: 'const NAMES = { ru: "Русский", en: "English" };', errors: [text] },
    { code: 'const view = <Chip word="да" />;', errors: [text] },
    { code: 'const greeting = `Привет, ${name}`;', errors: [text] },
    { code: 'const view = <Text>Настройки</Text>;', errors: [text] },
    { code: 'const view = <Touch aria-label="Назад" />;', errors: [text] },
  ],
});
