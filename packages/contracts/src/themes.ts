/**
 * The themes of Interests (`PRF-2`; ADR-0015), as data.
 *
 * WORKING LIST: the draft of specification §4.2, taken as it stands so that
 * the Place model, candidate scoring and the fallback theme scores have
 * identifiers to work with. The owner fixes the final list with the Profile
 * (`S1.1-09`). Changing it is a migration of data — every Place is scored
 * again (ADR-0015, Consequences) — and never a change of a schema: a theme is
 * an open identifier wherever it is stored or sent.
 *
 * The texts of the themes are interface texts and live in `@promenade/i18n`.
 */
export const themeIds = [
  'history',
  'architecture',
  'art',
  'nature',
  'food',
  'nightlife',
  'legends',
  'views',
  'soviet-heritage',
  'religion',
  'science',
  'markets',
] as const;

export type ThemeId = (typeof themeIds)[number];
