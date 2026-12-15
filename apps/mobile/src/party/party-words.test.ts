import type { PartyMemberView, PartyOption } from '@promenade/contracts';
import { interfaceCatalogue, createTranslator } from '@promenade/i18n';
import { describe, expect, it } from 'vitest';

import { optionWords } from './party-words';

const ids = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  '44444444-4444-4444-8444-444444444444',
] as const;
const member = (
  index: number,
  name: string,
  role: 'organizer' | 'participant' = 'participant',
): PartyMemberView => ({
  memberId: ids[index] ?? '',
  name,
  role,
  language: 'ru',
  answered: true,
});
const members = [
  member(0, 'Дима', 'organizer'),
  member(1, 'Аня'),
  member(2, 'Оля'),
  member(3, 'Павел'),
];

const option: PartyOption = {
  optionNumber: 0,
  votesFor: 0,
  votesAgainst: 0,
  shares: [
    {
      memberId: ids[0],
      satisfaction: 0,
      themes: [],
      missing: ['food'],
      least: false,
      dealbreakers: [],
    },
    {
      memberId: ids[1],
      satisfaction: 3000,
      themes: [{ themeId: 'architecture', stops: 3 }],
      missing: [],
      least: false,
      dealbreakers: [],
    },
    {
      memberId: ids[2],
      satisfaction: 0,
      themes: [],
      missing: ['nightlife'],
      least: true,
      dealbreakers: ['no-alcohol'],
    },
    { memberId: ids[3], satisfaction: 0, themes: [], missing: [], least: false, dealbreakers: [] },
  ],
};

describe('the line and the tags of a Party option (PTY-8)', () => {
  const ru = createTranslator(interfaceCatalogue, 'ru');
  const en = createTranslator(interfaceCatalogue, 'en');

  it('says what is in it for whom, names who gets least honestly, and never promises it suits everyone', () => {
    const words = optionWords(ru.t, option, members, true);

    expect(words.line).toBe(
      'Аня: архитектура, 3 места, Дима: пауза на кофе; меньше всех получает Оля',
    );
    expect(words.line).not.toMatch(/всем|everyone/i);
    expect(words.tags).toEqual([
      { member: 'Дима', got: 'пауза на кофе' },
      { member: 'Аня', got: 'архитектура, 3 места' },
      { member: 'Оля', got: 'нет: бары и ночная жизнь; без баров' },
      { member: 'Павел', got: 'всё равно' },
    ]);
  });

  it('says the same in English', () => {
    const words = optionWords(en.t, option, members, false);

    expect(words.line).toBe('Аня: architecture, 3 places; Оля gets the least');
    expect(words.tags[0]).toEqual({ member: 'Дима', got: 'no food and coffee' });
    expect(words.tags[2]).toEqual({ member: 'Оля', got: 'no bars and nightlife; no bars' });
  });

  it('says only that no dealbreaker is broken where nobody gets what they like', () => {
    const nothing: PartyOption = {
      ...option,
      shares: option.shares.map((share) => ({ ...share, themes: [], least: false })),
    };
    expect(optionWords(en.t, nothing, members, false).line).toBe(
      'No dealbreaker is broken; little here of anyone’s favourite themes',
    );
  });
});
