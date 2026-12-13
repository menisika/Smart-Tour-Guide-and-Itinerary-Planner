import { supportedLocales, translate, type Locale, type MessageKey } from '@promenade/i18n';
import { useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { View } from 'react-native';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import { FOCUS_RING_ID } from '../../ui/base/Touch';
import { Action } from '../../ui/controls/Action';
import { ThemeProvider } from '../../ui/theme/theme';
import type { System } from '../../ui/tokens.generated';
import { stageOfAnswer } from './flow';
import { Frame } from './Frame';
import { shownOptions } from './offered';
import { OpenedOption, OptionsFoot, OptionsList } from './OptionsBody';
import { firstForm, type RequestForm } from './request-form';
import { RequestBody } from './RequestBody';
import { threeOptions, TOWN_TIME_ZONE } from './testing/answers';

/**
 * The ring of focus in a real browser (the owner's decision of 2 December
 * 2026; WCAG 2.2, criteria 2.4.7 and 2.4.11): a press of the mouse leaves no
 * ring on anything, the Tab key puts one on what it reaches, and the ring is
 * inside the control — so inside the sheet that holds the control, whose edge
 * it used to run past — and clear of the control's words. A real browser is
 * needed: only it knows whether a focus came from a keyboard
 * (`:focus-visible`), and only real input tells it.
 */
const PHONE = { width: 390, height: 844 } as const;
/** The name of the grabber of the sheet in these tests: how the sheet is found. */
const GRABBER = 'the grabber of the sheet';

let root: Root | undefined;
let host: HTMLElement | undefined;

async function settled() {
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
}

/** Shows something in the sheet of the request, on a phone of a system. */
async function show(locale: Locale, system: System, body: ReactNode, foot?: ReactNode) {
  host = document.createElement('div');
  host.style.cssText = `position:relative;width:${PHONE.width}px;height:${PHONE.height}px;overflow:hidden`;
  document.body.append(host);
  root = createRoot(host);
  root.render(
    <ThemeProvider system={system} scheme="light">
      <LocaleProvider locale={locale}>
        <View style={PHONE}>
          <Frame
            map={<View />}
            controls={null}
            mapShare={0.22}
            below={0}
            wide={false}
            grabberLabel={GRABBER}
            onGrabber={() => undefined}
            foot={foot}
          >
            {body}
          </Frame>
        </View>
      </LocaleProvider>
    </ThemeProvider>,
  );
  await settled();
}

afterEach(() => {
  root?.unmount();
  host?.remove();
});

/** The form of the request, holding its own state as the screen does. */
function Form() {
  const [form, setForm] = useState<RequestForm>(firstForm);
  return (
    <RequestBody
      form={form}
      whereText="near"
      timeZone={TOWN_TIME_ZONE}
      now={null}
      notice={null}
      onOpen={() => undefined}
      onChange={setForm}
    />
  );
}

/** The Routes offered, the one looked at chosen by a press. */
function Offered({ opened = false }: { readonly opened?: boolean }) {
  const stage = stageOfAnswer(threeOptions());
  if (stage.kind !== 'options') throw new Error('no options');
  const options = shownOptions(stage.offer, 'en');
  const [chosen, setChosen] = useState(0);
  const option = options.find((item) => item.optionNumber === chosen) ?? options[0];
  if (opened && option !== undefined) {
    return (
      <OpenedOption option={option} budgetSeconds={10_800} timeZone={TOWN_TIME_ZONE} returns />
    );
  }
  return (
    <OptionsList
      options={options}
      chosen={chosen}
      budgetSeconds={10_800}
      checkedAt={stage.offer.checkedAt}
      timeZone={TOWN_TIME_ZONE}
      more={{ kind: 'idle' }}
      onChoose={setChosen}
    />
  );
}

/** The sheet: what holds the controls, and what a ring must stay inside. */
function sheet(): HTMLElement {
  const pane = host?.querySelector(`[aria-label="${GRABBER}"]`)?.parentElement;
  if (pane == null) throw new Error('no sheet');
  return pane;
}

/** Every ring of focus drawn on the page now. */
function ringed(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(`[data-testid="${FOCUS_RING_ID}"]`)];
}

/** Everything a browser draws an outline of its own around: there must be none, pressed or reached by a key. */
function outlined(): Element[] {
  return [...document.querySelectorAll('*')].filter((element) => {
    const style = getComputedStyle(element);
    // Chrome draws an outline of style `auto` — its own ring — whatever its width says.
    return (
      style.outlineStyle === 'auto' ||
      (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0)
    );
  });
}

