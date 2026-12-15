import { defaultLocale } from '@promenade/i18n';
import type { InvitationRead } from '@promenade/contracts';
import { router, useLoaderData, useLocalSearchParams } from 'expo-router';
import type { GenerateMetadataFunction, LoaderFunction } from 'expo-router/server';

import { languageOfRequest } from '../../i18n/request-language';
import { InvitationScreen } from '../../party/InvitationScreen';
import { invitationMetadata, readInvitationOnServer } from '../../party/invitation-metadata';

/** The Invitation's token from the parameters of its path. */
const tokenOf = (params: Record<string, string | string[]>): string => {
  const value = params.token;
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
};

/**
 * The Invitation the server renders the page with (ADR-0007, point 2), as a
 * visitor with the link sees it: read inside the API's process, so that the
 * HTML a browser or a messenger gets already says who invites and when.
 */
export const loader: LoaderFunction<InvitationRead | null> = (_request, params) =>
  readInvitationOnServer(tokenOf(params));

/** The title and the link-preview tags, in the language of the request (`preview-invitation`). */
export const generateMetadata: GenerateMetadataFunction = async (request, params) => {
  const token = tokenOf(params);
  const language = request === undefined ? defaultLocale : languageOfRequest(request.headers);
  const origin = request === undefined ? null : new URL(request.url).origin;
  return invitationMetadata(await readInvitationOnServer(token), token, language, origin);
};

/**
 * The Invitation of a Party on the public web (`PTY-3`), at `/i/<token>`:
 * answered in a browser with no installation and no account.
 */
export default function InvitationRoute() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const initial = useLoaderData<typeof loader>();
  return (
    <InvitationScreen
      invitationToken={token}
      initial={initial}
      onOpenRoute={(routeId) => {
        router.push(`/route/${routeId}`);
      }}
      onStart={() => {
        router.push('/');
      }}
      onBack={() => {
        router.push('/');
      }}
      onReplaced={(next) => {
        router.replace(`/i/${next}`);
      }}
    />
  );
}
