import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PoliteReader } from './polite-reader.ts';
import { RecordedTransport } from './recorded-transport.ts';
import { productToken, robotsAllow } from './robots.ts';
import { FaultyWebPages } from './testing/faulty-web-pages.ts';
import type { PageTransport, TransportAnswer } from './transport.ts';
import { WebPagesError, WebPagesTimeoutError } from './web-pages.port.ts';

const AGENT = 'Promenade/0.0 (+https://github.com/menisika/Smart-Tour-Guide-and-Itinerary-Planner)';
const recordings = join(import.meta.dirname, '../../../fixtures/websites/recordings.json');

/** A network that answers each address as told, and keeps what it was asked and by whom. */
function network(answers: Readonly<Record<string, TransportAnswer>>): {
  readonly transport: PageTransport;
  readonly asked: { readonly address: string; readonly agent: string }[];
} {
  const asked: { address: string; agent: string }[] = [];
  return {
    asked,
    transport: {
      get: (address, request) => {
        asked.push({ address: address.toString(), agent: request.userAgent });
        return Promise.resolve(
          answers[address.toString()] ?? {
            kind: 'answer',
            status: 404,
            location: null,
            contentType: null,
            body: '',
          },
        );
      },
    },
  };
}

const page = (
  status: number,
  body = '<p>page</p>',
  contentType = 'text/html',
): TransportAnswer => ({
  kind: 'answer',
  status,
  location: null,
  contentType,
  body,
});

describe('the robots file', () => {
  it('names the client by the first word of its name', () => {
    expect(productToken(AGENT)).toBe('promenade');
  });

  it('obeys the group of the client before the group of every client, the longest rule first', () => {
    const robots = [
      'User-agent: *',
      'Disallow: /',
      '',
      'User-agent: Promenade',
      'Disallow: /private/',
      'Allow: /private/hours',
      'Disallow: /*.pdf$',
    ].join('\n');

    expect(robotsAllow(robots, AGENT, '/')).toBe(true);
    expect(robotsAllow(robots, AGENT, '/private/menu')).toBe(false);
    expect(robotsAllow(robots, AGENT, '/private/hours')).toBe(true);
    expect(robotsAllow(robots, AGENT, '/menu.pdf')).toBe(false);
    expect(robotsAllow(robots, AGENT, '/menu.pdf?x=1')).toBe(true);
    expect(robotsAllow(robots, 'OtherBot/1.0', '/')).toBe(false);
  });

  it('allows everything when it says nothing of the client, or disallows nothing', () => {
    expect(robotsAllow('', AGENT, '/anything')).toBe(true);
    expect(robotsAllow('User-agent: other\nDisallow: /', AGENT, '/')).toBe(true);
    expect(robotsAllow('User-agent: *\nDisallow:', AGENT, '/')).toBe(true);
  });
});

