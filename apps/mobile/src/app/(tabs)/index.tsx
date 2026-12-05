import { memberOfProfile, useProfile } from '../../profile';
import { FirstLaunch } from '../../profile/FirstLaunch';
import { RoutesScreen } from '../../screens/RoutesScreen';
import { shellPageMetadata } from '../../web/page-metadata';
import { PageTitle } from '../../web/PageTitle';

export const generateMetadata = shellPageMetadata();

/** The one member of a Party of one: the person of this device. */
const MEMBER = 'me';

/**
 * The first section: the Route request and the Routes offered, with the
 * planning API of this build and the Profile of this device as the member of
 * the request. A person who has neither finished nor skipped the set-up of
 * the first launch is led to it from here, and from no other page.
 */
export default function RoutesRoute() {
  const { profile } = useProfile();
  return (
    <FirstLaunch>
      <PageTitle />
      <RoutesScreen member={memberOfProfile(profile, MEMBER)} />
    </FirstLaunch>
  );
}
