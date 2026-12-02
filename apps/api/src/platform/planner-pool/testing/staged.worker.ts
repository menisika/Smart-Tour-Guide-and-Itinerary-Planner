/**
 * Test only: the thread of the pool behind a stage. The order of the two
 * imports is the point — the stage hears every request before the real thread
 * does, and both listen from the same moment, so no request is lost.
 */
import './stage.hook.ts';
import '../planner.worker.ts';
