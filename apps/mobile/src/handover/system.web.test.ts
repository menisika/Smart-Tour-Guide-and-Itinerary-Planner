// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { handoverSystem } from './system';

/**
 * What a browser does with a Route handed over (`EDT-9`): a link opens in a
 * new tab with no hold on this page, which stays where it is; a file is
 * downloaded under its name.
 */
describe('handing a Route over in a browser', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The anchors the system clicks, as they stood when clicked. */
  function clicked(): { href: string; target: string; rel: string; download: string }[] {
    const anchors: { href: string; target: string; rel: string; download: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      anchors.push({
        href: this.href,
        target: this.target,
        rel: this.rel,
        download: this.download,
      });
    });
    return anchors;
  }

  it('opens a link in a new tab with no opener, and never leaves the page', async () => {
    const anchors = clicked();
    // Opened with no opener, `window.open` answers null even when the tab opened (HTML,
    // "window open steps"): a page that took that for a blocked tab would leave itself.
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    const before = window.location.href;

    await handoverSystem.openLink('https://maps.example.test/dir?to=1');

    expect(anchors).toEqual([
      {
        href: 'https://maps.example.test/dir?to=1',
        target: '_blank',
        rel: 'noopener noreferrer',
        download: '',
      },
    ]);
    expect(opened).not.toHaveBeenCalled();
    expect(window.location.href).toBe(before);
    expect(document.querySelectorAll('a')).toHaveLength(0);
  });

  it('downloads a file under its name, and lets its address go only later', async () => {
    vi.useFakeTimers();
    try {
      const anchors = clicked();
      const made = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:route-file');
      const revoked = vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);

      await handoverSystem.saveFile({
        fileName: 'Route.gpx',
        mediaType: 'application/gpx+xml',
        text: '<gpx/>',
      });

      expect(made).toHaveBeenCalledOnce();
      expect(anchors).toEqual([
        { href: 'blob:route-file', target: '', rel: 'noopener noreferrer', download: 'Route.gpx' },
      ]);
      vi.advanceTimersByTime(1_000);
      expect(revoked).not.toHaveBeenCalled();
      vi.advanceTimersByTime(60_000);
      expect(revoked).toHaveBeenCalledWith('blob:route-file');
    } finally {
      vi.useRealTimers();
    }
  });
});
