// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { connectedJournal, type JournalLink } from '../routes/collection/journal-link';
import { useDeviceDatabase } from './DeviceDatabaseContext';
// The phone's provider: the test build resolves the browser's twin by default.
import { DeviceDatabaseProvider } from './DeviceDatabaseProvider.tsx';
import { openNodeDatabase } from './testing/node-sqlite';

const journal = vi.hoisted(() => ({
  started: [] as unknown[],
  nudges: 0,
  stops: 0,
  append: () => Promise.reject(new Error('not written in this test')),
}));

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: () => Promise.resolve(openNodeDatabase()),
}));

vi.mock('../journal', () => ({
  appendJournalEntry: journal.append,
  startDeviceJournal: (database: unknown) => {
    journal.started.push(database);
    return {
      nudge: () => {
        journal.nudges += 1;
      },
      stop: () => {
        journal.stops += 1;
      },
    };
  },
}));

afterEach(() => {
  cleanup();
  journal.started = [];
  journal.nudges = 0;
  journal.stops = 0;
});

/** What a screen sees as it renders: the database, and whether the journal is connected by then. */
function Probe() {
  const state = useDeviceDatabase();
  const seen =
    state.status !== 'ready'
      ? state.status
      : connectedJournal() === null
        ? 'ready without the journal'
        : 'ready with the journal';
  return <span data-testid="probe">{seen}</span>;
}

/** Renders the provider and waits until a screen sees its database. */
async function opened() {
  const view = render(
    <DeviceDatabaseProvider>
      <Probe />
    </DeviceDatabaseProvider>,
  );
  await waitFor(() => {
    expect(screen.getByTestId('probe').textContent).toMatch(/^ready/);
  });
  return view;
}

function link(): JournalLink {
  const connected = connectedJournal();
  if (connected === null) throw new Error('The journal is not connected.');
  return connected;
}

describe('the device database provider', () => {
  it('connects the journal to the saved Routes before any screen sees the database', async () => {
    await opened();

    expect(screen.getByTestId('probe').textContent).toBe('ready with the journal');
    expect(link().append).toBe(journal.append);
    expect(journal.started).toHaveLength(1);
  });

  it('sends what an earlier run left at once, and again after every entry written', async () => {
    await opened();
    expect(journal.nudges).toBe(1);

    link().written();
    link().written();

    expect(journal.nudges).toBe(3);
  });

  it('stops the sender and disconnects the journal when it is gone', async () => {
    const view = await opened();

    view.unmount();

    expect(journal.stops).toBe(1);
    expect(connectedJournal()).toBeNull();
  });
});
