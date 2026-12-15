import type { MemberTokens } from './member-tokens-type';

/** Where the browser keeps the member tokens: one entry of its local storage. */
const KEY = 'promenade.party.members';

function read(): Record<string, string> {
  try {
    const kept: unknown = JSON.parse(globalThis.localStorage.getItem(KEY) ?? '{}');
    return typeof kept === 'object' && kept !== null ? (kept as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function write(tokens: Record<string, string>): void {
  globalThis.localStorage.setItem(KEY, JSON.stringify(tokens));
}

const browserTokens: MemberTokens = {
  get: (outingId) => Promise.resolve(read()[outingId] ?? null),
  put: (outingId, memberToken) => {
    write({ ...read(), [outingId]: memberToken });
    return Promise.resolve();
  },
  forget: (outingId) => {
    const { [outingId]: _, ...rest } = read();
    write(rest);
    return Promise.resolve();
  },
};

/**
 * Where a browser keeps the member token of each Party it answered: its
 * local storage, which the server never reads. The browser that answered is
 * the member; another browser is a visitor until it answers too.
 */
export function useMemberTokens(): MemberTokens | null {
  return browserTokens;
}
