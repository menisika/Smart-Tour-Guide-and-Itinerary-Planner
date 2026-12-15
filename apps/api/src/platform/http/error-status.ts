import type { ErrorCode } from '@promenade/contracts';

/**
 * The HTTP status of every code of the registry. The record is complete by
 * type: a code added to `contracts` does not compile until it has a status
 * here.
 */
export const errorStatus: Readonly<Record<ErrorCode, number>> = {
  'request.invalid': 400,
  'request.not-found': 404,
  'request.too-large': 413,
  'request.too-many': 429,
  'client.version-missing': 400,
  'client.version-invalid': 400,
  // The status for "this client must be updated"; every client reads the code.
  'client.update-required': 426,
  'access.unauthenticated': 401,
  'access.refused': 403,
  'server.unexpected': 500,
  'server.busy': 503,

  // Planning (`packages/contracts/src/planning.ts`). The endpoints come with
  // `S1.1-07`, which may revisit these.
  'planning.invalid-request': 400,
  'planning.travel-mode-not-offered': 422,
  'planning.city-not-published': 422,
  'planning.outside-any-city': 422,
  'planning.unknown-place': 422,
  // The server could not answer in its time; like `server.busy`, it may on another try.
  'planning.timed-out': 503,

  // Places (`packages/contracts/src/city-version.ts`).
  'places.city-unknown': 404,
  'places.city-not-published': 409,

  // Runs of Route requests (`packages/contracts/src/route-runs.ts`).
  'planning.run-unknown': 404,

  // Saved Routes (`packages/contracts/src/saved-routes.ts`). A Route or a
  // version of another person is answered as one that does not exist.
  'planning.route-unknown': 404,
  'planning.route-version-unknown': 404,
  'planning.route-request-unknown': 422,
  'planning.route-copy-invalid': 422,

  // Route Pages (`packages/contracts/src/route-pages.ts`): a page that never
  // was, and one whose Route its person deleted (`EDT-7`).
  'planning.route-page-unknown': 404,
  'planning.route-page-deleted': 410,

  // The Party (`packages/contracts/src/party.ts`): a link replaced is gone for
  // good, as a deleted Route Page is; a full Party and options planned again
  // conflict with what is asked.
  'knowledge.place-unknown': 404,
  'party.invitation-unknown': 404,
  'party.invitation-replaced': 410,
  'party.outing-unknown': 404,
  'party.not-organizer': 403,
  'party.full': 409,
  'party.member-unknown': 404,
  'party.options-changed': 409,
  'party.option-unknown': 404,
  'party.not-deciding': 409,
  'party.agreed': 409,

  // Editing a saved Route (`packages/contracts/src/planning-editing.ts`).
  'planning.route-edit-invalid': 422,
  'planning.route-edit-unknown': 422,
  // The device and the server computed two Routes from one edit: a defect, never the person's.
  'planning.route-edit-mismatch': 409,

  // The journal (`packages/contracts/src/journal.ts`): codes of a single entry
  // in the acknowledgement, never of a whole answer today.
  'journal.entry-kind-unhandled': 422,
  'journal.entry-version-unknown': 422,
  'journal.entry-invalid': 422,

  // The console (`packages/contracts/src/console.ts`).
  'console.place-unknown': 404,
  'console.city-unknown': 404,
  'console.change-unknown': 404,
  // The Place is still there, merged into another: what is asked conflicts with that.
  'console.place-merged': 409,
  'console.edit-refused': 422,
  'console.undo-refused': 409,
  'console.merge-refused': 409,
  'console.split-refused': 409,
  'console.change-decided': 409,
  'console.group-refused': 409,
  'console.held-run-unknown': 404,
  'console.held-run-decided': 409,
  'console.check-unknown': 404,
  'console.reading-unknown': 404,
  'console.reading-decided': 409,
  'console.hours-unreadable': 422,

  // The scheduler (`packages/contracts/src/scheduler.ts`).
  'scheduler.launch-unknown': 404,
  // Only the worker and the jobs registered for launching are started over the API.
  'scheduler.job-unknown': 422,
};
