import type { ImageSourcePropType } from 'react-native';

import welcomePhotograph from '../../assets/specimens/photo-02.jpg';
import interestsPhotograph from '../../assets/specimens/photo-04.jpg';
import { stops } from '../ui/specimens/sample';

/** A photograph at the head of a page of the set-up, with whom to credit for it. */
export interface SetUpPicture {
  readonly source: ImageSourcePropType;
  readonly author: string;
  readonly licence: string;
}

/**
 * PLACEHOLDER in content only: the photographs of the approved screens
 * (`design/approved/D-03`, `welcome` and `interests`) are those of the
 * reference Outing of the mockups, which the application carries as the
 * sample of its components page. Their authors and licences are read from
 * that sample — a city is data, and nothing here names one. The photographs
 * of a published city take their place when a city version carries
 * photographs.
 */
function pictureOf(order: number, source: ImageSourcePropType): SetUpPicture | null {
  const photo = stops.find((stop) => stop.order === order)?.photo;
  return photo === undefined ? null : { source, author: photo.author, licence: photo.licence };
}

/** The photographs by page; `null` where the sample has none to credit — the page then has no head. */
export const setUpPictures: {
  readonly welcome: SetUpPicture | null;
  readonly interests: SetUpPicture | null;
} = {
  welcome: pictureOf(2, welcomePhotograph),
  interests: pictureOf(4, interestsPhotograph),
};
