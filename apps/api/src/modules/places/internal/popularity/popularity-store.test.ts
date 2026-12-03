import { describe } from 'vitest';

import { InMemoryPopularityStore } from './testing/in-memory-popularity-store.ts';
import { describePopularityStore } from './testing/popularity-store.suite.ts';

/**
 * The double keeps the promises of the store; the tables keep them in
 * `apps/api/integration/popularity.test.ts`.
 */
describe('the store of popularity in memory', () => {
  describePopularityStore(() => ({
    fresh: () => Promise.resolve(new InMemoryPopularityStore()),
    cityId: 'a-city',
    placeIds: ['2', '9', '10', '11'],
    snapshotId: 'a-source/0000',
  }));
});
