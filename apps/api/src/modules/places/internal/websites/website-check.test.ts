import { join } from 'node:path';

import type { AttributeValue } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import type { WorkflowJson, WorkflowSteps } from '../../../../platform/workflows/index.ts';
import { PoliteReader, RecordedTransport } from '../../../../ports/web-pages/index.ts';
import { FaultyWebPages } from '../../../../ports/web-pages/testing/faulty-web-pages.ts';
import type { PlacesBase } from '../base/places-base.ts';
import { markupRule } from './markup-hours.ts';
import { type ChosenPlace, comparisonOf, quarterStart, WebsiteCheck } from './website-check.ts';
import type { WebsiteHosts } from './website-data.ts';
import type { WebsiteStore } from './website-store.ts';

const recordings = join(import.meta.dirname, '../../../../../fixtures/websites/recordings.json');
const NOW = new Date('2030-01-07T10:05:00Z');
/** What every recorded page carries in its footer, which nothing may keep. */
const SENTINELS = ['Секретовна', '345-67-89', 'private.person', 'Бронирование'];

const reader = new PoliteReader(new RecordedTransport(recordings), 'Promenade/0.0 (test)');

function check(pages = new FaultyWebPages(reader)): WebsiteCheck {
  return new WebsiteCheck({
    pages,
    store: {} as unknown as WebsiteStore,
    base: {} as unknown as PlacesBase,
    unitOfWork: { run: () => Promise.reject(new Error('no unit of work in this test')) },
    hosts: () => Promise.resolve({ about: '', notOwn: {} } satisfies WebsiteHosts),
    ran: () => Promise.resolve(),
    now: () => NOW,
  });
}

const chosen = (address: string, ...names: string[]): ChosenPlace => ({
  placeId: '1',
  address,
  names,
  streets: [],
});

const hours = (openingHours: string): AttributeValue => ({
  openingHours,
  hoursConfidence: 'known',
});

/** What the check makes of a recorded page beside the hours the base holds. */
async function outcomeOf(place: ChosenPlace, held: AttributeValue) {
  const fetched = await check().fetch(place);
  const rule = markupRule(fetched.markup);
  return { fetched, rule, comparison: comparisonOf(fetched, rule, fetched.fragment, held) };
}

