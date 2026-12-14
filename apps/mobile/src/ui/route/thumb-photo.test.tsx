// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Thumb } from './Thumb';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the thumbnail of a Place (KNW-17; S1.11-01)', () => {
  it('shows the sign of its kind where it has no photograph', () => {
    const { container } = render(<Thumb kind="museum" size={40} />);

    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  it('lays its photograph over the sign of its kind, which stands while the photograph loads or where it cannot be fetched', () => {
    // The test's browser fetches no image: a photograph stays "loading", and is drawn as such.
    vi.stubGlobal(
      'Image',
      class {
        onload: unknown = null;
        onerror: unknown = null;
        src = '';
      },
    );
    const { container } = render(
      <Thumb kind="museum" size={40} photo={{ uri: 'https://photos.promenade.test/a.jpg' }} />,
    );

    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      'https://photos.promenade.test/a.jpg',
    );
  });
});
