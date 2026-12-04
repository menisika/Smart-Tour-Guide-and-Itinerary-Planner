/**
 * The texts of what the planner answers with (`RTE-9`, `RTE-10`; ADR-0015,
 * point 4; ADR-0025, point 5): every code an answer can carry — the character
 * of an option, the feature behind "why it is here", the reason nothing fits,
 * the relaxation — has its text in every language of the interface, chosen by
 * key and never written by a model.
 *
 * The key of a text ends with the code, as `error.` ends with an error code.
 */
import {
  type Dealbreaker,
  dealbreakers,
  infeasibleReasons,
  type PlannedRoute,
  type PlanningProblem,
  type Relaxation,
  routeCharacters,
  type StopReason,
} from '@promenade/contracts';
import { planningProblemArbitrary } from '@promenade/contracts/testing';
import {
  interfaceCatalogue,
  languageCodes,
  type MessageKey,
  messageKeys,
  type MessageValues,
  textOf,
} from '@promenade/i18n';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { planFirstOptions, planRoute } from './plan-route.ts';
import { townProblem, withCurrentConfig } from './testing/problems.ts';

const languages = languageCodes(interfaceCatalogue);

/** A text of the catalogue by its key, with what stands in its places. */
interface Text {
  readonly key: string;
  readonly values: MessageValues;
}

/** The text of one feature of a stop; a theme is shown by its name, which is data. */
function whyText(reason: StopReason): Text {
  return {
    key: `planning.why.${reason.feature}`,
    values: reason.feature === 'theme' ? { theme: reason.themeId } : {},
  };
}

/** The text of one relaxation: an amount in whole minutes, a moment as a time of day, a Place by its name. */
function relaxationText(relaxation: Relaxation): Text {
  switch (relaxation.relax) {
    case 'time-budget':
      return {
        key: 'planning.relax.time-budget',
        values: { minutes: Math.ceil(relaxation.addSeconds / 60) },
      };
    case 'start-time':
      return {
        key:
          relaxation.shiftSeconds > 0
            ? 'planning.relax.start-later'
            : 'planning.relax.start-earlier',
        values: { time: '10:30' },
      };
    case 'pinned-place':
      return { key: 'planning.relax.pinned-place', values: { place: relaxation.placeId } };
    case 'dealbreaker':
      return { key: `planning.relax.dealbreaker.${relaxation.dealbreaker}`, values: {} };
    default:
      return { key: `planning.relax.${relaxation.relax}`, values: {} };
  }
}

/** The text as each language of the interface gives it; fails where the catalogue has no such key. */
function inEveryLanguage({ key, values }: Text): string[] {
  expect(messageKeys, `the catalogue has no text "${key}"`).toContain(key);

  return languages.map((code) => {
    const text = textOf(interfaceCatalogue, code, key as MessageKey, values);
    expect(text.trim(), `"${key}" is empty in "${code}"`).not.toBe('');
    // A place left without its value is written out as it stands.
    expect(text, `"${key}" has a place without a value in "${code}"`).not.toMatch(/[{}]/);
    return text;
  });
}

/** The same text is never given for two codes: each has a message of its own. */
function expectOwnTexts(texts: readonly Text[]): void {
  const perLanguage = texts.map(inEveryLanguage);

  languages.forEach((_code, index) => {
    const column = perLanguage.map((row) => row[index]);
    expect(new Set(column).size).toBe(column.length);
  });
}

const placeStopsOf = (routes: readonly PlannedRoute[]) =>
  routes.flatMap((route) => route.stops.flatMap((stop) => (stop.type === 'place' ? [stop] : [])));

const generated = planningProblemArbitrary({ maxCandidates: 24 }).map(withCurrentConfig);
const towns = fc.integer({ min: 0, max: 0x7fffffff }).map(townProblem);

describe('the interface the texts are checked in', () => {
  it('has at least two languages', () => {
    expect(languages.length).toBeGreaterThanOrEqual(2);
  });
});

