import { PhoneOnly } from './PhoneOnly';

/**
 * The browser runs no Outing (ADR-0007, point 1; `OUT-20`): the page of the
 * device check says where it runs, and the public web carries none of its
 * engine.
 */
export function OutingCheckScreen(_props: { readonly mapArchive?: string | undefined }) {
  return <PhoneOnly />;
}
