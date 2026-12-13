import type { EntryEdit, RouteVersion, SavedRoutes } from '@promenade/contracts';

import type { CopySource } from './saved-route';

/**
 * The saved Routes of this device, wherever they lie: the device database on
 * a phone (`device-collection.ts`), the local storage of the browser on the
 * web (`browser-collection.ts`). Every action is kept first and told to the
 * server after — through the journal on a phone, straight on the web — so
 * that none of them waits for a network, and a saved Route opens with none
 * (`ACC-2`).
 */
export interface RouteCollection {
  /**
   * Keeps a version, and with it the Route when this is its first: a version
   * made from an option the server offered (`firstVersionOfOption`), or —
   * with `edit` — one an edit made of its parent (S1.2-02), told to the server
   * as that edit. The same version kept again changes nothing. Fails when the
   * place cannot be written.
   */
  save(version: RouteVersion, edit?: EntryEdit): Promise<void>;
  /**
   * Keeps a copy of a Route someone shared (`CAT-1`): `version` is the first
   * version of a new Route, made by `copiedVersionOf` from the version the
   * Route Page showed, and the server is told where it came from, so that it
   * makes the same copy. The same version kept again changes nothing.
   */
  copy(version: RouteVersion, from: CopySource): Promise<void>;
  /** The collection: the Route saved last first. A deleted Route is not in it. */
  collection(): Promise<SavedRoutes>;
  /** The version a Route opens as; `null` for a Route that is unknown or deleted. */
  open(routeId: string): Promise<RouteVersion | null>;
  /** Every version of a Route, deleted or not, the oldest first. */
  versions(routeId: string): Promise<readonly RouteVersion[]>;
  /**
   * Gives a Route a name, or takes its name away with `null`. `unknown` for
   * a Route that is not in the collection; `unchanged` when it had that name.
   */
  rename(routeId: string, name: string | null): Promise<'renamed' | 'unchanged' | 'unknown'>;
  /**
   * Takes a Route out of the collection. Its versions stay. `unknown` for a
   * Route that is not in the collection.
   */
  remove(routeId: string): Promise<'deleted' | 'unknown'>;
  /**
   * Takes in the walking lines the server drew (`RTE-19`; ADR-0009, point 5):
   * every version of the Route — of every Route of the collection when left
   * out — that holds a leg without its line, and that the server holds — its
   * action no longer waits to be sent —, is read from the server, and keeps
   * the server's line of each leg it lacked. Nothing else of it changes, and
   * no version and no action is made (`EDT-8`). A read that fails changes
   * nothing, and the next call asks again. Gives the versions that changed,
   * and tells them to `onLinesTaken`. Never throws.
   */
  takeLines(routeId?: string): Promise<readonly RouteVersion[]>;
}
