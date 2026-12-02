import { RoutesScreen } from '../../screens/RoutesScreen';
import { shellPageMetadata } from '../../web/page-metadata';

export const generateMetadata = shellPageMetadata();

/** The first section: the Route request and the Routes offered, with the planning API of this build. */
export default function RoutesRoute() {
  return <RoutesScreen />;
}
