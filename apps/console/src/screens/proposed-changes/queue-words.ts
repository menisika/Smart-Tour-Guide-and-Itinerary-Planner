import {
  type AppliedReason,
  attributeChangeOf,
  type ChangeRecord,
  type ChangeSort,
  type ConsoleSource,
  type WaitingReason,
} from '@promenade/contracts';
import type { MessageKey, Translator } from '@promenade/i18n';

import type { IconName } from '../../ui/icons.generated.ts';
import type { Tone } from '../../ui/components/marks.tsx';
import { attributeName, valueText } from '../places/words.ts';

/**
 * How the queues of the console (S1.3-08) say what they show: the sort of a
 * change, why it waits or why it was applied, the rule behind it, the
 * Freshness Check and the Source by their names. Nothing here shows an
 * identifier where a person reads (`docs/ui-rules.md`, 7.1).
 */

export const SORT_KEYS: Readonly<Record<ChangeSort, MessageKey>> = {
  closure: 'console.changes.sort.closure',
  reopening: 'console.changes.sort.reopening',
  kind: 'console.changes.sort.kind',
  hours: 'console.changes.sort.hours',
  contacts: 'console.changes.sort.contacts',
  name: 'console.changes.sort.name',
  location: 'console.changes.sort.location',
  other: 'console.changes.sort.other',
};

/** The tag of why a change waits for a Curator: the row of the routing table, in a word. */
export const WAITING_KEYS: Readonly<Record<WaitingReason, MessageKey>> = {
  correction: 'console.changes.waiting.correction',
  'set-by-curator': 'console.changes.waiting.set-by-curator',
  'read-from-page': 'console.changes.waiting.read-from-page',
  'protected-place': 'console.changes.waiting.protected-place',
  'opened-area': 'console.changes.waiting.opened-area',
  disagreement: 'console.changes.waiting.disagreement',
};

/** Why it waits, in a sentence. */
export const WHY_KEYS: Readonly<Record<WaitingReason, MessageKey>> = {
  correction: 'console.changes.why.correction',
  'set-by-curator': 'console.changes.why.set-by-curator',
  'read-from-page': 'console.changes.why.read-from-page',
  'protected-place': 'console.changes.why.protected-place',
  'opened-area': 'console.changes.why.opened-area',
  disagreement: 'console.changes.why.disagreement',
};

/** The sign of why it waits: a person, a pencil of a Curator, a page, a shield, the area, two voices. */
export const WAITING_SIGNS: Readonly<Record<WaitingReason, IconName>> = {
  correction: 'flag',
  'set-by-curator': 'edit',
  'read-from-page': 'globe',
  'protected-place': 'shield',
  'opened-area': 'pin',
  disagreement: 'swap',
};

export const APPLIED_KEYS: Readonly<Record<AppliedReason, MessageKey>> = {
  'filled-empty': 'console.changes.applied.filled-empty',
  'same-source': 'console.changes.applied.same-source',
  derived: 'console.changes.applied.derived',
  'unwatched-area': 'console.changes.applied.unwatched-area',
};

export const APPLIED_RULE_KEYS: Readonly<Record<AppliedReason, MessageKey>> = {
  'filled-empty': 'console.changes.rule.filled-empty',
  'same-source': 'console.changes.rule.same-source',
  derived: 'console.changes.rule.derived',
  'unwatched-area': 'console.changes.rule.unwatched-area',
};

/** The tone of a record's state: a state is said in words, with its sign. */
export const STATE_TAGS: Readonly<
  Record<
    ChangeRecord['state'],
    { readonly key: MessageKey; readonly is: Tone; readonly icon: IconName }
  >
> = {
  proposed: { key: 'console.changes.state.proposed', is: 'warn', icon: 'clock' },
  accepted: { key: 'console.changes.state.accepted', is: 'ok', icon: 'check' },
  rejected: { key: 'console.changes.state.rejected', is: 'stop', icon: 'close' },
  applied: { key: 'console.changes.state.applied', is: 'quiet', icon: 'check' },
  superseded: { key: 'console.changes.state.superseded', is: 'quiet', icon: 'swap' },
};

const CHECK_KEYS: Readonly<Record<string, MessageKey>> = {
  map: 'console.check.map',
  wikidata: 'console.check.wikidata',
  popularity: 'console.check.popularity',
  heritage: 'console.check.heritage',
  website: 'console.check.website',
};

/** A Freshness Check by its name; `null` names a gathering started by hand. */
export function checkName(t: Translator['t'], checkId: string | null): string {
  if (checkId === null) return t('console.check.gathering');
  return t(CHECK_KEYS[checkId] ?? 'console.check.other');
}

/** What a Freshness Check reads, in a line. */
export function checkWhat(t: Translator['t'], checkId: string | null): string {
  if (checkId === null) return t('console.check.gathering.what');
  const key = CHECK_KEYS[checkId];
  return key === undefined ? t('console.check.other.what') : t(`${key}.what` as MessageKey);
}

