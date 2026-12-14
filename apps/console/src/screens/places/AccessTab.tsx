import {
  type ConsoleHours,
  consoleHoursEndpoint,
  type ConsolePlace,
  type CuratorEdit,
  type HoursConfidence,
} from '@promenade/contracts';
import type { Translator } from '@promenade/i18n';
import { useEffect, useState } from 'react';

import { failureText } from '../../api/ask.ts';
import { useLoaded } from '../../api/use-loaded.ts';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { useSession } from '../../session/session.tsx';
import { Input, Switch } from '../../ui/components/controls.tsx';
import { Details, Form, FormRow } from '../../ui/components/forms.tsx';
import { Block, Group, Quiet } from '../../ui/components/layout.tsx';
import { Tag } from '../../ui/components/marks.tsx';
import { Fortnight, Notice } from '../../ui/components/records.tsx';
import { From } from './From.tsx';
import { type Draft, valueNow } from './place-draft.ts';
import { languageName, NAME_MARKS, nameOf } from './words.ts';

/** How long the preview waits for the next letter of the hours before it asks. */
const TYPING_MS = 400;
const DAY_MS = 86_400_000;

interface HoursValue {
  readonly openingHours: string;
  readonly hoursConfidence: HoursConfidence;
}

const hoursOf = (value: unknown): HoursValue | null =>
  typeof value === 'object' && value !== null && 'openingHours' in value
    ? (value as HoursValue)
    : null;

/** Minutes since the local midnight of an instant, by the clock of a zone. */
function minutesIn(zone: string, instant: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(instant)
    .reduce<Record<string, string>>((all, part) => ({ ...all, [part.type]: part.value }), {});
  return Number(parts['hour'] ?? 0) * 60 + Number(parts['minute'] ?? 0);
}

/** The day of an instant by the clock of a zone, `YYYY-MM-DD`. */
const dayIn = (zone: string, instant: number) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);

/** The fourteen days of the hours, each with its open parts in minutes of the day, as the planner sees them. */
export function daysOfHours(translator: Translator, hours: ConsoleHours) {
  const { t } = translator;
  const zone = hours.timeZone ?? 'UTC';
  const first = Date.parse(`${hours.firstDay}T12:00:00Z`);
  const today = dayIn(zone, Date.now());
  return Array.from({ length: hours.days }, (_, index) => {
    const noon = first + index * DAY_MS;
    const day = dayIn('UTC', noon);
    const label = new Intl.DateTimeFormat(translator.locale, {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
    }).format(noon);
    if (hours.intervals === null) {
      return { label, note: t('console.access.day-unknown'), is: 'unknown' as const };
    }
    const parts = hours.intervals
      .filter(
        (interval) =>
          dayIn(zone, interval.opensAt * 1000) === day ||
          dayIn(zone, interval.closesAt * 1000 - 1) === day,
      )
      .map((interval) => {
        const opens =
          dayIn(zone, interval.opensAt * 1000) === day
            ? minutesIn(zone, interval.opensAt * 1000)
            : 0;
        const closes =
          dayIn(zone, interval.closesAt * 1000 - 1) === day
            ? minutesIn(zone, interval.closesAt * 1000) || 1440
            : 1440;
        return [opens, closes] as const;
      });
    const note =
      parts.length === 0
        ? t('console.access.day-closed')
        : parts
            .map(([from, to]) =>
              t('console.access.day-open', {
                from: `${String(Math.floor(from / 60)).padStart(2, '0')}:${String(from % 60).padStart(2, '0')}`,
                to: `${String(Math.floor(to / 60)).padStart(2, '0')}:${String(to % 60).padStart(2, '0')}`,
              }),
            )
            .join(', ');
    return {
      label,
      open: parts,
      note,
      ...(parts.length === 0
        ? { is: 'off' as const }
        : day === today
          ? { is: 'today' as const }
          : {}),
    };
  });
}

/**
 * The part "Access Rules" of the page of a Place (`console-place--access`,
 * D-04): its names with their marks, its hours with the confidence, its price
 * and ticket, the hours resolved over two weeks as the planner sees them —
 * of the hours being typed, before they are saved — and the rules of the
 * Territories above it.
 */
