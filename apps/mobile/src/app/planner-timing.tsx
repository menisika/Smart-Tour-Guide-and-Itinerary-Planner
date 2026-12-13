import { PlannerTimingScreen } from '../outing/check/timing/PlannerTimingScreen';
import { shellPageMetadata } from '../web/page-metadata';

export const generateMetadata = shellPageMetadata('check.timing.title');

/** The timing of the planner on the phone (S1.3-10; `NFR-4`), opened from the page of the device check. */
export default function PlannerTimingRoute() {
  return <PlannerTimingScreen />;
}
