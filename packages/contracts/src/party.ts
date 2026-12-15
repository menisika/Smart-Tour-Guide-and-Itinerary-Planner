/**
 * The Party and its Outing (`PTY-1…12`, specification §3.5 and §4.8;
 * S1.11-01, the parts of S1.10-01 and S1.10-04 a person sees).
 *
 * An Organizer creates an Outing — a planned event with a date and time, a
 * duration, a city and a meeting point, a mode and a Travel Mode — that
 * belongs to a Party, and gets an Invitation: a link with an unguessable
 * token. Whoever opens it answers at most five questions in a browser, with
 * no account and no installation (`PTY-3`, `PTY-4`), and is a Participant
 * from then on, known by a member token of their own that their browser
 * keeps. The Organizer has the Party's Route options planned for every
 * member (`PTY-7`), offers them, the members vote for and against
 * (`PTY-10`), and the Organizer's choice becomes the Route of the Outing:
 * a version saved in the Organizer's collection, like any other.
 *
 * A Party's state follows §3.5 up to Agreed: Gathering while answers come
 * in, Deciding once options are offered, Agreed once the Organizer chose.
 * The live phases — Meeting, the Outing itself, Chat — are stage S2.
 */
import { z } from 'zod';

import { localeCodeSchema } from './locale.ts';
import { geoPointSchema } from './places.ts';
import { MAX_PARTY_MEMBERS } from './planning-rules.ts';
import {
  MAX_OUTING_SECONDS,
  offeredTravelModes,
  paces,
  routeRequestSchema,
  routeResponseSchema,
} from './planning-wire.ts';
import { dealbreakerSchema, travelModeSchema } from './planning.ts';
import { routeIdSchema, routeVersionIdSchema } from './saved-routes.ts';

const identifierSchema = z.string().min(1).max(128);

/** An instant: whole seconds since the Unix epoch. */
const instantSchema = z.int().min(0);

// ── Tokens ──────────────────────────────────────────────────────────────────

/**
 * A token the server draws at random: 32 bytes in base64url, 43 characters.
 * Nobody finds an Invitation or speaks for a member without it.
 */
export const partyTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** The token of an Invitation: the last part of its link (`PTY-2`). */
export const invitationTokenSchema = partyTokenSchema;

/**
 * The token of one member of a Party: given once, when they first answer —
 * to the Organizer when the Outing is created — and kept by their browser or
 * device. The server keeps its hash only.
 */
export const memberTokenSchema = partyTokenSchema;

/** The path of the Invitation page on the public web. */
export function invitationPath(invitationToken: string): string {
  return `/i/${invitationToken}`;
}

/** The path of the link preview's image of an Invitation: a PNG. */
export function invitationPreviewPath(invitationToken: string): string {
  return `${invitationPath(invitationToken)}/preview.png`;
}

// ── The answer ──────────────────────────────────────────────────────────────

/** The longest name a member gives. */
export const MAX_MEMBER_NAME = 40;
/** The longest Wish a member writes (`PTY-4`). */
export const MAX_WISH_LENGTH = 300;

/**
 * What a member answers: the five questions of `PTY-4` — a name, the
 * Dealbreakers, the liked themes, the pace, an optional Wish — and the
 * language everything is shown to them in (`I18N-4`). A theme is an open
 * identifier, as everywhere (`PRF-2`).
 *
 * The Wish is kept with the answer as written: it is read into constraints
 * where a Wish is understood (`RTE-2`), never shown to the others.
 */
export const partyAnswerSchema = z.strictObject({
  name: z.string().trim().min(1).max(MAX_MEMBER_NAME),
  language: localeCodeSchema,
  likedThemes: z
    .array(identifierSchema)
    .max(32)
    .refine((items) => new Set(items).size === items.length, 'A theme is liked once.'),
  dealbreakers: z
    .array(dealbreakerSchema)
    .refine((items) => new Set(items).size === items.length, 'A Dealbreaker is listed once.'),
  pace: z.enum(paces),
  wish: z.string().trim().max(MAX_WISH_LENGTH).nullable(),
});
export type PartyAnswer = z.infer<typeof partyAnswerSchema>;

