import { journalEndpoint, type JournalSqlDatabase } from '@promenade/contracts';
import { AppState } from 'react-native';

import { askEndpoint } from '../api/endpoint';
import { ensureGuest } from '../identity';

import { sendJournal } from './send';
import { startJournalScheduler, thenWhenAcknowledged, type JournalScheduler } from './scheduler';
import { createJournalTransport } from './transport';

export interface DeviceJournalOptions {
  /**
   * Run after a pass that removed entries the server acknowledged, before the
   * next pass: the server now holds what they did. Nothing when left out.
   */
  readonly acknowledged?: () => Promise<unknown>;
}

/**
 * Starts the sender over the device's database: it runs while the application
 * is in the foreground, with back-off. Call `nudge()` after writing an entry.
 */
export function startDeviceJournal(
  database: JournalSqlDatabase,
  options: DeviceJournalOptions = {},
): JournalScheduler {
  const transport = createJournalTransport({
    ensureGuest,
    send: (batch) => askEndpoint(journalEndpoint, { body: batch }),
  });
  const send = () =>
    sendJournal({ database, transport, mayContinue: () => AppState.currentState === 'active' });
  const { acknowledged } = options;

  return startJournalScheduler({
    pass: acknowledged === undefined ? send : thenWhenAcknowledged(send, acknowledged),
    foreground: {
      isForeground: () => AppState.currentState === 'active',
      subscribe(listener) {
        const subscription = AppState.addEventListener('change', (state) => {
          listener(state === 'active');
        });
        return () => {
          subscription.remove();
        };
      },
    },
  });
}
