/**
 * Test only: the cells of the memory a test shares with the threads of a
 * staged pool (`stage.ts`). Each is a whole number, read and written
 * atomically from both sides.
 */

/** While 1, a thread that took a request keeps its processor busy before it plans. */
export const HOLD = 0;
/** How many requests the threads have taken so far. */
export const BEGUN = 1;
/** What the next request to leave the hold does to its thread: one of the values below. */
export const FAIL = 2;

export const CELLS = 3;

export const FAIL_NOT = 0;
/** The thread throws outside the planner, as a thread with a defect would. */
export const FAIL_BY_THROWING = 1;
/** The thread exits. */
export const FAIL_BY_EXITING = 2;
