import { describe, expect, it } from 'vitest';

import { NotifierError, NotifierTimeoutError } from '../notifier.port.ts';
import { FaultyNotifier } from './faulty-notifier.ts';
import { RecordingNotifier } from './recording-notifier.ts';

const message = { to: 'a@b.test', subject: 's', text: 't', reference: '<r@x.invalid>' };

describe('the fault-injecting double of the Notifier', () => {
  it('fails, times out and answers slowly as it is told, then passes messages on', async () => {
    const inner = new RecordingNotifier();
    const notifier = new FaultyNotifier(inner);
    notifier.inject({ kind: 'fail' });
    notifier.inject({ kind: 'time-out', afterMs: 1 });
    notifier.inject({ kind: 'slow', delayMs: 1 });

    await expect(notifier.sendEmail(message)).rejects.toBeInstanceOf(NotifierError);
    await expect(notifier.sendEmail(message)).rejects.toBeInstanceOf(NotifierTimeoutError);
    await notifier.sendEmail(message);
    await notifier.sendEmail(message);

    expect(notifier.calls).toHaveLength(4);
    expect(inner.emails).toHaveLength(2);
  });

  it('keeps failing until cleared', async () => {
    const inner = new RecordingNotifier();
    const notifier = new FaultyNotifier(inner);
    notifier.inject({ kind: 'fail' }, Infinity);

    await expect(notifier.sendEmail(message)).rejects.toThrow();
    await expect(notifier.sendEmail(message)).rejects.toThrow();
    notifier.clear();
    await notifier.sendEmail(message);

    expect(inner.emails).toEqual([message]);
  });
});
