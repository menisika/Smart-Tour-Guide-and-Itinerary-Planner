/**
 * The themes of Interests (`PRF-2`; ADR-0015), as data.
 *
 * The list is the draft of specification §4.2, which is also the list of the
 * approved screens of the Profile (`design/approved/D-03`, `interests`): it
 * was taken as fixed with the Profile (`S1.1-09`), for the owner to correct.
 * Changing it is a migration of data — every Place is scored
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
