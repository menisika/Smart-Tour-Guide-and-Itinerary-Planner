/// <reference types="vite/client" />
import { MAX_OUTING_SECONDS } from '@promenade/contracts';
import { supportedLocales, translate, type Locale, type MessageKey } from '@promenade/i18n';
import { createRoot, type Root } from 'react-dom/client';
import { View } from 'react-native';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import { fontNames } from '../../ui/theme/fonts';
import { ThemeProvider } from '../../ui/theme/theme';
import type { System } from '../../ui/tokens.generated';
import { Frame } from './Frame';
import { DURATION_STEP_SECONDS, firstForm, type RequestForm } from './request-form';
import { RequestBody } from './RequestBody';
import { START_AT, TOWN_TIME_ZONE } from './testing/answers';

/**
 * The steppers of the request form, laid out by a real browser in the faces
 * of the product: on a phone and in the panel of a desk, in each language,
 * with the widest values each can show — a clock time of two figures with
 * its half of the day, the longest word for a day, a length of two figures of
 * hours and minutes —, the keys of the three stand in one column, and no
 * value is cut. Only a browser with the faces loaded knows how wide a word is.
 */
const PHONE = { width: 390, height: 844 } as const;
const DESK = { width: 1280, height: 800 } as const;
const GRABBER = 'the grabber of the sheet';
/** Half a point: what a browser may round a box by. */
const WITHIN = 0.5;

const fontFiles = import.meta.glob<string>(
  '../../../node_modules/@expo-google-fonts/{onest,unbounded,source-serif-4}/*/*.ttf',
  { eager: true, query: '?url', import: 'default' },
);

let root: Root | undefined;
let host: HTMLElement | undefined;

beforeAll(async () => {
  await Promise.all(
    fontNames.map(async (name) => {
      const url = Object.entries(fontFiles).find(([path]) => path.endsWith(`/${name}.ttf`))?.[1];
      if (url === undefined) throw new Error(`No font file for ${name}`);
      const face = new FontFace(name, `url(${url})`);
      document.fonts.add(await face.load());
    }),
  );
});

afterEach(() => {
  root?.unmount();
  host?.remove();
});

async function settled() {
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  await document.fonts.ready;
}

/** The form in the sheet of a phone, or in the panel of a desk. */
async function show(
  locale: Locale,
  system: System,
  wide: boolean,
  form: RequestForm,
  now: number,
): Promise<void> {
  const size = wide ? DESK : PHONE;
  host = document.createElement('div');
  host.style.cssText = `position:relative;width:${size.width}px;height:${size.height}px;overflow:hidden`;
  document.body.append(host);
  root = createRoot(host);
  root.render(
    <ThemeProvider system={system} scheme="light">
      <LocaleProvider locale={locale}>
        <View style={size}>
          <Frame
            map={<View />}
            controls={null}
            mapShare={0.08}
            below={0}
            wide={wide}
            grabberLabel={GRABBER}
            onGrabber={() => undefined}
          >
            <RequestBody
              form={form}
              whereText="near"
              timeZone={TOWN_TIME_ZONE}
              now={now}
              notice={null}
              onOpen={() => undefined}
              onChange={() => undefined}
            />
          </Frame>
        </View>
      </LocaleProvider>
    </ThemeProvider>,
  );
  await settled();
}

interface Stepped {
  readonly name: string;
  readonly less: DOMRect;
  readonly more: DOMRect;
  /** The value, and whether it is drawn whole. */
  readonly value: string;
  readonly whole: boolean;
  /** The lines the note under the name takes. */
  readonly noteLines: number;
}

