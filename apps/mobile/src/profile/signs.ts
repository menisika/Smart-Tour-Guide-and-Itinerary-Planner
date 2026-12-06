import type { Dealbreaker, ThemeId } from '@promenade/contracts';

import type { IconName } from '../ui/icons.generated';

/**
 * The sign of each theme of the Profile, before its name on its chip of the
 * Interests (docs/ui-rules.md, 1.1): the standard sign of what the theme is
 * about, and a different one for each, so that the twelve are told apart
 * before their names are read. A theme added to `contracts` fails the type
 * of this table until it has a sign.
 */
export const themeSigns: Readonly<Record<ThemeId, IconName>> = {
  history: 'museum',
  architecture: 'building',
  art: 'palette',
  nature: 'park',
  food: 'cup',
  nightlife: 'glass',
  legends: 'book',
  views: 'camera',
  'soviet-heritage': 'monument',
  religion: 'church',
  science: 'flask',
  markets: 'bag',
};

/**
 * The sign of each Dealbreaker, at the start of its row: the thing it rules
 * out. Every row says "no", so the sign is what differs between them and
 * carries no stroke of its own (docs/ui-rules.md, 1.4); the words say "no".
 */
export const dealbreakerSigns: Readonly<Record<Dealbreaker, IconName>> = {
  'no-alcohol': 'glass',
  'no-inside': 'door',
  'no-stairs': 'stairs',
  'no-paid-entry': 'coin',
  'no-religious': 'church',
  'no-cemeteries-or-memorials': 'monument',
};
