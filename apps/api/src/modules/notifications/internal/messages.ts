import type { NotificationIntent, NotificationKind } from '@promenade/contracts';
import { translate } from '@promenade/i18n';

/** The words of a notification sent by e-mail. */
export interface EmailWords {
  readonly subject: string;
  readonly text: string;
}

/** A share given per mille, as the language writes a percentage: `20,9 %`, `20.9%`. */
function share(locale: string, perMille: number): string {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(perMille / 1000);
}

/** The words of a held run (ADR-0031, point 12). */
function runHeldWords(
  intent: Extract<NotificationIntent, { kind: 'run-held' }>,
  locale: string,
): EmailWords {
  const { payload } = intent;
  const lines = [
    translate(locale, 'notifications.run-held.what', { run: payload.heldRunId }),
    translate(locale, 'notifications.run-held.closures', {
      would: payload.closures.would,
      limit: payload.closures.limit,
    }),
    ...(payload.area === null
      ? []
      : [
          translate(locale, 'notifications.run-held.area', {
            share: share(locale, payload.area.wouldPerMille),
            limit: share(locale, payload.area.limitPerMille),
          }),
        ]),
    '',
    translate(locale, 'notifications.run-held.where', { path: payload.consolePath }),
    '',
    translate(locale, 'notifications.footer'),
  ];
  return {
    subject: translate(locale, 'notifications.run-held.subject', { run: payload.heldRunId }),
    text: `${lines.join('\n')}\n`,
  };
}

/** The words of each kind: a kind added to `contracts` does not compile until it has its own. */
const wordsOfKind: {
  readonly [Kind in NotificationKind]: (
    intent: Extract<NotificationIntent, { kind: Kind }>,
    locale: string,
  ) => EmailWords;
} = { 'run-held': runHeldWords };

/**
 * The words of a notification (ADR-0020, point 4): what happened and where
 * to look, from its kind and its payload alone, in the language the
 * configuration names. No identifier but the run's own number and the path
 * of the console is written, and nothing another person wrote.
 */
export function emailWords(intent: NotificationIntent, locale: string): EmailWords {
  return wordsOfKind[intent.kind](intent, locale);
}
