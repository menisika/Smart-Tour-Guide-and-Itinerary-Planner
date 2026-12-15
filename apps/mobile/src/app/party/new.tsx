import { router } from 'expo-router';

import { PartyCreateScreen } from '../../party/PartyCreateScreen';
import { shellPageMetadata } from '../../web/page-metadata';

export const generateMetadata = shellPageMetadata('party.create.title');

/**
 * Creating an Outing with a Party (`PTY-2`), at `/party/new`: on a phone and
 * on the web alike. Once the Invitation is made and sent, its page is the
 * Party's from then on.
 */
export default function PartyCreateRoute() {
  return (
    <PartyCreateScreen
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/routes');
      }}
      onCreated={(token) => {
        router.replace(`/i/${token}`);
      }}
    />
  );
}
