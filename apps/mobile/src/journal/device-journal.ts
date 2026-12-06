import { journalEndpoint, type JournalSqlDatabase } from '@promenade/contracts';
import { AppState } from 'react-native';

import { askEndpoint } from '../api/endpoint';
import { ensureGuest } from '../identity';

import { sendJournal } from './send';
import { startJournalScheduler, type JournalScheduler } from './scheduler';
import { createJournalTransport } from './transport';

/**
 * Starts the sender over the device's database: it runs while the application
 * is in the foreground, with back-off. Call `nudge()` after writing an entry.
 */
export function startDeviceJournal(database: JournalSqlDatabase): JournalScheduler {
  const transport = createJournalTransport({
    ensureGuest,
    send: (batch) => askEndpoint(journalEndpoint, { body: batch }),
  });

  return startJournalScheduler({
    pass: () =>
      sendJournal({ database, transport, mayContinue: () => AppState.currentState === 'active' }),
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
