import { router, useLocalSearchParams } from 'expo-router';
import type { GenerateMetadataFunction } from 'expo-router/server';
import { useState } from 'react';

import { SetUpScreen, setUpTitle, type SetUpStep } from '../profile';
import { shellPageMetadata } from '../web/page-metadata';
import { PageTitle } from '../web/PageTitle';

/** The page an address opens: one of the two opened from the Profile, or else the welcome. */
function editedPage(edit: string | null | undefined): Exclude<SetUpStep, 'welcome'> | undefined {
  return edit === 'interests' || edit === 'limits' ? edit : undefined;
}

/** The server names the page the address opens; the tab then follows the page in front. */
export const generateMetadata: GenerateMetadataFunction = (request, params) => {
  const page =
    request === undefined ? undefined : editedPage(new URL(request.url).searchParams.get('edit'));
  return shellPageMetadata(setUpTitle(page ?? 'welcome'))(request, params);
};

/**
 * The set-up of the first launch (`PRF-1`), and — with `?edit=interests` or
 * `?edit=limits` — one of its pages opened from the Profile to change what
 * is set (`PRF-5`).
 */
export default function SetUpRoute() {
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const page = editedPage(edit);
  const [step, setStep] = useState<SetUpStep>(page ?? 'welcome');

  return (
    <>
      <PageTitle titleKey={setUpTitle(step)} />
      <SetUpScreen
        {...(page === undefined ? {} : { edit: page })}
        onStep={setStep}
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
