import {
  routePagePath,
  sharedRouteOf,
  type RouteVersion,
  type SharedRoute,
} from '@promenade/contracts';
import { handoverOf, type HandoverRoute } from '@promenade/geo';
import { Platform } from 'react-native';

import { apiOrigin } from '../api/client';
import type { Translator } from '../i18n/LocaleProvider';
import { nameOf } from '../routes/request/offered';

/**
 * A Route as it is handed to another map application (`EDT-9`): the Route
 * screen and the Route Page both hand it over from what its page shows
 * (`sharedRouteOf`), so that both give the same stops in the same order, each
 * named in the reader's language — else by its local name (`I18N-2`).
 */
export function handoverRouteOf(
  shared: SharedRoute,
  name: string,
  pageAddress: string | null,
  translator: Translator,
): HandoverRoute {
  const { t, locale } = translator;
  return handoverOf(shared, name, pageAddress, {
    start: t('map.terminus.start'),
    finish: t('map.terminus.finish'),
    place: (place) => nameOf(place, locale).name,
  });
}

/**
 * What the page of a version of the person's own Route would show: the
 * Route screen hands a Route over from it. The address of the page and the
 * clock of its city play no part in handing a Route over.
 */
export function sharedOfVersion(version: RouteVersion, name: string | null): SharedRoute {
  return sharedRouteOf(version, { pageId: '', name, timeZone: 'UTC' });
}

/**
 * The full address of a Route Page: on the web the page's own origin, which
 * serves the public web; on a phone the API's, which serves it too
 * (ADR-0007, point 1). `null` on a phone that has no address of the API.
 */
export function pageAddressOf(pageId: string): string | null {
  const origin =
    Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : apiOrigin();
  return origin === null || origin === '' ? null : `${origin}${routePagePath(pageId)}`;
}