export function AccessTab({
  place,
  draft,
  me,
  onEdit,
}: {
  readonly place: ConsolePlace;
  readonly draft: Draft;
  readonly me: string | null;
  readonly onEdit: (edit: CuratorEdit) => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const now = (attribute: string) => valueNow(place, draft, attribute);
  const from = (attribute: string) => (
    <From place={place} attribute={attribute} me={me} edited={draft.has(attribute)} />
  );

  const hours = hoursOf(now('openingHours'));
  const [typed, setTyped] = useState(hours?.openingHours ?? '');
  const [asked, setAsked] = useState<string | undefined>(undefined);
  const edited = draft.has('openingHours');

  // The preview asks once the Curator stops typing; with nothing changed, the Place's own hours.
  useEffect(() => {
    const waiting = window.setTimeout(() => {
      setAsked(edited ? typed : undefined);
    }, TYPING_MS);
    return () => {
      window.clearTimeout(waiting);
    };
  }, [typed, edited]);

  const resolved = useLoaded(`hours ${place.placeId} ${asked ?? ''}`, (signal) =>
    session.ask(
      consoleHoursEndpoint,
      { params: { placeId: place.placeId }, query: { openingHours: asked } },
      signal,
    ),
  );

  const price = now('price') as { amountMinor: number; currency: string } | null;
  const ticket = now('ticketRequired');
  const [amount, setAmount] = useState(price === null ? '' : String(price.amountMinor / 100));
  const [currency, setCurrency] = useState(price?.currency ?? '');
  /** A price is an amount in a currency, in its smallest unit; an empty amount is no price known. */
  const priced = (written: string, code: string) => {
    const minor = Math.round(Number(written) * 100);
    if (written.trim() === '') {
      onEdit({ attribute: 'price', value: null });
    } else if (Number.isFinite(minor) && minor >= 0 && /^[A-Z]{3}$/.test(code)) {
      onEdit({ attribute: 'price', value: { amountMinor: minor, currency: code } });
    }
  };

  return (
    <>
      <Block title={t('console.access.names')} note={t('console.access.names-note')}>
        <Form>
          {place.languages.map((language) => {
            const held = now(`name:${language}`) as {
              name: string;
              origin: keyof typeof NAME_MARKS;
            } | null;
            const mark = held === null ? null : NAME_MARKS[held.origin];
            return (
              <FormRow
                key={language}
                label={languageName(locale, language)}
                control={
                  <Group>
                    <Input
                      name={t('console.access.name-in', {
                        language: languageName(locale, language),
                      })}
                      value={held?.name ?? ''}
                      onChange={(value) => {
                        onEdit({
                          attribute: 'name',
                          locale: language,
                          value: value.trim() === '' ? null : value,
                        });
                      }}
                    />
                    {mark === null ? null : (
                      <Tag label={t(mark.key)} is={mark.is} icon={mark.icon} />
                    )}
                  </Group>
                }
                from={from(`name:${language}`)}
              />
            );
          })}
        </Form>
      </Block>
      <Block title={t('console.access.hours')}>
        <Form>
          <FormRow
            label={t('console.access.hours-as-map')}
            control={
              <Group>
                <Input
                  name={t('console.access.hours-field')}
                  value={typed}
                  hint={t('console.access.hours-none')}
                  onChange={(value) => {
                    setTyped(value);
                    onEdit({
                      attribute: 'openingHours',
                      value:
                        value.trim() === ''
                          ? null
                          : { openingHours: value.trim(), hoursConfidence: 'known' },
                    });
                  }}
                />
                {resolved.loaded.kind === 'ready' ? (
                  <Tag
                    label={t(
                      resolved.loaded.value.confidence === 'known'
                        ? 'console.access.hours-known'
                        : 'console.access.hours-unknown',
                    )}
                    is={resolved.loaded.value.confidence === 'known' ? 'ok' : 'warn'}
                  />
                ) : null}
              </Group>
            }
            from={from('openingHours')}
          />
          <FormRow
            label={t('console.access.price')}
            control={
              <Group>
                <Input
                  name={t('console.access.price-field', { currency })}
                  type="number"
                  value={amount}
                  hint={t('console.access.price-none')}
                  onChange={(value) => {
                    setAmount(value);
                    priced(value, currency);
                  }}
                />
                <Input
                  name={t('console.access.currency')}
                  value={currency}
                  hint={t('console.access.currency-hint')}
                  onChange={(value) => {
                    const code = value.toUpperCase().slice(0, 3);
                    setCurrency(code);
                    priced(amount, code);
                  }}
                />
                <Switch
                  name={t('console.access.ticket')}
                  label={t('console.access.ticket')}
                  on={ticket === true}
                  onToggle={(on) => {
                    onEdit({ attribute: 'ticketRequired', value: on });
                  }}
                />
              </Group>
            }
            from={from('price')}
          />
        </Form>
      </Block>
      <Block
        title={t('console.access.fortnight')}
        {...(resolved.loaded.kind === 'ready'
          ? {
              note: resolved.loaded.value.proposed
                ? t('console.access.fortnight-preview')
                : t('console.access.fortnight-note', {
                    date: translator.date(
                      Date.parse(`${resolved.loaded.value.firstDay}T12:00:00Z`),
                      'UTC',
                      'short',
                    ),
                  }),
            }
          : {})}
      >
        {resolved.loaded.kind === 'ready' ? (
          <Fortnight
            name={t('console.access.fortnight')}
            days={daysOfHours(translator, resolved.loaded.value)}
          />
        ) : resolved.loaded.kind === 'failed' ? (
          <Notice is="stop" lead={failureText(translator, resolved.loaded.code)} />
        ) : (
          <Quiet>{t('console.place.loading')}</Quiet>
        )}
      </Block>
      {resolved.loaded.kind === 'ready' && resolved.loaded.value.levels.length > 1 ? (
        <Block title={t('console.access.levels')} note={t('console.access.levels-note')}>
          <Details
            items={[
              ...resolved.loaded.value.levels.slice(1).map((level) => ({
                label: t('console.territory'),
                value: t('console.access.level-hours', {
                  name: nameOf(level.place.names, locale),
                  hours: level.openingHours ?? t('console.places.hours-unknown'),
                }),
              })),
              {
                label: t('console.access.result'),
                value: t(
                  resolved.loaded.value.intervals === null
                    ? 'console.access.result-unknown'
                    : 'console.access.result-value',
                ),
              },
            ]}
          />
        </Block>
      ) : null}
      <Notice lead={t('console.access.notice-lead')} rest={t('console.access.notice-rest')} />
    </>
  );
}
