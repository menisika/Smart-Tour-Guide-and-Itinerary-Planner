// Not the pool's thread, whatever its name says: it may not import the planner.
import { planner } from '../../../../../packages/planner/src/index.ts';

export const elsewhere = planner;
