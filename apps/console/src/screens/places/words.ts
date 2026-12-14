import type {
  AttributeValue,
  ChangeOrigin,
  ChangeRef,
  ConsolePlace,
  InternalRole,
  KeyPlaceHow,
  PlaceName,
  PlaceStatus,
} from '@promenade/contracts';
import type { MessageKey, Translator } from '@promenade/i18n';

import type { IconName } from '../../ui/icons.generated.ts';
import type { Tone } from '../../ui/components/marks.tsx';

/**
 * How the console says what the base holds: the name of a kind, a status, a
 * role; where a value came from; a value of an attribute in words. Nothing
 * here shows an identifier where a person reads (`docs/ui-rules.md`, 7.1).
 */

const KIND_KEYS: Readonly<Record<string, MessageKey>> = {
  sight: 'console.kind.sight',
  nature: 'console.kind.nature',
  venue: 'console.kind.venue',
  market: 'console.kind.market',
  'memorial-plaque': 'console.kind.memorial-plaque',
  lodging: 'console.kind.lodging',
  entertainment: 'console.kind.entertainment',
  'entertainment-by-session': 'console.kind.entertainment-by-session',
};

/** A kind by its name in the language; a kind the catalogue does not know yet is "another kind". */
export const kindName = (t: Translator['t'], kindId: string): string =>
  t(KIND_KEYS[kindId] ?? 'console.kind.other');

/** The sign of a kind, as the design system draws it (`kindSigns` of `design/system/icons.js`). */
export function kindSign(kindId: string): IconName {
  switch (kindId) {
    case 'nature':
      return 'park';
    case 'venue':
      return 'cup';
    case 'memorial-plaque':
      return 'monument';
    case 'entertainment':
    case 'entertainment-by-session':
      return 'theatre';
    case 'market':
      return 'bag';
    case 'lodging':
      return 'building';
    default:
      return 'building';
  }
}

export const STATUS_KEYS: Readonly<Record<PlaceStatus, MessageKey>> = {
  open: 'console.status.open',
  'temporarily-closed': 'console.status.temporarily-closed',
  'permanently-closed': 'console.status.permanently-closed',
  unknown: 'console.status.unknown',
};

/** The tone of a status: a state is never told by colour alone, its words and its sign come with it. */
export const STATUS_TONES: Readonly<Record<PlaceStatus, Tone>> = {
  open: 'ok',
  'temporarily-closed': 'warn',
  'permanently-closed': 'stop',
  unknown: 'quiet',
};

export const ROLE_KEYS: Readonly<Record<InternalRole, MessageKey>> = {
  curator: 'console.role.curator',
  moderator: 'console.role.moderator',
  administrator: 'console.role.administrator',
};

export const ROLE_AS_KEYS: Readonly<Record<InternalRole, MessageKey>> = {
  curator: 'console.role-as.curator',
  moderator: 'console.role-as.moderator',
  administrator: 'console.role-as.administrator',
};

export const KEY_HOW_KEYS: Readonly<Record<KeyPlaceHow, MessageKey>> = {
  views: 'console.key.by.views',
  heritage: 'console.key.by.heritage',
  curator: 'console.key.by.curator',
};

/** The name of a Place in the language of the interface, else its local name, else its first. */
export function nameOf(names: readonly PlaceName[], locale: string): string {
  return (
    names.find((name) => name.locale === locale)?.name ??
    names.find((name) => name.local)?.name ??
    names[0]?.name ??
    ''
  );
}

