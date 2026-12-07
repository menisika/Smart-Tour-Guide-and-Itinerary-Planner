// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useRouteCollection, webCollection } from './use-route-collection.web';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the collection of the web build', () => {
  it('sends what waits when a screen opens, and again each time the network comes back', () => {
    const flush = vi.spyOn(webCollection, 'flush').mockResolvedValue(undefined);
    const { unmount } = renderHook(() => useRouteCollection());
    expect(flush).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('online'));
    expect(flush).toHaveBeenCalledTimes(2);

    unmount();
    window.dispatchEvent(new Event('online'));
    expect(flush).toHaveBeenCalledTimes(2);
  });
});