// ── The Outing ──────────────────────────────────────────────────────────────

/** How the Outing accompanies the Party: with the guide's Stories, or without (`OUT-3`). */
export const outingModes = ['guided', 'quiet'] as const;
export const outingModeSchema = z.enum(outingModes);
export type OutingMode = z.infer<typeof outingModeSchema>;

/** The shortest Outing an Organizer plans: a quarter of an hour, the step of the form. */
export const MIN_PARTY_OUTING_SECONDS = 15 * 60;

/** What an Organizer plans (`PTY-2`): when, for how long, where the Party meets, how. */
export const plannedOutingSchema = z.strictObject({
  cityId: identifierSchema,
  /** When the Party meets and leaves: the opening hours of Places depend on it (§4.8, rules). */
  startAt: instantSchema,
  durationSeconds: z.int().min(MIN_PARTY_OUTING_SECONDS).max(MAX_OUTING_SECONDS),
  /** Where the Party meets: a point picked on the map, which is Route data. The Route returns there. */
  meetingPoint: geoPointSchema,
  /** The name of the Place the point was picked at, in the Organizer's language; `null` for a bare point. */
  meetingPointName: z.string().trim().min(1).max(200).nullable(),
  mode: outingModeSchema,
  travelMode: travelModeSchema.refine((mode) => offeredTravelModes.includes(mode), {
    error: 'This Travel Mode is not offered yet.',
  }),
});
export type PlannedOuting = z.infer<typeof plannedOutingSchema>;

/** Creating an Outing with its Party: what is planned, and the Organizer's own answer. */
export const createOutingSchema = z.strictObject({
  outing: plannedOutingSchema,
  /** The Organizer's answer, taken from their Profile; they may change it like any member. */
  organizer: partyAnswerSchema,
});
export type CreateOuting = z.infer<typeof createOutingSchema>;

// ── The Party as its members see it ─────────────────────────────────────────

/** The states of a Party up to Agreed (§3.5). */
export const partyStates = ['gathering', 'deciding', 'agreed'] as const;
export const partyStateSchema = z.enum(partyStates);
export type PartyState = z.infer<typeof partyStateSchema>;

export const memberRoles = ['organizer', 'participant'] as const;
export const memberRoleSchema = z.enum(memberRoles);
export type MemberRole = z.infer<typeof memberRoleSchema>;

/** A member as every member sees them: no answer of theirs but whether they gave one. */
export const partyMemberViewSchema = z.strictObject({
  memberId: z.uuid(),
  name: z.string().min(1).max(MAX_MEMBER_NAME),
  role: memberRoleSchema,
  language: localeCodeSchema,
  answered: z.boolean(),
});
export type PartyMemberView = z.infer<typeof partyMemberViewSchema>;

export const voteSides = ['for', 'against'] as const;
export const voteSideSchema = z.enum(voteSides);
export type VoteSide = z.infer<typeof voteSideSchema>;

/** A liked theme of a member, and how many Places of an option are for it. */
const themeShareSchema = z.strictObject({ themeId: identifierSchema, stops: z.int().min(1) });

/**
 * What one option gives one member (`PTY-8`; `partyShares` of
 * `planning-party.ts`): the line and the tag of the option are told from it
 * on the client, by feature and language, never written by a model.
 */
export const memberShareSchema = z.strictObject({
  memberId: z.uuid(),
  satisfaction: z.int(),
  themes: z.array(themeShareSchema),
  missing: z.array(identifierSchema),
  least: z.boolean(),
  /** The member's Dealbreakers the option keeps: every one of them, always (`PTY-7`). */
  dealbreakers: z.array(dealbreakerSchema),
});
export type MemberShareView = z.infer<typeof memberShareSchema>;

