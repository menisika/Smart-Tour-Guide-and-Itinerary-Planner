/**
 * The member tokens this device or browser holds, one per Outing whose
 * Invitation it answered (`PTY-3`): a Participant has no account, and the
 * token is what speaks for them to their Party. Keyed by the Outing rather
 * than by the link, so that a replaced link still finds the member.
 */
export interface MemberTokens {
  get(outingId: string): Promise<string | null>;
  put(outingId: string, memberToken: string): Promise<void>;
  forget(outingId: string): Promise<void>;
}
