// @vitest-environment jsdom
import type { HandoverFile, HandoverPoint, HandoverRoute } from '@promenade/geo';
import { googleMaps, linksOf, readGpx, readKml, yandexMaps } from '@promenade/geo';
import { supportedLocales, translate, type Locale, type MessageKey } from '@promenade/i18n';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { HandoverSheet, type PageLink } from './HandoverSheet';
import type { HandoverSystem } from './system-type';

/**
 * "Open in…", "Save as a file" and "Share the link" (`EDT-7`, `EDT-9`), with
 * the calls to the system replaced: a phone's, which has a share sheet, and
 * a browser's, which has none.
 */

afterEach(cleanup);

const PAGE = 'https://promenade.test/r/0b6f4d8e-5a51-4c39-9a0e-2a1f6b3d7c10';

/** A Route of `count` stops along a line, handed over as the screens hand it over. */
function routeOf(count: number, fromPosition = false): HandoverRoute {
  const points: HandoverPoint[] = Array.from({ length: count }, (_, index) => ({
    name: `Stop ${String(index + 1)}`,
    latitude: 10 + index / 1000,
    longitude: 20 + index / 1000,
  }));
  return {
    name: 'A walk',
    pageAddress: PAGE,
    travelMode: 'foot',
    points,
    fromPosition,
    line: points.slice(1).map((point, index) => {
      const from = points[index] ?? point;
      return [
        [from.longitude, from.latitude],
        [point.longitude, point.latitude],
      ];
    }),
  };
}

function systemDouble(phone: boolean) {
  const opened: string[] = [];
  const files: HandoverFile[] = [];
  const copied: string[] = [];
  const shared: string[] = [];
  const system: HandoverSystem = {
    openLink: vi.fn((address: string) => {
      opened.push(address);
      return Promise.resolve();
    }),
    saveFile: vi.fn((file: HandoverFile) => {
      files.push(file);
      return Promise.resolve();
    }),
    copy: vi.fn((text: string) => {
      copied.push(text);
      return Promise.resolve();
    }),
    shareLink: phone
      ? vi.fn((address: string) => {
          shared.push(address);
          return Promise.resolve();
        })
      : null,
  };
  return { system, opened, files, copied, shared };
}

const READY: PageLink = { state: 'ready', address: PAGE };

