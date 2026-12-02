// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { browserKeeping, GUEST_MARK } from './browser-keeping';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('the Guest in a browser', () => {
  it('is known to be absent without Firebase, until a Guest was made here', async () => {
    expect(browserKeeping.present()).toBe(true);
    expect(await browserKeeping.mayHoldPerson()).toBe(false);

    await browserKeeping.note(true);
    expect(await browserKeeping.mayHoldPerson()).toBe(true);
    expect(window.localStorage.getItem(GUEST_MARK)).not.toBeNull();

    await browserKeeping.note(false);
    expect(await browserKeeping.mayHoldPerson()).toBe(false);
    expect(window.localStorage.length).toBe(0);
  });

  it("lets Firebase keep the user in the browser's own stores", () => {
    const sdk = {
      indexedDBLocalPersistence: 'the database of the browser',
      browserLocalPersistence: 'the local storage',
    };

    expect(browserKeeping.persistence(sdk as never)).toEqual([
      'the database of the browser',
      'the local storage',
    ]);
  });

  it('holds nobody on the server, where a page is rendered with no browser around it', async () => {
    vi.stubGlobal('window', undefined);
    vi.stubGlobal('localStorage', undefined);

    expect(browserKeeping.present()).toBe(false);
    expect(await browserKeeping.mayHoldPerson()).toBe(false);
    await expect(browserKeeping.note(true)).resolves.toBeUndefined();
  });

  it('holds nobody that it can tell in a browser that refuses to store', async () => {
    const refuse = () => {
      throw new Error('storage is switched off');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(refuse);

    await expect(browserKeeping.note(true)).resolves.toBeUndefined();
    expect(await browserKeeping.mayHoldPerson()).toBe(false);
    await expect(browserKeeping.note(false)).resolves.toBeUndefined();
  });
});
