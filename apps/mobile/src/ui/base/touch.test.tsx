// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Touch } from './Touch';

/**
 * A control answers a press as it is drawn, even in the moment between the
 * task that drew it and the later one in which React runs the effects of that
 * render. A busy machine stretches that moment; a test that presses a control
 * as soon as it is shown lands in it.
 */

afterEach(cleanup);

/** Longer than the five milliseconds React's scheduler runs before it lets other work in. */
const LONGER_THAN_A_SLICE_MS = 10;

/** Holds the thread, as rendering a whole screen on a busy machine does. */
function hold(milliseconds: number) {
  const until = performance.now() + milliseconds;
  while (performance.now() < until) {
    // Held.
  }
}

/** Whether the effects of the second render have run. */
const effects = { ran: false };

interface Drawn {
  readonly label: string;
  readonly onPress?: () => void;
  readonly disabled?: boolean;
}

/**
 * What the control is: a button, which the web draws as a `<button>` — one
 * that is disabled takes no click whatever its handlers —, or one of a set of
 * choices, which it draws as a `<div>` that only its handlers keep from acting.
 */
type Role = 'button' | 'radio';

/**
 * A control drawn one way and then, once `change` settles — as an answer
 * comes —, another, in a render long enough that React leaves its effects to
 * a later task.
 */
function Changing({
  role,
  before,
  after,
  change,
}: {
  readonly role: Role;
  readonly before: Drawn;
  readonly after: Drawn;
  readonly change: Promise<void>;
}) {
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    void change.then(() => {
      setChanged(true);
    });
  }, [change]);
  useEffect(() => {
    effects.ran = changed;
  }, [changed]);
  if (changed) hold(LONGER_THAN_A_SLICE_MS);
  const drawn = changed ? after : before;
  return (
    <Touch role={role} aria-label={drawn.label} onPress={drawn.onPress} disabled={drawn.disabled} />
  );
}

/**
 * Draws `before`, lets the change come, and presses the control the moment it
 * is drawn as `after`: in the microtask after the task that drew it. Says
 * whether the effects of that render had run by then.
 */
async function pressAsSoonAsDrawn(role: Role, before: Drawn, after: Drawn) {
  effects.ran = false;
  const change = Promise.withResolvers<undefined>();
  render(<Changing role={role} before={before} after={after} change={change.promise} />);

  const pressed: { effectsRan?: boolean } = {};
  const watch = new MutationObserver(() => {
    const control = document.querySelector<HTMLElement>(`[aria-label="${after.label}"]`);
    if (control === null || pressed.effectsRan !== undefined) return;
    pressed.effectsRan = effects.ran;
    control.click();
  });
  watch.observe(document.body, { subtree: true, childList: true, attributes: true });
  change.resolve(undefined);
  await waitFor(() => {
    expect(pressed.effectsRan).toBeDefined();
  });
  watch.disconnect();
  return pressed.effectsRan;
}

describe('a control', () => {
  it('answers a press as soon as it is ready again, before the effects of that render have run', async () => {
    const onPress = vi.fn();

    const effectsRan = await pressAsSoonAsDrawn(
      'button',
      { label: 'Busy' },
      { label: 'Ready', onPress },
    );

    // The press came in the moment this test is for.
    expect(effectsRan).toBe(false);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('takes no press once it is disabled, before the effects of that render have run', async () => {
    const onPress = vi.fn();

    const effectsRan = await pressAsSoonAsDrawn(
      'radio',
      { label: 'Ready', onPress },
      { label: 'Off', onPress, disabled: true },
    );

    expect(effectsRan).toBe(false);
    expect(onPress).not.toHaveBeenCalled();
  });
});