/** The sign of a Freshness Check or of a Source: the map, a book of records, the globe of the web. */
export function checkSign(checkId: string | null): IconName {
  switch (checkId) {
    case 'map':
      return 'map';
    case 'website':
      return 'globe';
    case 'popularity':
      return 'star';
    default:
      return 'book';
  }
}

const POPULARITY_KEYS: Readonly<Record<string, MessageKey>> = {
  qrank: 'console.source.qrank',
  'wikidata-heritage': 'console.source.wikidata-heritage',
  'wikidata-languages': 'console.source.wikidata-languages',
  'wikivoyage-listings': 'console.source.wikivoyage-listings',
  'osm-tags': 'console.source.osm-tags',
};

/** The key of a Source's name: the map, Wikidata, the Places' websites by their role; a Source of popularity by its own. */
function sourceKeyOf(source: Pick<ConsoleSource, 'role' | 'sourceId'>): MessageKey {
  switch (source.role) {
    case 'map':
      return 'console.source.map';
    case 'wikidata':
      return 'console.source.wikidata';
    case 'websites':
      return 'console.source.websites';
    case 'popularity':
      return POPULARITY_KEYS[source.sourceId] ?? 'console.source.popularity';
  }
}

export function sourceName(
  t: Translator['t'],
  source: Pick<ConsoleSource, 'role' | 'sourceId'>,
): string {
  return t(sourceKeyOf(source));
}

export function sourceWhat(
  t: Translator['t'],
  source: Pick<ConsoleSource, 'role' | 'sourceId'>,
): string {
  return t(`${sourceKeyOf(source)}.what` as MessageKey);
}

/**
 * Who said a change, in a word, for the tag of its origin: the Source by
 * what its record is — the map, Wikidata —, a Freshness Check, a
 * Correction, a Curator, a rule.
 */
export function originWord(t: Translator['t'], record: ChangeRecord): string {
  const { origin, evidence } = record;
  switch (origin.kind) {
    case 'source': {
      if (evidence.kind === 'source' && /^Q[1-9][0-9]*$/.test(evidence.recordId))
        return t('console.source.wikidata');
      if (evidence.kind === 'source' && /^(node|way|relation)\//.test(evidence.recordId))
        return t('console.source.map');
      return origin.sourceId === 'wikidata'
        ? t('console.source.wikidata')
        : t('console.from.source');
    }
    case 'freshness-check':
      return checkName(t, origin.checkId);
    case 'correction':
      return t('console.from.correction');
    case 'curator':
      return t('console.from.curator');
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
  }
}

/** The sign of an origin: a book for a Source's record, the globe for a page, a flag for a Correction. */
export function originSign(record: ChangeRecord): IconName {
  switch (record.origin.kind) {
    case 'source':
      return 'book';
    case 'freshness-check':
      return record.origin.checkId === 'website' ? 'globe' : 'clock';
    case 'correction':
      return 'flag';
    case 'curator':
      return 'edit';
    default:
      return 'info';
  }
}

/** What a change does, in a line: "Status: open → closed for good". */
export function changeLine(translator: Translator, record: ChangeRecord): string {
  const change = attributeChangeOf(record.subject);
  if (change === null) {
    if (record.subject.kind === 'confirmed') {
      return `${attributeName(translator, record.subject.attribute)}: ${valueText(
        translator,
        record.subject.attribute,
        record.subject.value,
      )}`;
    }
    return '';
  }
  return `${attributeName(translator, change.attribute)}: ${valueText(
    translator,
    change.attribute,
    change.from,
  )} → ${valueText(translator, change.attribute, change.to)}`;
}

/** The rule a change came by, in a sentence: the table of signals, a page, a Correction, a Curator. */
export function ruleKey(record: ChangeRecord, sort: ChangeSort): MessageKey {
  switch (record.origin.kind) {
    case 'freshness-check':
      return 'console.changes.rule.page';
    case 'correction':
      return 'console.changes.rule.correction';
    case 'curator':
      return 'console.changes.rule.edit';
    case 'derived':
    case 'preparation':
      return 'console.changes.rule.derived';
    case 'source':
      return sort === 'closure' || sort === 'reopening'
        ? 'console.changes.rule.status'
        : 'console.changes.rule.curator';
  }
}

/** A share per mille as a percent of the language, with one decimal: 209 is "20,9 %". */
export function perMilleText(locale: string, perMille: number): string {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: perMille % 10 === 0 ? 0 : 1,
    maximumFractionDigits: 1,
  }).format(perMille / 1000);
}

/** A whole number of the language, with its spaces between thousands. */
export const numberText = (locale: string, value: number): string => value.toLocaleString(locale);

/** The time zone of the person's own clock: the console tells days by it. */
export const ownZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;