/** One option of the Party: what it gives each member, and the votes on it. */
export const partyOptionSchema = z.strictObject({
  optionNumber: z.int().min(0),
  /** In the order of the members of the request: the members who had answered when it was planned. */
  shares: z.array(memberShareSchema),
  votesFor: z.int().min(0),
  votesAgainst: z.int().min(0),
});
export type PartyOption = z.infer<typeof partyOptionSchema>;

/**
 * The Route options of the Party: the stored answer of the Route request
 * made for every member who had answered (`PTY-7`), with what each option
 * gives each member and the votes. Before they are offered, only the
 * Organizer sees them.
 */
export const partyOptionsSchema = z.strictObject({
  requestId: z.uuid(),
  /** When they were planned, in whole seconds since the Unix epoch. */
  plannedAt: instantSchema,
  /** True once the Organizer offered them to the Party: the members vote. */
  offered: z.boolean(),
  /**
   * True when a member answered, or changed their answer, after they were
   * planned: the Organizer is offered a recalculation, which discards the
   * votes (`PTY-11`; §4.8, rules).
   */
  late: z.boolean(),
  /** The answer of the planning module, as a Route request is answered. */
  response: routeResponseSchema,
  /**
   * The Route request the options were planned from, to the Organizer only:
   * a chosen option is saved from it as any offered option is. It holds the
   * members' answers by their identifiers, so nobody else is sent it.
   */
  request: routeRequestSchema.nullable(),
  /** Per option of `response`, when it offers Routes; empty when nothing fits. */
  options: z.array(partyOptionSchema),
});
export type PartyOptions = z.infer<typeof partyOptionsSchema>;

/** Who reads the Party: its Organizer, a member, or someone with the link who has not answered. */
export const partyViewers = ['organizer', 'member', 'visitor'] as const;
export const partyViewerSchema = z.enum(partyViewers);
export type PartyViewer = z.infer<typeof partyViewerSchema>;

/** The Route the Organizer chose: a version of their collection (`PTY-10`). */
export const partyChoiceSchema = z.strictObject({
  requestId: z.uuid(),
  optionNumber: z.int().min(0),
  routeId: routeIdSchema,
  versionId: routeVersionIdSchema,
  chosenAt: instantSchema,
});
export type PartyChoice = z.infer<typeof partyChoiceSchema>;

/** The Party as one of its members, its Organizer or a visitor with the link reads it. */
export const partyViewSchema = z.strictObject({
  outingId: z.uuid(),
  invitationToken: invitationTokenSchema,
  state: partyStateSchema,
  outing: plannedOutingSchema.extend({
    /** The time zone of the city, whose clock tells the Outing's times (ADR-0029, point 5). */
    timeZone: z.string().min(1).max(64),
  }),
  organizerName: z.string().min(1).max(MAX_MEMBER_NAME),
  /** In the order they joined; the Organizer first. */
  members: z.array(partyMemberViewSchema).min(1).max(MAX_PARTY_MEMBERS),
  viewer: partyViewerSchema,
  /** The reader's own membership: their answer and their votes; `null` for a visitor. */
  you: z
    .strictObject({
      memberId: z.uuid(),
      answer: partyAnswerSchema.nullable(),
      votes: z.array(z.strictObject({ optionNumber: z.int().min(0), side: voteSideSchema })),
    })
    .nullable(),
  /** `null` until the Organizer has them planned; to the others once offered. */
  options: partyOptionsSchema.nullable(),
  choice: partyChoiceSchema.nullable(),
});
export type PartyView = z.infer<typeof partyViewSchema>;

/** What creating an Outing answers: the Party, and the Organizer's member token. */
export const createdOutingSchema = z.strictObject({
  memberToken: memberTokenSchema,
  party: partyViewSchema,
});
export type CreatedOuting = z.infer<typeof createdOutingSchema>;

/** An answer to an Invitation: new, with no token; a change, with the member's token. */
export const answerInvitationSchema = z.strictObject({
  memberToken: memberTokenSchema.nullable(),
  answer: partyAnswerSchema,
});
export type AnswerInvitation = z.infer<typeof answerInvitationSchema>;

/** What answering gives back: the member's token — the same one for a change — and the Party. */
export const answeredInvitationSchema = createdOutingSchema;
export type AnsweredInvitation = z.infer<typeof answeredInvitationSchema>;

