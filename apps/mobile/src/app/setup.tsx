import { router, useLocalSearchParams } from 'expo-router';

import { SetUpScreen } from '../profile';
import { shellPageMetadata } from '../web/page-metadata';
import { PageTitle } from '../web/PageTitle';

export const generateMetadata = shellPageMetadata('setup.welcome.title');

/**
 * The set-up of the first launch (`PRF-1`), and — with `?edit=interests` or
 * `?edit=limits` — one of its pages opened from the Profile to change what
 * is set (`PRF-5`).
 */
export default function SetUpRoute() {
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const page = edit === 'interests' || edit === 'limits' ? edit : undefined;

  return (
    <>
      <PageTitle titleKey="setup.welcome.title" />
      <SetUpScreen
        {...(page === undefined ? {} : { edit: page })}
        onLeave={() => {
          if (page === undefined) {
            // The set-up is over: the person stands at the first destination,
            // with no way back into it.
            router.replace('/');
          } else if (router.canGoBack()) {
            router.back();
          } else {
            // The page was opened by its address: its way out is the Profile.
            router.replace('/profile');
          }
        }}
      />
    </>
  );
}
