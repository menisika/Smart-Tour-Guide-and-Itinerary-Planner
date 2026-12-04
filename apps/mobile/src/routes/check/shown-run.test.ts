import { createTranslator, interfaceCatalogue } from '@promenade/i18n';
import { describe, expect, it } from 'vitest';

import { offerOf, shownOptions } from '../request/offered';
import { classicRoute, otherRoute, response } from '../request/testing/answers';
import {
  comparableRuns,
  mapRoutesOfPanels,
  measureRows,
  requestFacts,
  runMeasures,
  shownEntry,
} from './shown-run';
import { earlierRun, latestRun, MEASURES, otherRun, runList } from './testing/runs';

const optionsOf = (routes: Parameters<typeof offerOf>[1]) =>
  shownOptions(offerOf(response({ outcome: 'options', routes: [...routes] }), routes), 'en');

const drawn = (routes: ReturnType<typeof mapRoutesOfPanels>) =>
  routes.map((route) => ({
    id: route.id,
    emphasis: route.emphasis,
    stops: route.stops.map((stop) => `${stop.order}/${stop.id}`),
    legs: route.legLines.length,
  }));

describe('the Routes of two runs on one map', () => {
  it('draws two equal Routes as one: the line behind stays, its marks are not drawn twice', () => {
    const same = optionsOf([classicRoute(0)]);

    expect(
      drawn(mapRoutesOfPanels({ options: same, chosen: 0 }, { options: same, chosen: 0 })),
    ).toEqual([
      { id: 'behind-option-0', emphasis: 'other', stops: [], legs: 5 },
      {
        id: 'option-0',
        emphasis: 'chosen',
        stops: ['1/place-1', '2/place-2', '3/break-1', '4/place-3'],
        legs: 5,
      },
    ]);
  });

  it('marks the stops of the run behind where the two part', () => {
    const front = optionsOf([classicRoute(0)]);
    const behind = optionsOf([otherRoute(0, 'unusual')]);

    expect(
      drawn(mapRoutesOfPanels({ options: front, chosen: 0 }, { options: behind, chosen: 0 })),
    ).toEqual([
      { id: 'behind-option-0', emphasis: 'other', stops: ['1/place-2', '2/place-1'], legs: 3 },
      {
        id: 'option-0',
        emphasis: 'chosen',
        stops: ['1/place-1', '2/place-2', '3/break-1', '4/place-3'],
        legs: 5,
      },
    ]);
  });

  it('draws the options of one run as the request screen does when nothing is compared', () => {
    const options = optionsOf([classicRoute(0), otherRoute(1, 'unusual')]);

    expect(drawn(mapRoutesOfPanels({ options, chosen: 1 }, null)).map((route) => route.id)).toEqual(
      ['option-0', 'option-1'],
    );
  });
});

describe('the runs a run is compared with', () => {
  it('are the others of its name: the same requests', () => {
    expect(comparableRuns(runList.runs, latestRun).map((run) => run.runId)).toEqual([
      earlierRun.runId,
    ]);
    expect(comparableRuns(runList.runs, otherRun)).toEqual([]);
  });
});

describe('what a request asked', () => {
  it('gives each line its sign and its name, the value asked for, and apart from it what else is said of it', () => {
    const translator = createTranslator(interfaceCatalogue, 'en');
    const { t } = translator;
    const [first] = latestRun.entries;
    if (first === undefined) throw new Error('The run has no request.');
    const startAt = first.request.when.kind === 'at' ? first.request.when.startAt * 1000 : 0;

    const facts = requestFacts(translator, first.request, 'UTC');

    expect(facts.map(({ icon, label }) => [icon, label])).toEqual([
      ['calendar', t('runs.fact.leaves')],
      ['timer', t('runs.fact.duration')],
      ['flag', t('runs.fact.ends')],
      ['person', t('runs.fact.profile')],
      ['tune', t('runs.fact.settings')],
    ]);
    const [leaves, , , profile, settings] = facts;
    expect(leaves?.value).toContain(translator.time(startAt, 'UTC'));
    expect(leaves?.note).toBe(translator.date(startAt, 'UTC', 'long'));
    const pace = t('runs.profile.pace', { pace: t('pace.relaxed') });
    expect(profile?.value).not.toContain(pace);
    expect(profile?.note).toContain(pace);
    expect(settings?.value).toBe(t('runs.setting.inside'));
    expect(settings?.note).toContain(t('runs.setting.unusual', { percent: 30 }));
  });
});

describe('the measures of a run', () => {
  const english = createTranslator(interfaceCatalogue, 'en');
  const russian = createTranslator(interfaceCatalogue, 'ru');

  it('name each option by its character, the one looked at marked, each measure in the words of the language', () => {
    const [first] = latestRun.entries;
    if (first === undefined) throw new Error('The run has no request.');
    const shown = shownEntry(first, 'en');

    expect(measureRows(english, shown, 1)).toEqual([
      {
        optionNumber: 0,
        name: english.t('planning.character.classic'),
        chosen: false,
        timeUsed: '83',
        stopsPerHour: '1.2',
        inside: '67',
        repeated: '67',
      },
      {
        optionNumber: 1,
        name: english.t('planning.character.unusual'),
        chosen: true,
        timeUsed: '67',
        stopsPerHour: '1.0',
        inside: '50',
        repeated: '100',
      },
      {
        optionNumber: 2,
        name: english.t('planning.character.relaxed'),
        chosen: false,
        timeUsed: '67',
        stopsPerHour: '1.0',
        inside: '50',
        repeated: '100',
      },
    ]);
    // Tenths are written as the language writes them.
    expect(measureRows(russian, shownEntry(first, 'ru'), 0)[0]?.stopsPerHour).toBe('1,2');
  });

  it('are none for a request with no option, and the first option is looked at by default', () => {
    const [first, nothingFits, refused] = latestRun.entries;
    if (first === undefined || nothingFits === undefined || refused === undefined) {
      throw new Error('The run has three requests.');
    }

    expect(measureRows(english, shownEntry(nothingFits, 'en'), 0)).toEqual([]);
    expect(measureRows(english, shownEntry(refused, 'en'), 0)).toEqual([]);
    expect(measureRows(english, shownEntry(first, 'en'), 7).map((row) => row.chosen)).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('are summed up over every option of the run as their mean, a half rounded up', () => {
    // 83, 67 and 67 % of the time: 72.3; 1.2, 1.0 and 1.0 stops an hour: 1.07;
    // 67, 50 and 50 % inside: 55.7; 67, 100 and 100 % repeated: 89.
    expect(runMeasures(latestRun)).toEqual({
      options: 3,
      timeUsedPercent: 72,
      stopsPerHourTenths: 11,
      insidePercent: 56,
      repeatedPercent: 89,
    });
    expect(runMeasures(earlierRun)).toEqual({
      options: 1,
      timeUsedPercent: MEASURES.other(0, false).timeUsedPercent,
      stopsPerHourTenths: 10,
      insidePercent: 50,
      repeatedPercent: 0,
    });
    expect(runMeasures({ ...latestRun, entries: latestRun.entries.slice(1) })).toBeNull();
  });
});
