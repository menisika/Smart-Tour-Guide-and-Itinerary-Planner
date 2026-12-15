import {
  type AppliedReason,
  attributeChangeOf,
  type AttributeValue,
  type ChangeRecord,
  type ChangeSort,
  type WaitingReason,
} from '@promenade/contracts';

import { originKeyOf, STRUCTURAL_ATTRIBUTES } from '../changes/attributes.ts';
import type { LowRiskChanges } from './low-risk.ts';

/** Whether a key of the tags is a contact: listed, or begun by a listed prefix that ends in `:`. */
function isContactKey(key: string, contactKeys: readonly string[]): boolean {
  return contactKeys.some((listed) =>
    listed.endsWith(':') ? key.startsWith(listed) : key === listed,
  );
}

function tagsOf(value: AttributeValue): Readonly<Record<string, string>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Readonly<Record<string, string>>)
    : {};
}

/** The keys on which two values of the tags differ. */
function differingTags(from: AttributeValue, to: AttributeValue): string[] {
  const a = tagsOf(from);
  const b = tagsOf(to);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => a[key] !== b[key]);
}

/**
 * What a change does, as the queue groups it (S1.3-08): a closure or a
 * reopening, a change of kind, of hours, of contacts — the tags, where only a
 * website, a telephone or an address differ —, of a name, of where the Place
 * stands, or another attribute.
 */
export function sortOf(record: ChangeRecord, contactKeys: readonly string[]): ChangeSort {
  const { subject } = record;
  if (subject.kind === 'closed') return 'closure';
  if (subject.kind === 'reopened') return 'reopening';
  const change = attributeChangeOf(subject);
  if (change === null) return 'other';
  const { attribute } = change;
  if (attribute === 'kindId') return 'kind';
  if (attribute === 'openingHours') return 'hours';
  if (attribute.startsWith('name:')) return 'name';
  if (attribute === 'location' || attribute === 'boundary' || attribute === 'entrances') {
    return 'location';
  }
  if (attribute === 'tags') {
    const differing = differingTags(change.from, change.to);
    if (differing.length > 0 && differing.every((key) => isContactKey(key, contactKeys))) {
      return 'contacts';
    }
  }
  return 'other';
}

function hoursText(value: AttributeValue): string | null {
  const hours = value as { openingHours?: unknown } | null;
  return typeof hours?.openingHours === 'string' ? hours.openingHours.trim().toLowerCase() : null;
}

function isLocalName(value: AttributeValue): boolean {
  return (value as { local?: unknown } | null)?.local === true;
}

/**
 * Whether a Proposed Change is of low risk (ADR-0031, point 13), by the rules
 * kept as data: its sort is listed with its kind of origin; a name is not the
 * local one, before or after; hours do not say the Place is closed.
 */
export function isLowRisk(record: ChangeRecord, sort: ChangeSort, rules: LowRiskChanges): boolean {
  if (rules.never.includes(sort)) return false;
  const rule = rules.lowRisk.find((one) => one.sort === sort);
  if (rule === undefined) return false;
  if (!(rule.origins as readonly string[]).includes(record.origin.kind)) return false;
  const change = attributeChangeOf(record.subject);
  if (change === null) return false;
  if (sort === 'name' && rule.localName !== true) {
    if (isLocalName(change.from) || isLocalName(change.to)) return false;
  }
  if (sort === 'hours') {
    const to = hoursText(change.to);
    if (to !== null && rules.hoursSayingClosed.includes(to)) return false;
  }
  return true;
}

/**
 * The group of the queue a change is in: its run and its sort, or — written
 * by no run, as a Freshness Check of a page, a Correction or a rule writes —
 * its origin and its sort.
 */
export function groupIdOf(record: ChangeRecord, sort: ChangeSort): string {
  return `${record.runId ?? originKeyOf(record.origin)}:${sort}`;
}

/** What a decision about a Proposed Change is read from, as the Place stands now. */
export interface WaitingSituation {
  readonly attribute: string | null;
  /** The value the attribute holds. */
  readonly current: AttributeValue;
  /** A Curator set the current value: by an edit, or by accepting a proposal. */
  readonly setByCurator: boolean;
  /** The Place has a decision of a Curator, or a Route or a Visit refers to it. */
  readonly protected: boolean;
  readonly openedArea: boolean;
}

/**
 * Why a Proposed Change waits for a Curator: the row of the routing table of
 * ADR-0031, point 11 (`decideOffer`) that proposes it, read in its order.
 */
export function waitingReasonOf(record: ChangeRecord, situation: WaitingSituation): WaitingReason {
  const kind = record.origin.kind;
  const structural = situation.attribute !== null && STRUCTURAL_ATTRIBUTES.has(situation.attribute);
  if (kind === 'correction') return 'correction';
  if (situation.setByCurator) return 'set-by-curator';
  if (kind === 'freshness-check') return 'read-from-page';
  if (structural && situation.protected && situation.current !== null) return 'protected-place';
  if (structural && situation.openedArea) return 'opened-area';
  return 'disagreement';
}

/** Why a change was applied without a person (`PLC-13`), by the rows of the routing table. */
export function appliedReasonOf(record: ChangeRecord, openedArea: boolean): AppliedReason {
  const kind = record.origin.kind;
  if (kind === 'derived' || kind === 'preparation') return 'derived';
  const change = attributeChangeOf(record.subject);
  if (change !== null && change.from === null) return 'filled-empty';
  if (change !== null && STRUCTURAL_ATTRIBUTES.has(change.attribute) && !openedArea) {
    return 'unwatched-area';
  }
  return 'same-source';
}