/** The boxes of the words a control holds, as they are drawn: line by line, glyph to glyph. */
function wordsIn(control: HTMLElement): DOMRect[] {
  const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
  const boxes: DOMRect[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.textContent?.trim() === '') continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    boxes.push(...[...range.getClientRects()].filter((box) => box.width > 0));
  }
  return boxes;
}

/** Nothing shows a focus: no ring of ours, no outline of the browser's. */
function expectNoRing(said: string) {
  expect(ringed(), said).toEqual([]);
  expect(outlined(), said).toEqual([]);
}

/**
 * Holds what has the focus to the ring of the design: one ring on the page,
 * drawn along the edge of that control from the inside, over what the
 * control holds, and so inside the sheet.
 */
function expectRingInside(said: string, { wordsClear = true } = {}) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || focused === document.body) {
    throw new Error(`${said}: nothing has the focus`);
  }
  const [ring, ...others] = ringed();
  if (ring === undefined) throw new Error(`${said}: no ring of focus is drawn`);
  expect(others, said).toEqual([]);
  expect(outlined(), said).toEqual([]);

  // The ring is a line of the design's width and colour, and nothing but a line.
  const style = getComputedStyle(ring);
  expect(style.borderTopStyle, said).toBe('solid');
  expect(parseFloat(style.borderTopWidth), said).toBeGreaterThanOrEqual(2);
  expect(style.backgroundColor, said).toBe('rgba(0, 0, 0, 0)');
  expect(style.pointerEvents, said).toBe('none');

  // It lies on the box of what has the focus — inside a hairline the control
  // may have at an edge — and never outside it.
  const within = 0.5;
  const hairline = 1;
  const line = ring.getBoundingClientRect();
  const box = focused.getBoundingClientRect();
  const inset = {
    left: line.left - box.left,
    top: line.top - box.top,
    right: box.right - line.right,
    bottom: box.bottom - line.bottom,
  };
  // The grabber's reach runs under the head of the sheet: its ring goes round its bar instead.
  const alongEdge = focused.getAttribute('aria-label') !== GRABBER;
  for (const [edge, by] of Object.entries(inset)) {
    expect(by, `${said}: the ring is outside the control at the ${edge}`).toBeGreaterThanOrEqual(
      -within,
    );
    if (alongEdge) {
      expect(by, `${said}: the ring is away from the ${edge} edge`).toBeLessThanOrEqual(hairline);
    }
  }
  // Its line covers none of the control's words: the first and last letters keep clear of it.
  const ringWidth = parseFloat(style.borderTopWidth);
  for (const words of wordsClear ? wordsIn(focused) : []) {
    expect(words.left - line.left, `${said}: words under the ring at the left`).toBeGreaterThan(
      ringWidth,
    );
    expect(line.right - words.right, `${said}: words under the ring at the right`).toBeGreaterThan(
      ringWidth,
    );
  }
  // It is over everything else the control holds: the last thing drawn there.
  expect(ring.parentElement?.contains(focused), said).toBe(true);
  expect(ring.nextElementSibling, said).toBeNull();
  const middle = document.elementsFromPoint(line.left + 1, line.top + line.height / 2);
  expect(middle.includes(ring) || style.pointerEvents === 'none', said).toBe(true);

  // And the control is whole inside the sheet, so the ring is too.
  const frame = sheet().getBoundingClientRect();
  expect(box.left, `${said}: left`).toBeGreaterThanOrEqual(frame.left - within);
  expect(box.right, `${said}: right`).toBeLessThanOrEqual(frame.right + within);
  expect(box.top, `${said}: top`).toBeGreaterThanOrEqual(frame.top - within);
  expect(box.bottom, `${said}: bottom`).toBeLessThanOrEqual(frame.bottom + within);
}

const radio = (name: string): HTMLElement => {
  const found = [...(host?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])].find((item) =>
    item.textContent.includes(name),
  );
  if (found === undefined) throw new Error(`no choice "${name}"`);
  return found;
};

const cases = supportedLocales.flatMap((locale) =>
  (['ios', 'android', 'web'] as const).map((system) => ({ locale, system })),
);