/** Every stepper of the form, as it is drawn. */
function steppers(): Stepped[] {
  const groups = [...(host?.querySelectorAll<HTMLElement>('[role="group"][aria-label]') ?? [])];
  return groups
    .filter((group) => group.querySelectorAll('[role="button"]').length === 2)
    .map((group) => {
      const [less, more] = [...group.querySelectorAll<HTMLElement>('[role="button"]')];
      const value = group.querySelector<HTMLElement>('[aria-live]');
      const note = group.querySelector('[dir]')?.nextElementSibling;
      if (less === undefined || more === undefined || value === null) {
        throw new Error('a stepper without its keys or its value');
      }
      const lineHeight = note == null ? 1 : parseFloat(getComputedStyle(note).lineHeight);
      return {
        name: group.getAttribute('aria-label') ?? '',
        less: less.getBoundingClientRect(),
        more: more.getBoundingClientRect(),
        value: value.textContent,
        whole: value.scrollWidth <= value.clientWidth,
        noteLines: note == null ? 0 : Math.round(note.getBoundingClientRect().height / lineHeight),
      };
    });
}

/** The day of the start that the form names by its longest word in a language. */
function longestDay(locale: Locale): { readonly startAt: number; readonly now: number } {
  const say = (key: MessageKey) => translate(locale, key);
  // A quarter to one in the afternoon by the town's clock; a day after "now" is tomorrow.
  const tomorrow = say('request.when.tomorrow').length >= say('request.when.today').length;
  const startAt = START_AT + 3 * 3600 + 45 * 60;
  return { startAt, now: tomorrow ? startAt - 24 * 3600 + 60 : startAt - 60 };
}

const cases = supportedLocales.flatMap((locale) =>
  (['ios', 'android', 'web'] as const).flatMap((system) =>
    [false, true]
      .filter((wide) => system === 'web' || !wide)
      .map((wide) => ({ locale, system, wide, where: wide ? 'a desk' : 'a phone' })),
  ),
);

describe.each(cases)('the steppers of the form, in "$locale" on $system, on $where', (one) => {
  const { locale, system, wide } = one;

  it('stand their keys in one column, whatever the values, and show each value whole', async () => {
    const { startAt, now } = longestDay(locale);
    const lengths = [3 * 3600, MAX_OUTING_SECONDS - DURATION_STEP_SECONDS];
    const columns = new Set<string>();
    for (const durationSeconds of lengths) {
      const form: RequestForm = { ...firstForm, when: { kind: 'at', startAt }, durationSeconds };
      await show(locale, system, wide, form, now);

      const drawn = steppers();
      expect(drawn.map((stepper) => stepper.name)).toEqual([
        translate(locale, 'request.when.day'),
        translate(locale, 'request.when.time'),
        translate(locale, 'request.duration'),
      ]);
      // The widest values are on the form: two figures of the hour, its half of the day where the
      // language writes one, the longest word for a day, two figures of hours of a length.
      const [day, time, duration] = drawn.map((stepper) => stepper.value);
      expect(time).toMatch(/^12:45/);
      expect([
        translate(locale, 'request.when.today'),
        translate(locale, 'request.when.tomorrow'),
      ]).toContain(day);
      if (durationSeconds > 3 * 3600) expect(duration).toMatch(/^23/);

      for (const stepper of drawn) {
        expect(stepper.whole, `${stepper.name}: "${stepper.value}" is cut`).toBe(true);
        expect(stepper.noteLines, `${stepper.name}: its note`).toBeLessThanOrEqual(2);
        expect(Math.abs(stepper.less.left - (drawn[0]?.less.left ?? 0))).toBeLessThanOrEqual(
          WITHIN,
        );
        expect(Math.abs(stepper.more.left - (drawn[0]?.more.left ?? 0))).toBeLessThanOrEqual(
          WITHIN,
        );
      }
      columns.add(
        `${Math.round(drawn[0]?.less.left ?? 0)}|${Math.round(drawn[0]?.more.left ?? 0)}`,
      );
      root?.unmount();
      host?.remove();
      root = undefined;
    }
    // A step to the widest length moves no key: the column is where it was.
    expect(columns.size).toBe(1);
  });
});