describe('"why it is here" (RTE-9)', () => {
  it('every stop of every option has at least one "why" feature, and its text exists in both languages', () => {
    let features = 0;
    const check = (problem: PlanningProblem): void => {
      const answer = planFirstOptions(problem);
      if (answer.outcome !== 'options') return;

      for (const stop of placeStopsOf(answer.routes)) {
        expect(stop.why.length).toBeGreaterThan(0);
        for (const reason of stop.why) {
          inEveryLanguage(whyText(reason));
          features += 1;
        }
      }
    };

    fc.assert(fc.property(generated, check), { numRuns: 1000 });
    fc.assert(fc.property(towns, check), { numRuns: 100 });
    expect(features).toBeGreaterThan(1000);
  }, 240_000);

  it('has a text of its own for every feature of the contract', () => {
    // A record of the features, so that one added to the contract has to be added here.
    const samples: Readonly<Record<StopReason['feature'], StopReason>> = {
      theme: { feature: 'theme', themeId: 'theme-a', contribution: 1 },
      popular: { feature: 'popular', contribution: 1 },
      'off-the-beaten-path': { feature: 'off-the-beaten-path', contribution: 1 },
      'on-the-way': { feature: 'on-the-way' },
      pinned: { feature: 'pinned' },
    };

    expectOwnTexts(Object.values(samples).map(whyText));
  });

  it('names the theme in the text of a theme, in every language', () => {
    const reason: StopReason = {
      feature: 'theme',
      themeId: 'the-name-of-a-theme',
      contribution: 1,
    };

    for (const text of inEveryLanguage(whyText(reason))) expect(text).toContain(reason.themeId);
  });
});

describe('the character of an option (RTE-7)', () => {
  it('has a name of its own for every character, in every language', () => {
    expectOwnTexts(
      routeCharacters.map((character) => ({ key: `planning.character.${character}`, values: {} })),
    );
  });
});

describe('why nothing fits, and what to relax (RTE-10)', () => {
  it('has a message of its own for every reason, in every language', () => {
    expectOwnTexts(
      infeasibleReasons.map((reason) => ({ key: `planning.infeasible.${reason}`, values: {} })),
    );
  });

  it('has a text of its own for every relaxation, in every language', () => {
    // A record of the kinds, so that one added to the contract has to be added here.
    const samples: Readonly<Record<Relaxation['relax'], readonly Relaxation[]>> = {
      'time-budget': [{ relax: 'time-budget', addSeconds: 1200 }],
      'start-time': [
        { relax: 'start-time', shiftSeconds: 600 },
        { relax: 'start-time', shiftSeconds: -600 },
      ],
      'allow-inside': [{ relax: 'allow-inside' }],
      'include-unknown-hours': [{ relax: 'include-unknown-hours' }],
      dealbreaker: dealbreakers.map((dealbreaker: Dealbreaker): Relaxation => ({
        relax: 'dealbreaker',
        dealbreaker,
      })),
      'pinned-place': [{ relax: 'pinned-place', placeId: 'the-name-of-a-place' }],
      break: [{ relax: 'break' }],
    };

    expectOwnTexts(Object.values(samples).flat().map(relaxationText));
  });

  it('states the amount of "add N minutes" in whole minutes, in the form the number asks for, in every language', () => {
    const text = (addSeconds: number) =>
      inEveryLanguage(relaxationText({ relax: 'time-budget', addSeconds }));

    // 61 seconds are two minutes to add: a part of a minute is a whole one.
    text(61).forEach((two, index) => {
      expect(two).toContain('2');
      expect(two).toBe(text(120)[index]);
      expect(two).not.toBe(text(60)[index]);
    });
  });

  it('has the text of the reason and of every relaxation of every generated answer that nothing fits', () => {
    const reasons = new Set<string>();
    const kinds = new Set<string>();
    const check = (problem: PlanningProblem): void => {
      const answer = planRoute({ ...problem, optionNumber: 0 });
      if (answer.outcome !== 'infeasible') return;

      reasons.add(answer.reason);
      inEveryLanguage({ key: `planning.infeasible.${answer.reason}`, values: {} });
      for (const relaxation of answer.relaxations) {
        kinds.add(relaxation.relax);
        inEveryLanguage(relaxationText(relaxation));
      }
    };

    fc.assert(fc.property(generated, check), { numRuns: 1000 });
    fc.assert(fc.property(towns, check), { numRuns: 100 });
    expect([...reasons].sort()).toEqual([...infeasibleReasons].sort());
    expect(kinds.size).toBeGreaterThanOrEqual(6);
  }, 240_000);
});

describe('what is said beside an answer', () => {
  it('has a text for the end of the options, and for the two edge cases of a request that never reach the planner', () => {
    expectOwnTexts(
      [
        'planning.no-further-option',
        // Specification §4.5: the Wish is not understood, and the Route is
        // built from the Profile alone; "near me" without the permission.
        'planning.notice.wish-not-understood',
        'planning.notice.location-permission-missing',
        // Outside any city with data: the error code of the API.
        'error.planning.outside-any-city',
      ].map((key) => ({ key, values: {} })),
    );
  });
});
