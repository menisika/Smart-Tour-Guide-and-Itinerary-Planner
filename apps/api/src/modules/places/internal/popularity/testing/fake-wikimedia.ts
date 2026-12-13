import {
  actionOf,
  FakeSources,
  type FakeAnswer,
  type FakeRequest,
  sourceClientOf,
  TEST_USER_AGENT,
} from '../../sources/testing/fake-sources.ts';
import { WikimediaClient } from '../connectors/wikimedia-client.ts';

export { actionOf, TEST_USER_AGENT, type FakeAnswer, type FakeRequest };

/** The interfaces of Wikimedia as a double of `fetch`: the double of every Source. */
export class FakeWikimedia extends FakeSources {}

/** A client of the fake that waits for nothing. */
export function clientOfFake(fake: FakeSources): WikimediaClient {
  return new WikimediaClient(sourceClientOf(fake));
}