describe('the website Freshness Check on recorded pages (ADR-0031, points 17 and 18)', () => {
  it('confirms hours from markup that equal the base', async () => {
    const { comparison, rule } = await outcomeOf(
      chosen('https://korica.example.test/', 'Пекарня «Корица»'),
      hours('Mo-Fr 07:30-19:00; Sa-Su 08:00-17:00'),
    );
    expect(rule).toBe('Mo-Fr 07:30-19:00; Sa-Su 08:00-17:00');
    expect(comparison).toEqual({
      kind: 'confirm',
      value: hours('Mo-Fr 07:30-19:00; Sa-Su 08:00-17:00'),
    });
  });

  it('proposes other hours from markup, in JSON-LD and in microdata', async () => {
    expect(
      (
        await outcomeOf(
          chosen('http://u-mosta.example.test/', 'Трактир «У моста»'),
          hours('Mo-Th 12:00-23:00; Su 12:00-22:00; Fr-Sa 12:00-01:00'),
        )
      ).comparison,
    ).toEqual({ kind: 'propose', value: hours('Mo-Su 12:00-23:00') });
    expect(
      (
        await outcomeOf(
          chosen('https://museum.example.test/history', 'Музей истории'),
          hours('We-Su 10:00-18:00; PH 10:00-15:00'),
        )
      ).comparison,
    ).toEqual({ kind: 'propose', value: hours('We-Su 10:00-18:00') });
  });

  it('leaves a fragment of text for the Curator beside the hours of the base, in three languages', async () => {
    for (const [address, name, fragment] of [
      [
        'https://samovar.example.test/',
        'Чайная «Самовар»',
        'Режим работы: ежедневно 10:00–22:00, кухня до 21:30.',
      ],
      [
        'https://vezha.example.test/',
        'Часовая башня',
        'Гадзіны працы: аўт–нд 10:00–19:00, пн — выхадны.',
      ],
      [
        'https://hotel.example.test/en/',
        'Гостиница',
        'Reception is open daily 08:00–23:00. Late arrivals, please call ahead.',
      ],
    ] as const) {
      const { comparison, fetched } = await outcomeOf(chosen(address, name), null);
      expect(comparison).toEqual({ kind: 'evidence' });
      expect(fetched.fragment).toBe(fragment);
    }
  });

  it('takes a page that names neither the Place nor its street as no evidence, and proposes removing its address', async () => {
    const { comparison } = await outcomeOf(
      chosen('https://bani.example.test/', 'Старые бани'),
      hours('Mo-Su 10:00-19:00'),
    );
    expect(comparison).toEqual({ kind: 'remove-address' });
  });

  it('accepts a refusal, calls a vanished website gone, and fails what did not answer', async () => {
    const outcome = async (address: string) =>
      (await outcomeOf(chosen(address, 'Место'), null)).comparison.kind;

    expect(await outcome('https://most.example.test/')).toBe('refused');
    expect(await outcome('https://fontan.example.test/')).toBe('refused');
    expect(await outcome('https://zarya-kino.example.test/')).toBe('gone');
    expect(await outcome('https://kolodets.example.test/istoriya')).toBe('gone');
    expect(await outcome('https://broken.example.test/')).toBe('failed');
    expect(await outcome('https://slow.example.test/')).toBe('failed');
  });

  it('fails a reading the port could not make, and changes nothing for it', async () => {
    const pages = new FaultyWebPages(reader);
    pages.inject({ kind: 'fail' });
    const fetched = await check(pages).fetch(chosen('https://korica.example.test/', 'Корица'));
    expect(fetched).toMatchObject({ outcome: 'failed', why: 'network', sha256: null });
  });

  it('keeps of a page its hash, markup and fragment only: never what else it says', async () => {
    for (const address of [
      'https://korica.example.test/',
      'http://u-mosta.example.test/',
      'https://samovar.example.test/',
      'https://vezha.example.test/',
      'https://hotel.example.test/en/',
      'https://museum.example.test/history',
      'https://bani.example.test/',
    ]) {
      const fetched = await check().fetch(chosen(address, 'Место'));
      expect(fetched.sha256).toMatch(/^[0-9a-f]{64}$/);
      const kept = JSON.stringify(fetched);
      for (const sentinel of SENTINELS) expect(kept).not.toContain(sentinel);
    }
  });

  it('runs each Place through the same fixed steps, the place of a later model among them, and calls no model', async () => {
    const names: string[] = [];
    const steps: WorkflowSteps = {
      run: async <Result extends WorkflowJson>(name: string, work: () => Promise<Result>) => {
        names.push(name);
        if (name === 'select') {
          return [chosen('https://samovar.example.test/', 'Чайная «Самовар»')] as unknown as Result;
        }
        if (name.startsWith('compare:')) return { kind: 'evidence' } as unknown as Result;
        if (name.startsWith('propose:'))
          return { readingId: '1', recordId: null } as unknown as Result;
        return work();
      },
    };

    await check().run({ runKey: 'by-hand@2030-01-07T10:05', startedAt: NOW.toISOString() }, steps);

    expect(names).toEqual([
      'select',
      'fetch:1',
      'read-markup:1',
      'find-fragment:1',
      'model:1',
      'compare:1',
      'propose:1',
      'finish',
    ]);
  });

  it('reads a website once a quarter', () => {
    expect(quarterStart(new Date('2030-02-17T10:00:00Z')).toISOString()).toBe(
      '2030-01-01T00:00:00.000Z',
    );
    expect(quarterStart(new Date('2030-12-31T23:00:00Z')).toISOString()).toBe(
      '2030-10-01T00:00:00.000Z',
    );
  });
});
