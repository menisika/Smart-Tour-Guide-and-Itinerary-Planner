import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { devicePosition, LOCATE_TIMEOUT_MS, type PositionAnswer } from './position';

/**
 * The position of the device against a double of `expo-location` whose
 * question and reading answer when a test says so, or never: a browser keeps
 * its question of the permission open until the person answers it.
 */
const location = vi.hoisted(() => {
  const never = () => new Promise<never>(() => undefined);
  const double: {
    question: () => Promise<{ granted: boolean; status: string }>;
    reading: () => Promise<{ coords: { longitude: number; latitude: number } }>;
    never: () => Promise<never>;
  } = { question: never, reading: never, never };
  return double;
});

vi.mock('expo-location', () => ({
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: () => location.question(),
  getForegroundPermissionsAsync: () => location.question(),
  getCurrentPositionAsync: () => location.reading(),
}));

beforeEach(() => {
  vi.useFakeTimers();
  location.question = location.never;
  location.reading = location.never;
});

afterEach(() => {
  vi.useRealTimers();
});

/** What `locate` answers once the time given has passed, or `pending` while it has not answered. */
async function answerAfter(milliseconds: number): Promise<PositionAnswer | 'pending'> {
  let answer: PositionAnswer | 'pending' = 'pending';
  void devicePosition.locate().then((given) => {
    answer = given;
  });
  await vi.advanceTimersByTimeAsync(milliseconds);
  return answer;
}

describe('the position of the device: a wait with an end', () => {
  it('a question of the permission left unanswered ends the wait as a refusal', async () => {
    expect(await answerAfter(LOCATE_TIMEOUT_MS - 1)).toBe('pending');
    expect(await answerAfter(LOCATE_TIMEOUT_MS)).toEqual({ kind: 'denied' });
  });

  it('the limit counts from the press, the question included, not from the reading', async () => {
    // The person answers late in the time given; the reading then never comes.
    location.question = () =>
      new Promise((resolve) => {
        setTimeout(() => {
          resolve({ granted: true, status: 'granted' });
        }, LOCATE_TIMEOUT_MS - 1_000);
      });

    expect(await answerAfter(LOCATE_TIMEOUT_MS)).toEqual({ kind: 'unavailable' });
  });

  it('answers with the position as soon as it is read', async () => {
    location.question = () => Promise.resolve({ granted: true, status: 'granted' });
    location.reading = () => Promise.resolve({ coords: { longitude: 2.5, latitude: 1.25 } });

    expect(await answerAfter(0)).toEqual({ kind: 'position', position: [2.5, 1.25] });
  });

  it('a refusal is a refusal, at once', async () => {
    location.question = () => Promise.resolve({ granted: false, status: 'denied' });

    expect(await answerAfter(0)).toEqual({ kind: 'denied' });
  });
});
