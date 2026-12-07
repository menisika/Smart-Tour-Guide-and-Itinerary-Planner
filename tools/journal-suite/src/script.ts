/**
 * A script: what one person does on one or two phones, when each phone's
 * sender runs, and what goes wrong on the way — all chosen from a seed.
 *
 * The actions come from the kinds of `registry.ts`. Each kind also keeps
 * what the server must hold once every action has arrived, which is what the
 * script is checked against.
 */
import type { JournalEntryDraft } from '@promenade/contracts';

import type { AnyEntryKind, StoredRequest } from './entry-kind.ts';
import { type Random, seededRandom } from './random.ts';

/** What can go wrong with one batch on its way. */
export type Fault =
  /** The request never reaches the server; the phone gets no answer. */
  | { readonly kind: 'drop-request' }
  /** The server applies the batch, and its answer is lost. */
  | { readonly kind: 'cut-answer' }
  /** The request waits a little before it goes on. */
  | { readonly kind: 'delay'; readonly milliseconds: number }
  /**
   * The request waits longer than the phone does: the phone gives up, and the
   * server applies the batch later, with nobody to read its answer.
   */
  | { readonly kind: 'stall' }
  /** The request reaches the server twice; the phone reads the second answer. */
  | { readonly kind: 'duplicate-request' }
  /** The phone's process is killed while its request is on the way, before the server has it. */
  | { readonly kind: 'kill-device-before-server' }
  /** The server applies the batch, and the phone's process is killed before the answer arrives. */
  | { readonly kind: 'kill-device-after-server' }
  /**
   * The answer arrives, and the phone's process is killed a moment later —
   * perhaps while it removes the entries the answer covers.
   */
  | { readonly kind: 'kill-device-after-answer'; readonly milliseconds: number }
  /**
   * The API's process is killed while the batch is being handled; `offset`
   * is when the kill is ordered, in milliseconds after the request goes on —
   * negative for before, where the kill takes long to land.
   */
  | { readonly kind: 'kill-server-mid-batch'; readonly offset: number };

export type FaultKind = Fault['kind'];

export type ScriptStep =
  /** The person does something on a phone: the phone writes it to its journal. */
  | {
      readonly kind: 'act';
      readonly device: number;
      readonly entryKind: string;
      readonly draft: JournalEntryDraft;
    }
  /** One pass of a phone's sender, with batches of at most `batchSize` entries. */
  | { readonly kind: 'send'; readonly device: number; readonly batchSize: number };

export interface Script {
  readonly seed: number;
  readonly devices: number;
  readonly steps: readonly ScriptStep[];
  /** The fault of the n-th batch that leaves a phone, counted from 0; the others go through. */
  readonly faults: ReadonlyMap<number, Fault>;
  /** Per kind, by its name: what the server must hold once every action has arrived. */
  readonly expected: ReadonlyMap<string, unknown>;
}

export interface ScriptOptions {
  readonly seed: number;
  readonly kinds: readonly AnyEntryKind[];
  readonly requests: readonly StoredRequest[];
  /** At most this many actions; at least one. */
  readonly maxActions: number;
  /** In how many batches of a hundred a fault is injected. */
  readonly faultPercent: number;
  /** In how many scripts of a hundred the API's process is killed once. */
  readonly serverKillPercent: number;
  /** The window of the order to kill the API, relative to the request going on. */
  readonly serverKillOffsets: readonly [number, number];
  /** The instant of the first action, in whole seconds since the Unix epoch. */
  readonly firstInstant: number;
}

/** Faults of the network and of the phone's process, and their weights. */
const FAULTS: readonly { readonly weight: number; readonly make: (random: Random) => Fault }[] = [
  { weight: 4, make: () => ({ kind: 'drop-request' }) },
  { weight: 5, make: () => ({ kind: 'cut-answer' }) },
  { weight: 3, make: (random) => ({ kind: 'delay', milliseconds: random.int(5, 80) }) },
  { weight: 1, make: () => ({ kind: 'stall' }) },
  { weight: 3, make: () => ({ kind: 'duplicate-request' }) },
  { weight: 2, make: () => ({ kind: 'kill-device-before-server' }) },
  { weight: 4, make: () => ({ kind: 'kill-device-after-server' }) },
  {
    weight: 3,
    make: (random) => ({ kind: 'kill-device-after-answer', milliseconds: random.int(0, 4) }),
  },
];

/** The batches a script may count; a fault is never planned beyond them. */
const PLANNED_BATCHES = 400;

function pickWeighted<Item extends { readonly weight: number }>(
  random: Random,
  items: readonly Item[],
): Item {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let roll = random.int(1, total);
  for (const item of items) {
    roll -= item.weight;
    if (roll <= 0) return item;
  }
  throw new Error('Weights must be whole numbers above zero.');
}

export function generateScript(options: ScriptOptions): Script {
  if (options.requests.length === 0)
    throw new Error('A script needs a stored Route request to save.');
  const random = seededRandom(options.seed);
  const devices = random.chance(30) ? 2 : 1;
  const states = new Map(options.kinds.map((kind) => [kind.name, kind.initial()]));
  const steps: ScriptStep[] = [];
  let now = options.firstInstant;

  const actions = random.int(1, options.maxActions);
  for (let index = 0; index < actions; index += 1) {
    const device = random.int(0, devices - 1);
    now += random.int(1, 90);
    const kind = pickWeighted(random, options.kinds);
    const state = states.get(kind.name);
    const action = kind.propose(state, { random, now, device, requests: options.requests });
    if (action === null) continue;
    kind.apply(state, action);
    steps.push({ kind: 'act', device, entryKind: kind.name, draft: kind.draft(action) });

    if (random.chance(45)) {
      steps.push({ kind: 'send', device: random.int(0, devices - 1), batchSize: random.int(1, 6) });
    }
  }
  // Most entries leave through the faulty network, not only through the drain after it.
  for (let pass = 0; pass < 2 * devices; pass += 1) {
    steps.push({ kind: 'send', device: pass % devices, batchSize: random.int(1, 6) });
  }

  const faults = new Map<number, Fault>();
  for (let batch = 0; batch < PLANNED_BATCHES; batch += 1) {
    if (random.chance(options.faultPercent))
      faults.set(batch, pickWeighted(random, FAULTS).make(random));
  }
  // Every script meets at least one fault, early.
  const early = random.int(0, 2);
  if (!faults.has(early)) faults.set(early, pickWeighted(random, FAULTS).make(random));
  if (random.chance(options.serverKillPercent)) {
    const [earliest, latest] = options.serverKillOffsets;
    faults.set(random.int(0, 12), {
      kind: 'kill-server-mid-batch',
      offset: random.int(earliest, latest),
    });
  }

  return { seed: options.seed, devices, steps, faults, expected: states };
}
