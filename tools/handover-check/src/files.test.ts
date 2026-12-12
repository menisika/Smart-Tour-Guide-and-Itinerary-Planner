import { type HandoverRoute, readGpx } from '@promenade/geo';
import { describe, expect, it } from 'vitest';

import { attachmentOf } from './bucket.ts';
import { type CheckFile, fileFaults, filesOf } from './files.ts';

const route: HandoverRoute = {
  name: 'Twenty stops',
  pageAddress: 'http://192.0.2.10:8080/r/0b6f4d8e-5a51-4c39-9a0e-2a1f6b3d7c10',
  travelMode: 'foot',
  points: Array.from({ length: 20 }, (_, index) => ({
    name: `Stop ${String(index + 1)}`,
    latitude: 10.5 + index / 1000,
    longitude: 20.5 + index / 1000,
  })),
  fromPosition: true,
  line: [
    [
      [20.5, 10.5],
      [20.5005, 10.5004],
      [20.501, 10.501],
    ],
  ],
};

describe('the files of the check', () => {
  const files = filesOf(route);

  it('are the GPX and the KML file "Save as a file" makes, in its order', () => {
    expect(files.map((one) => [one.label, one.file.fileName, one.file.mediaType])).toEqual([
      ['GPX', 'Twenty stops.gpx', 'application/gpx+xml'],
      ['KML', 'Twenty stops.kml', 'application/vnd.google-earth.kml+xml'],
    ]);
  });

  it('read back to the stops in order, with the Route Page and the credit', () => {
    for (const file of files) expect(fileFaults(route, file)).toEqual([]);
    expect(readGpx(files[0]?.file.text ?? '').points).toHaveLength(20);
  });

  it('are caught when a file drops a stop, reorders them or loses its Route Page', () => {
    const [gpx] = files;
    if (gpx === undefined) throw new Error('The GPX file comes first.');
    const tampered = (text: string): CheckFile => ({ ...gpx, file: { ...gpx.file, text } });
    const withoutLast = gpx.file.text.replace(/\s*<wpt [^\n]*Stop 20<\/name><\/wpt>/, '');
    expect(fileFaults(route, tampered(withoutLast))).toContain(
      'GPX Twenty stops.gpx: its points are not the stops in order.',
    );
    const lines = gpx.file.text.split('\n');
    const first = lines.findIndex((line) => line.includes('<rtept '));
    const [one, two] = [lines[first] ?? '', lines[first + 1] ?? ''];
    lines.splice(first, 2, two, one);
    expect(fileFaults(route, tampered(lines.join('\n')))).toEqual([
      'GPX Twenty stops.gpx: its route is not the stops in order.',
    ]);
    const pageless = gpx.file.text.replace(/<link href="[^"]*">/, '<link href="elsewhere">');
    expect(fileFaults(route, tampered(pageless))).toEqual([
      'GPX Twenty stops.gpx: it names the Route Page elsewhere.',
    ]);
  });
});

describe('the download of a file', () => {
  it('names the file for the browser, in plain ASCII and in full', () => {
    expect(attachmentOf('Twenty stops.gpx')).toBe(
      `attachment; filename="Twenty stops.gpx"; filename*=UTF-8''Twenty%20stops.gpx`,
    );
    expect(attachmentOf('Прогулка "к реке".kml')).toBe(
      `attachment; filename="________ __ _____.kml"; filename*=UTF-8''${encodeURIComponent('Прогулка "к реке".kml')}`,
    );
  });
});
