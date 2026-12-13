import { CUSTOM_PLACE_KIND } from '@promenade/contracts';

import { icons, type IconName } from '../icons.generated';

/**
 * The sign of a kind of the base where its name is not the name of an icon
 * (design/system/icons.js, `kindSigns`): the kinds of `contracts` are broad,
 * and each takes the sign that says what most of its Places are. A Custom
 * Place is a point the person put on the map, and takes the pin of one.
 */
const KIND_SIGNS: Readonly<Record<string, IconName>> = {
  nature: 'park',
  venue: 'cup',
  'memorial-plaque': 'monument',
  entertainment: 'theatre',
  'entertainment-by-session': 'theatre',
  [CUSTOM_PLACE_KIND]: 'pin',
};

/**
 * The icon of a kind of Place; a building when the kind has no icon of its
 * own. Data alone, so that what a map is given can name it too.
 */
export function kindIcon(kind: string): IconName {
  const sign = KIND_SIGNS[kind];
  if (sign !== undefined) return sign;
  return kind in icons ? (kind as IconName) : 'building';
}
