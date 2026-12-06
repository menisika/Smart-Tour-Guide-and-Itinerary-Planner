import type { ImageSourcePropType } from 'react-native';

import welcomePhotograph from '../../assets/specimens/photo-02.jpg';
import interestsPhotograph from '../../assets/specimens/photo-04.jpg';
import { sample } from '../ui/specimens/sample';

/** A photograph at the head of a page of the set-up, with whom to credit for it. */
export interface SetUpPicture {
  readonly source: ImageSourcePropType;
  /** What the photograph shows, by the code of a language. */
  readonly names: Readonly<Record<string, string>>;
  /** The kind of the Place it shows. */
  readonly kind: string;
  readonly author: string;
  readonly licence: string;
  /** Where the photograph was taken from: the page that holds it and its licence. */
  readonly page: string;
}

/**
 * PLACEHOLDER in content only: the photographs of the approved screens
 * (`design/approved/D-03`, `welcome` and `interests`) are those of the
 * reference Outing of the mockups, which the application carries as the
 * sample of its components page. What they show, their authors, their
 * licences and where they come from are read from that sample — a city is
 * data, and nothing here names one. The photographs of a published city take
 * their place when a city version carries photographs.
 */
function pictureOf(order: number, source: ImageSourcePropType): SetUpPicture | null {
  const stop = sample.stops.find((one) => one.order === order);
  if (stop === undefined) return null;
  const { author, licence, source: page } = stop.photo;
  return { source, names: stop.name, kind: stop.kind, author, licence, page };
}

/** The photographs by page; `null` where the sample has none to credit — the page then has no head. */
export const setUpPictures: {
  readonly welcome: SetUpPicture | null;
  readonly interests: SetUpPicture | null;
} = {
  welcome: pictureOf(2, welcomePhotograph),
  interests: pictureOf(4, interestsPhotograph),
};

/** Whom a photograph is to be credited to, as the Profile lists it. */
export interface PhotoCredit {
  /** The photograph itself, so that a person sees which one the credit is for. */
  readonly source: ImageSourcePropType;
  /** The kind of the Place it shows. */
  readonly kind: string;
  /** What the photograph shows, in the language asked for. */
  readonly name: string;
  readonly author: string;
  readonly licence: string;
  readonly page: string;
}

/**
 * The credits of every photograph the application carries. A licence that
 * asks for the author to be named is answered here, in one list the Profile
 * opens, and not on the photograph itself.
 */
export function photoCredits(language: string): PhotoCredit[] {
  const pictures = [setUpPictures.welcome, setUpPictures.interests];
  return pictures.flatMap((picture) => {
    if (picture === null) return [];
    const name = picture.names[language] ?? Object.values(picture.names)[0] ?? '';
    const { source, kind, author, licence, page } = picture;
    return [{ source, kind, name, author, licence, page }];
  });
}
