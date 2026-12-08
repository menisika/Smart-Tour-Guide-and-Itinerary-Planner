/**
 * What a kind of entry gives the suite: how to write a script of its actions
 * and how to check the server against it. The kinds themselves are listed in
 * `registry.ts`.
 */
import type { JournalEntryDraft, PlannedRoute, PlanningProblem } from '@promenade/contracts';

import type { Random } from './random.ts';

/**
 * An option as the server offered it, with what its edits are computed with
 * (`OfferedRoute`): a version saved from it starts as this Route, and the
 * edits of that version are computed from it as the device computes them.
 */
export interface OfferedGround {
  readonly route: PlannedRoute;
  readonly problem: PlanningProblem;
}

/** A Route request the server stored, which a saved option names. */
export interface StoredRequest {
  readonly requestId: string;
  /** How many options it offered: the option numbers 0 to `options - 1`. */
  readonly options: number;
  /**
   * Each option as offered, by its number; `null` for one offered without
   * what its edits are computed with. Without them a script edits nothing.
   */
  readonly grounds?: readonly (OfferedGround | null)[];
  /**
   * The Route Page of a Route another person saved from its option 0, which
   * a script takes copies of (`route.copied`, S1.2-04): its address and the
   * version it shows.
   */
  readonly shared?: { readonly pageId: string; readonly versionId: string };
}

/** What a kind is told when it proposes an action. */
export interface ScriptContext {
  readonly random: Random;
  /**
   * The instant of the action, in whole seconds since the Unix epoch:
   * strictly later than every action before it in the script, on any device,
   * so that "the later one wins" never depends on the order of arrival.
   */
  readonly now: number;
  /** The device that takes the action: 0, 1… */
  readonly device: number;
  readonly requests: readonly StoredRequest[];
}

/**
 * A difference between what the server holds and what the script says it
 * must hold: an action that did not arrive, one that arrived twice, or
 * anything else that is not as written.
 */
export interface Discrepancy {
  readonly kind: 'lost' | 'duplicated' | 'wrong';
  readonly what: string;
}

/** Reads the API as the person of the script, straight, with no fault on the way. */
export interface ServerReader {
  get(path: string): Promise<{ readonly status: number; readonly body: unknown }>;
}

/**
 * One kind of entry. `State` is what the server must hold once every action
 * of a script has arrived; `Action` is what a person did, which becomes one
 * entry of the journal.
 */
export interface EntryKind<State, Action> {
  readonly name: string;
  /** The types of entry it writes, of `journalEntryPayloadSchemas`. */
  readonly entryTypes: readonly string[];
  /** How often its actions are chosen beside those of the other kinds, in whole parts. */
  readonly weight: number;
  initial(): State;
  /** An action a person could take now, or `null` when none can be taken. */
  propose(state: State, context: ScriptContext): Action | null;
  /** The entry the device writes for it. */
  draft(action: Action): JournalEntryDraft;
  /** Brings `state` to what the server must hold once `action` has arrived. */
  apply(state: State, action: Action): void;
  /** Compares the server with `state`. */
  verify(state: State, server: ServerReader): Promise<Discrepancy[]>;
}

/** A kind whose state and actions are opaque, as the registry keeps them. */
export type AnyEntryKind = EntryKind<unknown, unknown>;

/** Erases the types of a kind, so that kinds of different shapes share one list. */
export function defineEntryKind<State, Action>(kind: EntryKind<State, Action>): AnyEntryKind {
  return kind;
}