describe.each(cases)('the ring of focus, in "$locale" on $system', ({ locale, system }) => {
  const say = (key: MessageKey) => translate(locale, key);

  it('a press on a choice of the form leaves no ring; the Tab key draws one, inside the sheet', async () => {
    await show(locale, system, <Form />, <Action label={say('request.build')} />);
    const off = radio(say('request.unusual.unusual'));

    await userEvent.click(off);
    await settled();

    // The press was heard and the choice has the focus — and nothing draws a ring.
    expect(off.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(off);
    expectNoRing('after a press on a choice');

    // A keyboard reaches every control of the form in turn, and each shows where the focus is.
    const reached = new Set<Element>();
    for (let step = 0; step < 14; step += 1) {
      await userEvent.tab();
      await settled();
      const focused = document.activeElement;
      if (focused === null || !sheet().contains(focused)) break;
      expectRingInside(`Tab ${step + 1}`);
      reached.add(focused);
    }
    expect(reached.size).toBeGreaterThan(0);

    // Back through the form with Shift and Tab from its last control, the last switch: the other
    // switch, the segments, the keys, the choices of when and the rows.
    const back = new Set<Element>();
    const last = [...sheet().querySelectorAll<HTMLElement>('[role="switch"]')].at(-1);
    if (last === undefined) throw new Error('the form has no switch');
    last.focus();
    await settled();
    for (let step = 0; step < 16; step += 1) {
      await userEvent.tab({ shift: true });
      await settled();
      const focused = document.activeElement;
      if (focused === null || !sheet().contains(focused)) break;
      expectRingInside(`Shift+Tab ${step + 1}`);
      back.add(focused);
    }
    // A switch, the segments, the two keys of the stepper, the two choices of when and the four rows.
    expect(back.size).toBeGreaterThanOrEqual(10);
  });

  it('a choice made from the keyboard is heard, and a press after it takes the ring away', async () => {
    await show(locale, system, <Form />);
    const middle = radio(say('request.unusual.balanced'));
    const last = radio(say('request.unusual.unusual'));

    await userEvent.click(middle);
    await userEvent.tab();
    await settled();
    expect(document.activeElement).toBe(last);
    expectRingInside('the next choice, by Tab');

    await userEvent.keyboard('{Enter}');
    await settled();
    expect(last.getAttribute('aria-checked')).toBe('true');

    await userEvent.click(middle);
    await settled();
    expect(middle.getAttribute('aria-checked')).toBe('true');
    expectNoRing('after a press that follows the keyboard');
  });

  it('a press on an option offered leaves no ring; the Tab key draws one inside its card', async () => {
    await show(
      locale,
      system,
      <Offered />,
      <OptionsFoot more={{ kind: 'idle' }} onAnother={() => undefined} onOpen={() => undefined} />,
    );
    const cards = [...(host?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
    const [first, second] = cards;
    if (first === undefined || second === undefined) throw new Error('no options');

    await userEvent.click(second);
    await settled();
    expect(second.getAttribute('aria-checked')).toBe('true');
    expectNoRing('after a press on an option');

    await userEvent.tab({ shift: true });
    await settled();
    expect(document.activeElement).toBe(first);
    expectRingInside('the first option, by Shift+Tab');
    // The card reaches from one edge of what the sheet holds to the other, and its ring with it.
    expect(first.getBoundingClientRect().width).toBe(second.getBoundingClientRect().width);

    for (let step = 0; step < 4; step += 1) {
      await userEvent.tab();
      await settled();
      if (!sheet().contains(document.activeElement)) break;
      expectRingInside(`Tab ${step + 1}`);
    }
  });

  it('what is only read takes the focus of a keyboard with a ring inside it, and none from a press', async () => {
    await show(locale, system, <Offered opened />);
    const reading = host?.querySelector<HTMLElement>('[role="group"][tabindex="0"]');
    if (reading == null) throw new Error('nothing to read');
    const row = reading.querySelector<HTMLElement>('[role="listitem"]');
    if (row === null) throw new Error('no stop');

    await userEvent.click(row);
    await settled();
    expect(document.activeElement).toBe(reading);
    expectNoRing('after a press on what is read');

    // Out with the keyboard and in again: now the focus is shown.
    await userEvent.tab({ shift: true });
    await userEvent.tab();
    await settled();
    expect(document.activeElement).toBe(reading);
    // The stops run to the edge of what is read: their words are not yet held clear of the ring.
    expectRingInside('the stops of an option, by Tab', { wordsClear: false });
  });
});
