import { useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Pressable, Text, View } from 'react-native';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import { Options } from '../controls/Options';
import { ThemeProvider } from '../theme/theme';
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

async function show() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  root.render(
    <ThemeProvider scheme="light" system="web">
      <Page />
    </ThemeProvider>,
  );
  await expect
    .poll(() => document.querySelector('[aria-label="Where"][role="button"]'))
    .not.toBeNull();
}

const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]');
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