function sheet(locale: Locale, route: HandoverRoute, system: HandoverSystem, link = READY) {
  render(
    <LocaleProvider locale={locale}>
      <HandoverSheet
        title={translate(locale, 'routes.share.title')}
        route={route}
        link={link}
        system={system}
        onClose={() => undefined}
      />
    </LocaleProvider>,
  );
  return (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^${escaped(name)}`) });
const press = async (name: string) => {
  await act(async () => {
    fireEvent.click(row(name));
    await Promise.resolve();
  });
};

describe.each(supportedLocales)('handing a Route over, in "%s"', (locale) => {
  it('lists Yandex Maps first, and hands its link to the system', async () => {
    const { system, opened } = systemDouble(true);
    const route = routeOf(4);
    const say = sheet(locale, route, system);

    const names = screen.getAllByRole('button').map((one) => one.textContent);
    const at = (key: MessageKey) => names.findIndex((name) => name.startsWith(say(key)));
    expect(at('routes.open.yandex')).toBeGreaterThan(-1);
    expect(at('routes.open.yandex')).toBeLessThan(at('routes.open.google'));
    expect(at('routes.open.google')).toBeLessThan(at('routes.open.apple'));

    await press(say('routes.open.yandex'));
    expect(opened).toEqual(linksOf(route, yandexMaps));
  });

  it('says how many points a link holds and in how many parts the Route goes before the first link opens, and offers the file instead', async () => {
    const { system, opened, files } = systemDouble(true);
    const route = routeOf(9);
    const say = sheet(locale, route, system);
    const links = linksOf(route, googleMaps);
    expect(links.length).toBeGreaterThan(1);

    await press(say('routes.open.google'));

    expect(opened).toEqual([]);
    screen.getByText(
      say('routes.parts.lead', { app: say('routes.open.google'), count: googleMaps.pointsPerLink }),
    );
    screen.getByText(say('routes.parts.note', { parts: links.length }));

    await press(say('routes.parts.open', { number: 1, count: links.length }));
    expect(opened).toEqual([links[0]]);
    await press(say('routes.parts.open', { number: 2, count: links.length }));
    expect(opened).toEqual(links.slice(0, 2));

    await press(say('routes.file.title'));
    expect(files.map((file) => file.fileName)).toEqual(['A walk.gpx']);
  });

  it('hands a GPX and a KML file to the system that read back to the stops in order', async () => {
    const { system, files } = systemDouble(true);
    const route = routeOf(6);
    const say = sheet(locale, route, system);

    await press(say('routes.file.gpx'));
    await press(say('routes.file.kml'));

    const [gpx, kml] = files;
    if (gpx === undefined || kml === undefined) throw new Error('No file.');
    // A waypoint carries its number on the Route before its name.
    const stops = route.points.map((point, index) => [
      `${String(index + 1)}. ${point.name}`,
      point.longitude,
      point.latitude,
    ]);
    const read = (points: readonly { name: string; longitude: number; latitude: number }[]) =>
      points.map((point) => [point.name, point.longitude, point.latitude]);
    expect(read(readGpx(gpx.text).points)).toEqual(stops);
    expect(read(readKml(kml.text).points)).toEqual(stops);
    expect([gpx.mediaType, kml.mediaType]).toEqual([
      'application/gpx+xml',
      'application/vnd.google-earth.kml+xml',
    ]);
  });

  it("copies the Route Page's address, and on a phone hands it to the share sheet", async () => {
    const { system, copied, shared } = systemDouble(true);
    const say = sheet(locale, routeOf(3), system);

    // Copying acts at once: its row leads nowhere, and bears no sign after its words.
    const copyRow = screen.getByRole('button', {
      name: new RegExp(`^${say('routes.share.copy')}`),
    });
    expect(copyRow.querySelectorAll('svg')).toHaveLength(1);
    await press(say('routes.share.copy'));
    expect(copied).toEqual([PAGE]);
    // The notice says what was copied, not again the note the section of the link says.
    const notice = screen.getByRole('status').textContent;
    expect(notice).toContain(say('routes.share.copied'));
    expect(notice).toContain(PAGE);
    expect(notice).not.toContain(say('routes.share.link.note'));

    await press(say('routes.share.send'));
    expect(shared).toEqual([PAGE]);
  });

  it('offers no share sheet in a browser, which has none', () => {
    const { system } = systemDouble(false);
    const say = sheet(locale, routeOf(3), system);
    row(say('routes.share.copy'));
    expect(screen.queryByRole('button', { name: new RegExp(say('routes.share.send')) })).toBeNull();
  });

  it('offers no link while the server does not hold the Route, and says why', () => {
    const { system } = systemDouble(true);
    const say = sheet(locale, routeOf(3), system, { state: 'waiting' });
    screen.getByText(say('routes.share.waiting'));
    expect(screen.queryByRole('button', { name: new RegExp(say('routes.share.copy')) })).toBeNull();
    expect(screen.queryByRole('button', { name: new RegExp(say('routes.share.send')) })).toBeNull();
  });

  it('says once that the other application draws its own line and time', () => {
    const { system } = systemDouble(true);
    const say = sheet(locale, routeOf(3), system);
    expect(screen.getAllByText(say('routes.open.differs'))).toHaveLength(1);
  });

  it('says so when the system could not carry an action out', async () => {
    const { system } = systemDouble(true);
    const failing = { ...system, openLink: () => Promise.reject(new Error('No application.')) };
    const say = sheet(locale, routeOf(3), failing);
    await press(say('routes.open.apple'));
    expect(screen.getByRole('status').textContent).toContain(say('routes.handover.failed'));
  });
});
