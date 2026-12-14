import type { NotificationIntent } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { emailWords } from './messages.ts';

const held: NotificationIntent = {
  kind: 'run-held',
  recipient: { kind: 'administrators' },
  payload: {
    heldRunId: '12',
    regionId: 'region-of-the-run',
    checkId: 'map',
    closures: { would: 41, limit: 20 },
    area: { areaId: 'area-of-the-run', wouldPerMille: 209, limitPerMille: 50 },
    consolePath: '/changes/held/12',
  },
};

describe('the words of a notification', () => {
  it('say what happened and where to look, in Russian', () => {
    const words = emailWords(held, 'ru');

    expect(words.subject).toBe('Запуск 12 базы задержан: из него не применено ничего');
    expect(words.text).toContain('Он закрыл бы 41 место при пределе 20.');
    expect(words.text).toContain('Он изменил бы 20,9 % мест одного района при пределе 5 %.');
    expect(words.text).toContain('Выпустите или отбросьте его в консоли: /changes/held/12');
  });

  it('say the same in English', () => {
    const words = emailWords(held, 'en');

    expect(words.subject).toBe('Run 12 of the base is held: nothing of it was applied');
    expect(words.text).toContain('It would have closed 41 places; the limit is 20.');
    expect(words.text).toContain(
      'It would have changed 20.9% of the places of one area; the limit is 5%.',
    );
    expect(words.text).toContain('Release it or discard it in the console: /changes/held/12');
  });

  it('name no identifier but the run and the path, and leave out the area when none passed its limit', () => {
    const words = emailWords({ ...held, payload: { ...held.payload, area: null } }, 'en');

    expect(words.text).not.toContain('region-of-the-run');
    expect(words.text).not.toContain('area-of-the-run');
    expect(words.text).not.toContain('one area');
    expect(words.text).toContain('It would have closed 41 places');
  });
});
