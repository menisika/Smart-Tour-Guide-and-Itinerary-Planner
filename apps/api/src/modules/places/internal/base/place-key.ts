/**
 * The identifier of a Place — and of an Entrance — is issued by the database
 * as a whole number that only grows, and leaves the module as its decimal
 * text: outside, an identifier is an open string (`packages/contracts`).
 *
 * A text that is not such a number is the identifier of nothing. It is told
 * apart here, so that it never reaches a statement: a value the database
 * cannot read as a number would abort the transaction it arrives in.
 */
const ISSUED_KEY = /^[1-9][0-9]{0,17}$/;

/** The identifier as the database keeps it, or `null` when it cannot be one of ours. */
export function issuedKeyOf(identifier: string): string | null {
  return ISSUED_KEY.test(identifier) ? identifier : null;
}
