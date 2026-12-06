// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ThemeProvider } from '../theme/theme';
import { HOLD, Stepper } from './Stepper';

/** A stepper of a number from 0 to `most`, as a screen holds one. */
function Counted({ most }: { readonly most: number }) {
  const [value, setValue] = useState(0);
  return (
    <ThemeProvider>
      <Stepper
        name="Count"
        value={String(value)}
        less="Less"
        more="More"
        onLess={
          value > 0
            ? () => {
                setValue(value - 1);
              }
            : undefined
        }
        onMore={
          value < most
            ? () => {
                setValue(value + 1);
              }
            : undefined
        }
      />
    </ThemeProvider>
  );
}

/** The value, as a screen reader is told it. */
const shown = () =>
  Number(
    screen.getByRole('group', { name: 'Count' }).querySelector('[aria-live]')?.textContent ?? '',
  );
const more = () => screen.getByRole('button', { name: 'More' });
/** Time passes, a few milliseconds at a time: the screen draws each step before the next, as a browser does. */
async function wait(milliseconds: number) {
  for (let left = milliseconds; left > 0; left -= Math.min(left, 10)) {
    await act(async () => {
      vi.advanceTimersByTime(Math.min(left, 10));
      await Promise.resolve();
    });
  }
}
/** The primary button of a mouse, with no key held beside it: what starts a press. */
const PRIMARY = { button: 0, buttons: 1, altKey: false, ctrlKey: false } as const;
/** A press as a pointer makes it: down, held so long, up, and the click it ends in. */
async function pressFor(key: HTMLElement, milliseconds: number) {
  fireEvent.mouseDown(key, PRIMARY);
  await wait(milliseconds);
  fireEvent.mouseUp(key, PRIMARY);
  fireEvent.click(key);
  await wait(10);
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a stepper', () => {
  it('steps once for a press', async () => {
    render(<Counted most={100} />);
    await pressFor(more(), 100);
    expect(shown()).toBe(1);
  });

  it('steps on while a key is held, faster the longer it is held, and not again as it is let go', async () => {
    render(<Counted most={100} />);
    fireEvent.mouseDown(more(), PRIMARY);
    await wait(HOLD.delay - 1);
    expect(shown()).toBe(0);
    // A press begins a moment after the pointer goes down.
    await wait(100);
    expect(shown()).toBe(1);
    // The first repeats come slower than the later ones.
    await wait(HOLD.first);
    expect(shown()).toBe(2);
    await wait(2000);
    const afterTwoSeconds = shown();
    expect(afterTwoSeconds).toBeGreaterThan(2 + 2000 / HOLD.first);
    fireEvent.mouseUp(more(), PRIMARY);
    fireEvent.click(more());
    await wait(1000);
    expect(shown()).toBe(afterTwoSeconds);
  });

  it('stops at its bound however long the key is held', async () => {
    render(<Counted most={5} />);
    await pressFor(more(), 5000);
    expect(shown()).toBe(5);
    expect(more().getAttribute('aria-disabled')).toBe('true');
  });
});
