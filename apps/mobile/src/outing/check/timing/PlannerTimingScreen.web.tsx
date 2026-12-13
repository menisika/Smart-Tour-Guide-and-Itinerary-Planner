import { PhoneOnly } from '../PhoneOnly';

/** The planner is timed on the phone (`NFR-4`); a browser carries neither the fixed problem nor the page. */
export function PlannerTimingScreen() {
  return <PhoneOnly />;
}
