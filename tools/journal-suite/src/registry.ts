/**
 * The kinds of entry the suite exercises, each with what it needs to write a
 * script of actions and to check the server against it.
 *
 * A kind is added by the step that builds the server's handler for it: Route
 * versions (S1.2-01), their edits (S1.2-02) and copies of shared Routes
 * (S1.2-04, in the same kind) now, Outings, Visits and skips with
 * S1.6-03, product events and ratings with S1.8-03, Corrections with
 * S1.8-04. `script.test.ts` fails while a type of entry that the contract
 * accepts belongs to no kind here, so a step cannot add a type without it.
 */
import type { AnyEntryKind } from './entry-kind.ts';
import { routeVersionsKind } from './kinds/route-versions.ts';

export const entryKinds: readonly AnyEntryKind[] = [routeVersionsKind];
