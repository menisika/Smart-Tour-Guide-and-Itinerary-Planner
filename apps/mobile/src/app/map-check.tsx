import { TestAreaScreen } from '../map/TestAreaScreen';

/**
 * The page of the recorded check of the map (S1.1-09): the test area with a
 * Route on it, read from the address `EXPO_PUBLIC_MAP_TEST_ARCHIVE` names. No
 * section leads here; it is opened by its address.
 */
export default function MapCheckRoute() {
  return <TestAreaScreen />;
}
