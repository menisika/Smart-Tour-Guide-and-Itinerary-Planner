/**
 * Test-only entry point of `@promenade/i18n`: the check every language is
 * held to, and a third language as a fixture.
 *
 * Published as sources only and left out of `dist`: a test or a tool can
 * import it, shipped code cannot.
 */
export { languageProblems } from './completeness.ts';
export { markAsThird, thirdLanguage, thirdLanguageCode } from './third-language.ts';
