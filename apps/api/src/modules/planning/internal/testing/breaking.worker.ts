/**
 * Test only: the thread of the planner pool as a deliberately broken planner.
 * The order of the two imports is the point — the hook hears every request
 * before the real thread does, and stands between the thread and the pool.
 */
import './breaking.hook.ts';
import '../../../../platform/planner-pool/planner.worker.ts';
