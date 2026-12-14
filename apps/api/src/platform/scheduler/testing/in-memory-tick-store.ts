import type { TaskState, TickStore } from '../tick-store.ts';

/** The tick's hours and the states of its tasks in memory, keeping the promises of `SqlTickStore`. */
export class InMemoryTickStore implements TickStore {
  readonly hours = new Set<string>();
  readonly states = new Map<string, TaskState & { failure: string | null }>();

  claimHour(hour: Date): Promise<boolean> {
    const key = hour.toISOString();
    if (this.hours.has(key)) return Promise.resolve(false);
    this.hours.add(key);
    return Promise.resolve(true);
  }

  taskStates(): Promise<ReadonlyMap<string, TaskState>> {
    return Promise.resolve(new Map(this.states));
  }

  dispatched(taskId: string, _launchId: string | null, now: Date): Promise<void> {
    this.states.set(taskId, { lastDispatchedAt: now, failure: null });
    return Promise.resolve();
  }

  failed(taskId: string, failure: string): Promise<void> {
    const state = this.states.get(taskId);
    this.states.set(taskId, { lastDispatchedAt: state?.lastDispatchedAt ?? null, failure });
    return Promise.resolve();
  }
}