/**
 * A vote on one option of the options offered (`PTY-10`): for, against, or
 * `null` to take it back. It names the options it was cast on, so that a
 * vote on options a recalculation replaced is refused.
 */
export const castVoteSchema = z.strictObject({
  memberToken: memberTokenSchema.nullable(),
  requestId: z.uuid(),
  optionNumber: z.int().min(0),
  side: voteSideSchema.nullable(),
});
export type CastVote = z.infer<typeof castVoteSchema>;

/** Offering the options planned: the request they came from. */
export const offerOptionsSchema = z.strictObject({ requestId: z.uuid() });
export type OfferOptions = z.infer<typeof offerOptionsSchema>;

/**
 * The Organizer's choice (`PTY-10`): the option, and the Route and version
 * their collection keeps it as — saved there first, as any offered option is.
 */
export const chooseOptionSchema = z.strictObject({
  requestId: z.uuid(),
  optionNumber: z.int().min(0),
  routeId: routeIdSchema,
  versionId: routeVersionIdSchema,
});
export type ChooseOption = z.infer<typeof chooseOptionSchema>;

/** An Outing in the list of a person's Outings: those they organise. */
export const outingListingSchema = z.strictObject({
  outingId: z.uuid(),
  invitationToken: invitationTokenSchema,
  state: partyStateSchema,
  outing: plannedOutingSchema.extend({ timeZone: z.string().min(1).max(64) }),
  members: z.int().min(1).max(MAX_PARTY_MEMBERS),
  answered: z.int().min(0).max(MAX_PARTY_MEMBERS),
  choice: partyChoiceSchema.nullable(),
});
export type OutingListing = z.infer<typeof outingListingSchema>;

export const outingListSchema = z.strictObject({ outings: z.array(outingListingSchema) });
export type OutingList = z.infer<typeof outingListSchema>;

export const outingIdParamsSchema = z.strictObject({ outingId: z.uuid() });
export const invitationParamsSchema = z.strictObject({ invitationToken: invitationTokenSchema });

// ── Errors ──────────────────────────────────────────────────────────────────

/** The stable codes of the Party's endpoints (ADR-0025, point 5). */
export const partyErrorCodes = [
  /** No Invitation has this token: it never was, or its Outing was deleted. */
  'party.invitation-unknown',
  /** The Organizer replaced the link: this one no longer opens anything (`PTY-12`). */
  'party.invitation-replaced',
  /** No Outing of this person has this identifier. */
  'party.outing-unknown',
  /** Only the Organizer may do this. */
  'party.not-organizer',
  /** The Party has its ten members (`PTY-6`). */
  'party.full',
  /** The member token speaks for no member of this Party. */
  'party.member-unknown',
  /** The options named are no longer the Party's: they were planned again. */
  'party.options-changed',
  /** The options have no option of this number. */
  'party.option-unknown',
  /** Votes and a choice wait for the options to be offered. */
  'party.not-deciding',
  /** The Party has agreed on a Route: its options are not planned again. */
  'party.agreed',
] as const;
export const partyErrorCodeSchema = z.enum(partyErrorCodes);
export type PartyErrorCode = z.infer<typeof partyErrorCodeSchema>;

// ── The page of the public web ──────────────────────────────────────────────

/**
 * What the public web reads to render an Invitation page and its link
 * preview on the server, inside the API's process (ADR-0007, point 2), as a
 * Route Page is read: the Party as a visitor with the link sees it. Opening
 * the page creates nothing (S1.10-01).
 */
export type InvitationRead =
  | { readonly ok: true; readonly party: PartyView }
  | {
      readonly ok: false;
      readonly code: 'party.invitation-unknown' | 'party.invitation-replaced';
    };

export interface InvitationReader {
  read(invitationToken: string): Promise<InvitationRead>;
}

/** Where the API puts its reader of Invitations for the public web's server build. */
export const INVITATION_READER_KEY = '__promenadeInvitationReader';
