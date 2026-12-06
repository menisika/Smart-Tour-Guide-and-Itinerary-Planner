import { useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Pressable, Text, View } from 'react-native';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import { Options } from '../controls/Options';
import { ThemeProvider } from '../theme/theme';
import type { System } from '../tokens.generated';
import { Over } from './Over';

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  root?.unmount();
  host?.remove();
});

/** A page with a row that opens a sheet of three choices, the second chosen. */
function Page() {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ width: 390, height: 700 }}>
      <Pressable
        role="button"
        aria-label="Where"
        onPress={() => {
          setOpen(true);
        }}
      >
        <Text>Where</Text>
      </Pressable>
      <Pressable role="button" aria-label="Behind">
        <Text>Behind</Text>
      </Pressable>
      {open ? (
        <Over
          label="Where"
          title="Where"
          closeLabel="Close"
          onClose={() => {
            setOpen(false);
          }}
        >
          <Options
            name="Where"
            items={[{ label: 'Near me' }, { label: 'The centre' }, { label: 'The north' }]}
            chosen={1}
            onChoose={() => undefined}
          />
        </Over>
      ) : null}
    </View>
  );
}

async function show(system: System = 'web') {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  root.render(
    <ThemeProvider scheme="light" system={system}>
      <Page />
    </ThemeProvider>,
  );
  await expect
    .poll(() => document.querySelector('[aria-label="Where"][role="button"]'))
    .not.toBeNull();
}

const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]');
/** The keys of the sheet named "Close": the grabber, and the cross of its head where it has one. */
const closers = () => [
  ...(sheet()?.querySelectorAll<HTMLElement>('[role="button"][aria-label="Close"]') ?? []),
];
const opener = () => document.querySelector<HTMLElement>('[role="button"][aria-label="Where"]');

describe('a sheet that waits for an answer, on the web', () => {
  it('takes the focus to its choice, keeps Tab inside, and gives it back when Escape closes it', async () => {
    await show();
    opener()?.focus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(sheet).not.toBeNull();

    // The focus is on the choice the sheet holds.
    const chosen = sheet()?.querySelector('[role="radio"][aria-checked="true"]');
    expect(document.activeElement).toBe(chosen);

    // Round and round inside it: never the page behind.
    for (let step = 0; step < 8; step += 1) {
      await userEvent.tab();
      expect(sheet()?.contains(document.activeElement)).toBe(true);
    }
    for (let step = 0; step < 8; step += 1) {
      await userEvent.tab({ shift: true });
      expect(sheet()?.contains(document.activeElement)).toBe(true);
    }

    await userEvent.keyboard('{Escape}');
    await expect.poll(sheet).toBeNull();
    expect(document.activeElement).toBe(opener());
  });

  it('has a cross in its head that a mouse sees and presses, and gives the focus back', async () => {
    await show();
    opener()?.focus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(sheet).not.toBeNull();

    // The grabber, and the cross: the one with a sign, on the line of the title, at its end.
    const keys = closers();
    expect(keys).toHaveLength(2);
    const cross = keys.find((key) => key.querySelector('svg') !== null);
    const title = sheet()?.querySelector('[role="heading"]');
    if (cross === undefined || title == null) throw new Error('The head has no cross.');
    const at = cross.getBoundingClientRect();
    const line = title.getBoundingClientRect();
    const frame = sheet()?.getBoundingClientRect();
    if (frame === undefined) throw new Error('The sheet has no box.');
    expect(at.width).toBeGreaterThanOrEqual(44);
    expect(at.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(at.top + at.height / 2 - (line.top + line.height / 2))).toBeLessThanOrEqual(1);
    expect(at.left).toBeGreaterThanOrEqual(line.right);
    expect(at.right).toBeLessThanOrEqual(frame.right);

    // What a pointer finds at its middle is the cross, not the reach of the grabber above it.
    const hit = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
    expect(hit !== null && cross.contains(hit)).toBe(true);

    await userEvent.click(cross);
    await expect.poll(sheet).toBeNull();
    expect(document.activeElement).toBe(opener());
  });

  it('on Android, closes by the grabber and the system: no cross', async () => {
    await show('android');
    opener()?.click();
    await expect.poll(sheet).not.toBeNull();
    expect(closers()).toHaveLength(1);
    await userEvent.keyboard('{Escape}');
    await expect.poll(sheet).toBeNull();
  });

  it('closes on a press on the dimmed page around it', async () => {
    await show();
    opener()?.click();
    await expect.poll(sheet).not.toBeNull();
    const box = sheet()?.getBoundingClientRect();
    if (box === undefined) throw new Error('The sheet has no box.');
    // Above the sheet: the scrim.
    const above = document.elementFromPoint(box.left + box.width / 2, Math.max(2, box.top - 20));
    if (!(above instanceof HTMLElement)) throw new Error('Nothing above the sheet.');
    above.click();
    await expect.poll(sheet).toBeNull();
  });
});
