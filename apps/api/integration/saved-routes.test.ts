import { describeSavedRoutesThroughTheApi } from '../src/modules/planning/internal/testing/saved-routes.suite.ts';
import { emulatorDevice, emulatorHost, PROJECT_ID } from './identity-emulator.ts';
import { createScratchDatabase } from './scratch-database.ts';

/**
 * Saved Routes and the journal through the whole API (S1.2-01): the suite
 * lives beside the planning module, whose lane keeps it.
 */
describeSavedRoutesThroughTheApi({
  createScratchDatabase,
  emulatorDevice,
  emulatorHost,
  projectId: PROJECT_ID,
});
