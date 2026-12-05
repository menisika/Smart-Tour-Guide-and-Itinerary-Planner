import { createRoot, type Root } from 'react-dom/client';
import { View } from 'react-native';
import { afterEach, describe, expect, it } from 'vitest';

import { ThemeProvider } from '../theme/theme';
import { Variant, Variants } from './Variants';

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  root?.unmount();
  host?.remove();
});

/** A list of the Routes offered, each by its name and its times, in a column so wide. */
async function show(width: number, cards: readonly { name: string; times: string }[]) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  root.render(
    <ThemeProvider scheme="light" system="web">
      <View style={{ width }}>
        <Variants label="Routes">
          {cards.map((card) => (
            <Variant
              key={card.name}
              name={card.name}
              why="Leaning to the main sights"
              times={card.times}
              facts="6 places · 2.4 km"
              reserve="23 min to spare"
              places={[{ kind: 'park' }]}
              chosen={false}
            />
          ))}
        </Variants>
      </View>
    </ThemeProvider>,
  );
  await expect.poll(() => document.querySelectorAll('[role="radio"]').length).toBe(cards.length);
}

/** Where the name and the times of each card are drawn. */
function heads(cards: readonly { name: string; times: string }[]) {
  const boxes = [...document.querySelectorAll<HTMLElement>('[role="radio"]')];
  return cards.map((card, index) => {
    // The deepest element that holds the whole text: the text itself.
    const find = (text: string) => {
      const all = [...(boxes[index]?.querySelectorAll<HTMLElement>('*') ?? [])];
      const node = all.filter((element) => element.textContent === text).at(-1);
      if (node === undefined) throw new Error(`no "${text}" in the card`);
      return node.getBoundingClientRect();
    };
    return { name: find(card.name), times: find(card.times) };
  });
}

/** Whether the times of a head stand under its name rather than beside it. */
const under = (head: { name: DOMRect; times: DOMRect }) => head.times.top >= head.name.bottom - 1;

describe('the heads of the Routes offered, on the web', () => {
  it('puts the times beside the names where every card has room for them', async () => {
    const cards = [
      { name: 'Classic', times: '10:00 – 12:37' },
      { name: 'Unusual', times: '10:00 – 11:39' },
    ];
    await show(390, cards);
    await expect.poll(() => heads(cards).map(under)).toEqual([false, false]);
  });

  it('puts the times of every card under its name where one card has no room for them', async () => {
    const cards = [
      { name: 'Classic', times: '10:00 – 12:37' },
      { name: 'With the guide and a long walk', times: '10:00 AM – 12:37 PM' },
      { name: 'Unusual', times: '10:00 – 11:39' },
    ];
    await show(390, cards);
    await expect.poll(() => heads(cards).map(under)).toEqual([true, true, true]);
  });
});