/** The Source a record of it was read from, by what its record says: the map, Wikidata, or another. */
export function sourceKey(sourceRecord: string | null): MessageKey {
  if (sourceRecord === null) return 'console.from.source';
  if (/^(node|way|relation)\//.test(sourceRecord)) return 'console.from.map';
  if (/^Q[1-9][0-9]*$/.test(sourceRecord)) return 'console.from.wikidata';
  return 'console.from.source';
}

/** Who or what said a value, in a word. */
export function whoSaid(
  t: Translator['t'],
  origin: ChangeOrigin,
  sourceRecord: string | null,
  me: string | null,
): string {
  switch (origin.kind) {
    case 'source':
      return t(sourceKey(sourceRecord));
    case 'curator':
      return origin.curatorId !== null && origin.curatorId === me
        ? t('console.from.you')
        : t('console.from.curator');
    case 'derived':
      return t(
        origin.rule === 'transliteration'
          ? 'console.from.transliteration'
          : origin.rule === 'tree'
            ? 'console.from.tree'
            : 'console.from.key-places',
      );
    case 'preparation':
      return t('console.from.preparation');
    case 'correction':
      return t('console.from.correction');
    case 'freshness-check':
      return t('console.from.check');
  }
}

/** A day as the console writes it, from `YYYY-MM-DD`: read at noon so that no zone moves it. */
export function dayText(translator: Translator, day: string): string {
  return translator.date(Date.parse(`${day}T12:00:00Z`), 'UTC', 'short');
}

/**
 * Where a value came from, in two lines: who said it — a Source, a Curator, a
 * rule —, and the licence of a Source's word with the day it was last checked.
 */
export function provenanceOf(
  translator: Translator,
  setBy: ChangeRef | null,
  confirmedBy: ChangeRef | null,
  me: string | null,
): { readonly who: string; readonly when: string | null; readonly said: string } {
  const { t } = translator;
  if (setBy === null) {
    return { who: t('console.from.no-record'), when: null, said: t('console.from.no-record') };
  }
  const who = whoSaid(t, setBy.origin, setBy.sourceRecord, me);
  const checked = dayText(translator, (confirmedBy ?? setBy).checkedOn);
  return {
    who,
    when: setBy.licence === null ? checked : `${setBy.licence} · ${checked}`,
    said: t('console.from.said', {
      who,
      licence: setBy.licence === null ? '' : `, ${setBy.licence}`,
      date: checked,
    }),
  };
}

/** A language by its own name in the language of the interface: `en` is "English". */
export function languageName(locale: string, code: string): string {
  try {
    // A language the browser cannot name is named by its code.
    return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** What an attribute is called, in words. */
export function attributeName(translator: Translator, attribute: string): string {
  const { t } = translator;
  const colon = attribute.indexOf(':');
  if (colon >= 0) {
    const family = attribute.slice(0, colon);
    const member = attribute.slice(colon + 1);
    if (family === 'name')
      return t('console.attribute.name', { language: languageName(translator.locale, member) });
    if (family === 'parking') {
      return t('console.attribute.parking', {
        mode: t(member === 'car' ? 'console.place.parking.car' : 'console.place.parking.bicycle'),
      });
    }
    return t('console.attribute.theme');
  }
  const known: Readonly<Record<string, MessageKey>> = {
    kindId: 'console.attribute.kindId',
    experience: 'console.attribute.experience',
    typicalVisitSeconds: 'console.attribute.typicalVisitSeconds',
    status: 'console.attribute.status',
    parentTerritoryId: 'console.attribute.parentTerritoryId',
    manual: 'console.attribute.manual',
    triggerRadiusMeters: 'console.attribute.triggerRadiusMeters',
    hidden: 'console.attribute.hidden',
    curatorSelected: 'console.attribute.curatorSelected',
    location: 'console.attribute.location',
    boundary: 'console.attribute.boundary',
    entrances: 'console.attribute.entrances',
    tags: 'console.attribute.tags',
    openingHours: 'console.attribute.openingHours',
    price: 'console.attribute.price',
    ticketRequired: 'console.attribute.ticketRequired',
    keyPlace: 'console.attribute.keyPlace',
  };
  return t(known[attribute] ?? 'console.attribute.theme');
}

const isRecord = (value: AttributeValue): value is Readonly<Record<string, AttributeValue>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A value of an attribute in words: a boundary by its points, a name by itself, hours as written. */
export function valueText(
  translator: Translator,
  attribute: string,
  value: AttributeValue,
): string {
  const { t } = translator;
  if (value === null) return t('console.value.none');
  if (typeof value === 'boolean') return t(value ? 'console.value.yes' : 'console.value.no');
  if (attribute === 'kindId' && typeof value === 'string') return kindName(t, value);
  if (attribute === 'status' && typeof value === 'string') {
    return t(value in STATUS_KEYS ? STATUS_KEYS[value as PlaceStatus] : 'console.status.unknown');
  }
  if (attribute === 'experience')
    return t(value === 'inside' ? 'console.place.inside' : 'console.place.outside');
  if (attribute === 'typicalVisitSeconds' && typeof value === 'number') {
    return t('console.value.seconds', { minutes: Math.round(value / 60) });
  }
  if (attribute === 'triggerRadiusMeters' && typeof value === 'number') {
    return t('console.place.radius-value', { meters: value });
  }
  if (attribute === 'boundary' && isRecord(value) && Array.isArray(value['coordinates'])) {
    const rings = value['coordinates'] as unknown as number[][][][];
    const points = rings.reduce((sum, polygon) => sum + (polygon[0]?.length ?? 1) - 1, 0);
    return t('console.value.boundary', { count: points });
  }
  if (attribute === 'entrances' && Array.isArray(value))
    return t('console.value.entrances', { count: value.length });
  if (attribute === 'tags' && isRecord(value))
    return t('console.value.tags', { count: Object.keys(value).length });
  if (attribute.startsWith('theme:') && typeof value === 'number') {
    // A score in fixed point: a thousandth stands for one (`SCORE_SCALE`).
    return (value / 1000).toLocaleString(translator.locale, { minimumFractionDigits: 2 });
  }
  if (attribute === 'keyPlace' && isRecord(value) && typeof value['how'] === 'string') {
    return t(KEY_HOW_KEYS[value['how'] as KeyPlaceHow]);
  }
  if (isRecord(value)) {
    if (typeof value['name'] === 'string') return value['name'];
    if (typeof value['openingHours'] === 'string') return value['openingHours'];
    if (typeof value['amountMinor'] === 'number' && typeof value['currency'] === 'string') {
      return t('console.value.price', {
        amount: (value['amountMinor'] / 100).toLocaleString(translator.locale),
        currency: value['currency'],
      });
    }
    if (typeof value['latitude'] === 'number') return t('console.value.point');
  }
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : t('console.value.none');
}

/** The sign of a name's mark: from a Source, generated, transliterated, the Curator's. */
export const NAME_MARKS: Readonly<
  Record<
    PlaceName['origin'],
    { readonly key: MessageKey; readonly is: Tone; readonly icon: IconName }
  >
> = {
  source: { key: 'console.access.name.source', is: 'quiet', icon: 'book' },
  generated: { key: 'console.access.name.generated', is: 'warn', icon: 'warning' },
  transliterated: { key: 'console.access.name.transliterated', is: 'info', icon: 'info' },
  curator: { key: 'console.access.name.curator', is: 'ok', icon: 'edit' },
};

/** The text an attribute holds, or nothing for one that holds another value. */
export const textValue = (value: AttributeValue | undefined): string =>
  typeof value === 'string' ? value : '';

/** Whole metres between two points on the ground. */
export function metresBetween(
  a: { readonly latitude: number; readonly longitude: number },
  b: { readonly latitude: number; readonly longitude: number },
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h)));
}

/** The names of a Place as its attributes hold them, local first. */
export function namesOf(place: ConsolePlace) {
  return Object.entries(place.attributes)
    .filter(([attribute]) => attribute.startsWith('name:'))
    .flatMap(([attribute, held]) => {
      const value = held.value;
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
      return [
        {
          locale: attribute.slice('name:'.length),
          name: typeof value['name'] === 'string' ? value['name'] : '',
          origin: value['origin'] as 'source' | 'transliterated' | 'generated' | 'curator',
          local: value['local'] === true,
        },
      ];
    })
    .sort((a, b) => Number(b.local) - Number(a.local));
}
