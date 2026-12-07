import type {
  RouteChange,
  RouteCharacter,
  RouteVersion,
  RouteViolation,
} from '@promenade/contracts';

import type { Translator } from '../../i18n/LocaleProvider';
import { durationText } from '../request/say';
import { changeNames, violationSubject } from './shown-version';

/**
 * What a person reads about a saved version: each rule it breaks, with its
 * size where it has one (`EDT-1`), and the line of its history that says what
 * an edit changed (`EDT-8`).
 */

/** One broken rule in words: "12 min longer than you have", "Cathedral: 10 min outside the opening hours". */
export function violationText(
  translator: Translator,
  version: RouteVersion,
  violation: RouteViolation,
): string {
  const { t } = translator;
  const name =
    violationSubject(version, violation, translator.locale) ?? t('routes.violation.route');
  const duration = durationText(t, violation.seconds ?? 0);
  switch (violation.code) {
    case 'over-time-budget':
      return t('routes.violation.over-time-budget', { duration });
    case 'outside-opening-hours':
      return violation.seconds === null
        ? t('routes.violation.outside-opening-hours.closed', { name })
        : t('routes.violation.outside-opening-hours', { name, duration });
    case 'dealbreaker':
      return t('routes.violation.dealbreaker', {
        name,
        dealbreaker:
          violation.dealbreaker === null ? '' : t(`dealbreaker.${violation.dealbreaker}`),
      });
    default:
      return t(`routes.violation.${violation.code}`, { name });
  }
}

/** What an edit changed, as one line of the history (`EDT-8`). */
export function changeText(
  translator: Translator,
  change: RouteChange,
  versions: readonly RouteVersion[],
): string {
  const { t } = translator;
  const names = changeNames(change, versions, translator.locale);
  switch (change.change) {
    case 'moved':
      return t('routes.change.moved', { name: names.name, position: change.toIndex + 1 });
    case 'replaced':
      return t('routes.change.replaced', { name: names.name, with: names.with ?? '' });
    case 'rebuilt':
      return t('routes.change.rebuilt');
    default:
      return t(`routes.change.${change.change}`, { name: names.name });
  }
}

/** What a Route is called: the name the person gave it, or its character and its number of Places. */
export function routeTitle(
  t: Translator['t'],
  name: string | null,
  summary: { readonly character: RouteCharacter; readonly placeCount: number },
): string {
  return (
    name ??
    t('routes.untitled', {
      character: t(`planning.character.${summary.character}`),
      places: t('options.places', { count: summary.placeCount }),
    })
  );
}

/** The time zone the times of a Route are shown in: its city's, while that is not known the device's. */
export function deviceTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}
