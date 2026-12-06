import { createRoot, type Root } from 'react-dom/client';
import { Text, View } from 'react-native';
import { afterEach, describe, expect, it } from 'vitest';

import { ThemeProvider } from '../../ui/theme/theme';
import { Frame } from './Frame';

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  root?.unmount();
  host?.remove();
});

/** A wide window of the request, its panel holding a few lines. */
async function show(hug: boolean) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  root.render(
    <ThemeProvider scheme="light" system="web">
      <View style={{ width: 1280, height: 800 }}>
        <Frame
          map={<View testID="map" />}
          controls={null}
          mapShare={0.5}
          below={0}
          wide
          grabberLabel="Grabber"
          onGrabber={() => undefined}
          hug={hug}
        >
          <Text testID="lines">{'Not enough time\nAdd 15 min'}</Text>
        </Frame>
      </View>
    </ThemeProvider>,
  );
  await expect.poll(() => document.querySelector('[data-testid="lines"]')).not.toBeNull();
}

/** How tall the glass of the panel is drawn. */
function panelHeight() {
  const lines = document.querySelector<HTMLElement>('[data-testid="lines"]');
  let node: HTMLElement | null = lines;
  // The glass is the nearest box round the lines that is wider than they need: the panel.
  while (node !== null && node.getBoundingClientRect().width < 400) node = node.parentElement;
  return node?.getBoundingClientRect().height ?? 0;
}

describe('the panel of a wide window', () => {
  it('fills the height of the window for the form and the options', async () => {
    await show(false);
    await expect.poll(panelHeight).toBeGreaterThan(700);
  });

  it('is as tall as a state of a few lines holds', async () => {
    await show(true);
    await expect.poll(panelHeight).toBeGreaterThan(0);
    expect(panelHeight()).toBeLessThan(200);
  });
});
