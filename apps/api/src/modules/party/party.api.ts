import type { InvitationReader } from '@promenade/contracts';

/**
 * The public interface of the party module (S1.11-01; `PTY-1…12`).
 *
 * The module keeps an Outing as its Organizer planned it, with its Party:
 * the Invitation, the members and their answers, the options planned for
 * them, the votes and the Organizer's choice, in the Postgres schema `party`
 * (specification §3.5 and §4.8). It serves the Party's endpoints itself;
 * what the rest of the API reads of it is the Invitation as the public web
 * renders it, without a request over the network.
 *
 * The Outing as a device walks it — its lifecycle and its Visits — is the
 * `outings` module's, which `S1.6-02` builds; an Outing of a Party starts
 * from the Route its Organizer chose, a saved Route like any other.
 */
export const INVITATIONS_API = Symbol('InvitationsApi');

/** What an Invitation page shows, as a visitor with the link reads it (`InvitationReader` of `contracts`). */
export type InvitationsApi = InvitationReader;
