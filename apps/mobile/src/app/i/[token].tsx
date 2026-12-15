import { router, useLocalSearchParams } from 'expo-router';

import { InvitationScreen } from '../../party/InvitationScreen';

/**
 * An Invitation opened in the application on a phone (`PTY-3`), at
 * `/i/<token>`: read from the API, since a phone renders no page on a
 * server. The web has its own file, which the server renders with the Party
 * and its link preview (`[token].web.tsx`).
 */
export default function InvitationRoute() {
  const { token } = useLocalSearchParams<{ token: string }>();
  return (
    <InvitationScreen
      invitationToken={token}
      initial={null}
      onOpenRoute={(routeId) => {
        router.push(`/route/${routeId}`);
      }}
      onStart={() => {
        router.replace('/');
      }}
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/routes');
      }}
      onReplaced={(next) => {
        router.replace(`/i/${next}`);
      }}
    />
  );
}