describe('a polite reading of a page (ADR-0031, point 17)', () => {
  it('reads the robots file, then the page once, naming itself in both requests', async () => {
    const { transport, asked } = network({
      'https://site.test/robots.txt': page(200, 'User-agent: *\nDisallow:', 'text/plain'),
      'https://site.test/': page(200, '<h1>Hi</h1>'),
    });

    const reading = await new PoliteReader(transport, AGENT).read('https://site.test/');

    expect(reading).toEqual({
      kind: 'page',
      address: 'https://site.test/',
      status: 200,
      body: '<h1>Hi</h1>',
    });
    expect(asked).toEqual([
      { address: 'https://site.test/robots.txt', agent: AGENT },
      { address: 'https://site.test/', agent: AGENT },
    ]);
  });

  it('accepts a refusal: the robots file, a server that is down for robots, and 401, 403, 429, 451', async () => {
    const refusedBy = async (answers: Readonly<Record<string, TransportAnswer>>) => {
      const { transport, asked } = network(answers);
      const reading = await new PoliteReader(transport, AGENT).read('https://site.test/page');
      return { reading, asked: asked.length };
    };

    const robots = await refusedBy({
      'https://site.test/robots.txt': page(200, 'User-agent: *\nDisallow: /', 'text/plain'),
    });
    expect(robots).toEqual({
      reading: { kind: 'refused', address: 'https://site.test/page', why: 'robots', status: null },
      // The page itself is never asked for.
      asked: 1,
    });
    expect((await refusedBy({ 'https://site.test/robots.txt': page(503) })).reading).toMatchObject({
      kind: 'refused',
      why: 'robots',
    });
    for (const status of [401, 403, 429, 451]) {
      expect((await refusedBy({ 'https://site.test/page': page(status) })).reading).toEqual({
        kind: 'refused',
        address: 'https://site.test/page',
        why: 'status',
        status,
      });
    }
  });

  it('calls a website gone when its host does not resolve, or the page answers 404 or 410', async () => {
    const noHost: PageTransport = { get: () => Promise.resolve({ kind: 'no-such-host' }) };
    expect(await new PoliteReader(noHost, AGENT).read('https://gone.test/')).toMatchObject({
      kind: 'gone',
      why: 'no-such-host',
    });
    for (const status of [404, 410]) {
      const { transport } = network({ 'https://site.test/old': page(status) });
      expect(await new PoliteReader(transport, AGENT).read('https://site.test/old')).toEqual({
        kind: 'gone',
        address: 'https://site.test/old',
        why: 'status',
        status,
      });
    }
  });

  it('fails a reading that times out, meets a server error, leaves its host or is no page — and tries nothing again', async () => {
    const timeout: PageTransport = { get: () => Promise.resolve({ kind: 'timeout' }) };
    expect(await new PoliteReader(timeout, AGENT).read('https://site.test/')).toMatchObject({
      kind: 'failed',
      why: 'timeout',
    });
    const broken = network({ 'https://site.test/': page(500) });
    expect(
      await new PoliteReader(broken.transport, AGENT).read('https://site.test/'),
    ).toMatchObject({ kind: 'failed', why: 'status', status: 500 });
    expect(broken.asked).toHaveLength(2);
    const away = network({
      'https://site.test/': {
        kind: 'answer',
        status: 302,
        location: 'https://elsewhere.test/',
        contentType: null,
        body: '',
      },
    });
    expect(await new PoliteReader(away.transport, AGENT).read('https://site.test/')).toMatchObject({
      kind: 'failed',
      why: 'redirect',
    });
    const pdf = network({ 'https://site.test/menu': page(200, '%PDF', 'application/pdf') });
    expect(
      await new PoliteReader(pdf.transport, AGENT).read('https://site.test/menu'),
    ).toMatchObject({ kind: 'failed', why: 'not-a-page' });
    expect(await new PoliteReader(pdf.transport, AGENT).read('mailto:a@b.test')).toMatchObject({
      kind: 'failed',
      why: 'not-a-page',
    });
  });

  it('follows a redirect within its own host, www or not, and no more than two', async () => {
    const redirect = (location: string): TransportAnswer => ({
      kind: 'answer',
      status: 301,
      location,
      contentType: null,
      body: '',
    });
    const { transport } = network({
      'http://site.test/': redirect('https://www.site.test/'),
      'https://www.site.test/': page(200, '<p>here</p>'),
    });
    expect(await new PoliteReader(transport, AGENT).read('http://site.test/')).toMatchObject({
      kind: 'page',
      address: 'https://www.site.test/',
    });
    const loop = network({
      'https://site.test/a': redirect('/b'),
      'https://site.test/b': redirect('/c'),
      'https://site.test/c': redirect('/d'),
    });
    expect(await new PoliteReader(loop.transport, AGENT).read('https://site.test/a')).toMatchObject(
      {
        kind: 'failed',
        why: 'redirect',
      },
    );
  });

  it('replays the recorded pages, a host that does not resolve and a request that never answers', async () => {
    const reader = new PoliteReader(new RecordedTransport(recordings), AGENT);

    expect(await reader.read('https://korica.example.test/')).toMatchObject({ kind: 'page' });
    expect(await reader.read('https://most.example.test/')).toMatchObject({
      kind: 'refused',
      why: 'robots',
    });
    expect(await reader.read('https://garden.example.test/private/hours')).toMatchObject({
      kind: 'refused',
      why: 'robots',
    });
    expect(await reader.read('https://museum.example.test/history')).toMatchObject({
      kind: 'page',
    });
    expect(await reader.read('https://fontan.example.test/')).toMatchObject({
      kind: 'refused',
      status: 403,
    });
    expect(await reader.read('https://zarya-kino.example.test/')).toMatchObject({
      kind: 'gone',
      why: 'no-such-host',
    });
    expect(await reader.read('https://kolodets.example.test/istoriya')).toMatchObject({
      kind: 'gone',
      status: 404,
    });
    expect(await reader.read('https://broken.example.test/')).toMatchObject({
      kind: 'failed',
      status: 503,
    });
    expect(await reader.read('https://slow.example.test/')).toMatchObject({
      kind: 'failed',
      why: 'timeout',
    });
    expect(await reader.read('http://u-mosta.example.test/')).toMatchObject({
      kind: 'page',
      address: 'https://u-mosta.example.test/',
    });
  });
});

describe('the double of the port (ADR-0027, point 6)', () => {
  it('fails, times out and answers slowly when told, and passes the reading on otherwise', async () => {
    const pages = new FaultyWebPages(new PoliteReader(new RecordedTransport(recordings), AGENT));

    pages.inject({ kind: 'fail' });
    await expect(pages.read('https://korica.example.test/')).rejects.toThrow(WebPagesError);
    pages.inject({ kind: 'time-out', afterMs: 5 });
    await expect(pages.read('https://korica.example.test/')).rejects.toThrow(WebPagesTimeoutError);
    pages.inject({ kind: 'slow', delayMs: 5 });
    expect(await pages.read('https://korica.example.test/')).toMatchObject({ kind: 'page' });
    expect(await pages.read('https://korica.example.test/')).toMatchObject({ kind: 'page' });
    expect(pages.asked).toHaveLength(4);
  });
});
