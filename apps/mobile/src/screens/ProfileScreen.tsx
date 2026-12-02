import { router } from 'expo-router';

import { ProfileView, type ProfileViewProps } from '../profile';

const openSetUp: ProfileViewProps['onEdit'] = (edit) => {
  router.push({ pathname: '/setup', params: { edit } });
};

/**
 * The third destination of the application: the Profile and the two
 * languages (`profile/ProfileView`), with the router behind its rows.
 */
export function ProfileScreen() {
  return <ProfileView onEdit={openSetUp} />;
}
