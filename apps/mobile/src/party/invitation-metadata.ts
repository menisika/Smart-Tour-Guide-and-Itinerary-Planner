import {
  INVITATION_READER_KEY,
  type InvitationRead,
  type InvitationReader,
  invitationPath,
  invitationTokenSchema,
} from '@promenade/contracts';
import { createTranslator, interfaceCatalogue, type MessageKey } from '@promenade/i18n';
import type { Metadata } from 'expo-router/server';

import { durationText } from '../routes/request/say';
import { namedPageTitle } from '../web/page-metadata';
import { whenText } from './PartyHead';

/**
 * The Invitation the server renders the page with (ADR-0007, point 2): read
 * inside the API's process through the reader it puts on `globalThis`, as a
 * visitor with the link sees it. Opening the page makes nothing. `null` where
 * there is no reader — the export served by itself — and the browser reads.
 */
export async function readInvitationOnServer(
  invitationToken: string,
): Promise<InvitationRead | null> {
  if (!invitationTokenSchema.safeParse(invitationToken).success) {
    return { ok: false, code: 'party.invitation-unknown' };
  }
  const reader = (globalThis as { [INVITATION_READER_KEY]?: InvitationReader })[
    INVITATION_READER_KEY
  ];
  if (reader === undefined) return null;
  try {
    return await reader.read(invitationToken);
  } catch {
    return null;
  }
}

/**
 * The title and the link-preview tags of an Invitation (`preview-invitation`),
 * written on the server in the language of the request: who invites, when,
 * for how long, and that answering needs nothing installed. A messenger's
 * robot on another network reaches it only from the cloud (`S2.0-02`); the
 * tags are there for when it does. An Invitation that opens nothing says why.
 */
export function invitationMetadata(
  read: InvitationRead | null,
  invitationToken: string,
  language: string,
  /** The origin the page was asked for at; `null` where there was no request. */
  origin: string | null,
): Metadata {
  const translator = createTranslator(interfaceCatalogue, language);
  const say = translator.t;
  if (!read?.ok) {
    const [title, note]: readonly [MessageKey, MessageKey] =
      read === null
        ? ['party.loading', 'app.tagline']
        : read.code === 'party.invitation-replaced'
          ? ['party.error.replaced', 'party.error.replaced.note']
          : ['party.error.unknown', 'party.error.unknown.note'];
    const named = namedPageTitle(say, say(title));
    return {
      title: named,
      description: say(note),
      robots: 'noindex',
      openGraph: { title: named, description: say(note), locale: language },
    };
  }
  const party = read.party;
  const name = say('party.title', { name: party.organizerName });
  const description = say('party.preview.description', {
    when: whenText(translator, party, null),
    duration: durationText(say, party.outing.durationSeconds),
  });
  const url =
    origin === null
      ? invitationPath(invitationToken)
      : `${origin}${invitationPath(invitationToken)}`;
  return {
    title: namedPageTitle(say, name),
    description,
    // An Invitation is for the people its link was sent to, not for a search engine.
    robots: 'noindex',
    openGraph: {
      title: name,
      description,
      type: 'website',
      url,
      siteName: say('app.name'),
      locale: language,
    },
    twitter: { card: 'summary', title: name, description },
  };
}
