import { ProfileScreen } from '../../screens/ProfileScreen';
import { shellPageMetadata } from '../../web/page-metadata';
import { PageTitle } from '../../web/PageTitle';

export const generateMetadata = shellPageMetadata('profile.title');

/** The Profile and the two languages: the third destination, on a phone and on the web. */
export default function ProfileRoute() {
  return (
    <>
      <PageTitle titleKey="profile.title" />
      <ProfileScreen />
    </>
  );
}
