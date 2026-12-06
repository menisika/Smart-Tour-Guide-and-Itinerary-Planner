import type { AppendJournalEntry } from '@promenade/contracts';

/**
 * What the device's saved Routes need of the journal: the function that
 * writes an entry in the transaction of the caller, and the word that an
 * entry was written, which lets the sender run (`apps/mobile/src/journal`).
 * The application connects them once, when it starts; until it has, a phone
 * keeps no saved Routes, because an action with no entry could not reach the
 * server.
 */
export interface JournalLink {
  readonly append: AppendJournalEntry;
  /** Must not throw. */
  readonly written: () => void;
}

let connected: JournalLink | null = null;

export function connectJournal(link: JournalLink | null): void {
  connected = link;
}

export function connectedJournal(): JournalLink | null {
  return connected;
}
