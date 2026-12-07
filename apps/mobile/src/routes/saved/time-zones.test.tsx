// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PlanningApi } from '../../api/planning';

afterEach(() => {
  window.localStorage.clear();
  vi.resetModules();
});

/** A planning API with no network: the list of cities never arrives. */
const offline = {
  cities: () => Promise.resolve({ kind: 'unreachable' }),
} as unknown as PlanningApi;

describe('the time zones of the cities', () => {
  it('shows a city by the clock it was learned with, also after a reload with no network', async () => {
    const first = await import('./time-zones');
    first.rememberTimeZones([{ cityId: 'city-1', timeZone: 'Pacific/Kiritimati' }]);
    expect(renderHook(() => first.useTimeZones(offline)).result.current.of('city-1')).toBe(
      'Pacific/Kiritimati',
    );

    // A new page of the web build: the module starts empty, and the browser's storage remembers.
    vi.resetModules();
    const reloaded = await import('./time-zones');
    const { result } = renderHook(() => reloaded.useTimeZones(offline));
    expect(result.current.of('city-1')).toBe('Pacific/Kiritimati');
  });

  it('stands in with the zone of the device for a city it does not know', async () => {
    const { useTimeZones } = await import('./time-zones');
    const { result } = renderHook(() => useTimeZones(offline));
    await waitFor(() => {
      expect(result.current.of('city-2')).toBe(
        new Intl.DateTimeFormat().resolvedOptions().timeZone,
      );
    });
  });
});
