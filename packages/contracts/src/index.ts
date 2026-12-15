/**
 * Schemas and types shared by the API and every client (ADR-0025).
 *
 * Every request, response, journal entry and event is to be defined here once.
 * The server validates against these schemas at its boundary and clients take
 * their types from them. Only the first few shapes exist so far.
 */
export * from './audit.ts';
export * from './city-version.ts';
export * from './client-version.ts';
export * from './compatibility.ts';
export * from './console-changes.ts';
export * from './console-sources.ts';
export * from './console.ts';
export * from './endpoints.ts';
export * from './errors.ts';
export * from './health.ts';
export * from './internal-roles.ts';
export * from './journal-sender.ts';
export * from './journal.ts';
export * from './knowledge.ts';
export * from './locale.ts';
export * from './photos.ts';
export * from './notifications.ts';
export * from './party.ts';
export * from './place-changes.ts';
export * from './places.ts';
export * from './planning-editing.ts';
export * from './planning-party.ts';
export * from './planning-rules.ts';
export * from './planning-wire.ts';
export * from './planning.ts';
export * from './route-pages.ts';
export * from './route-runs.ts';
export * from './saved-routes.ts';
export * from './scheduler.ts';
export * from './themes.ts';
export * from './travel-transfer.ts';
