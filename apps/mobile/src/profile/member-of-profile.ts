import { dealbreakers, themeIds, type RequestMember } from '@promenade/contracts';

import type { Profile } from './profile.types';

/**
 * The Profile as a member of a Route request (`requestMemberSchema`): the
 * themes that are not neutral with how the person stands to each, every
 * Dealbreaker of the Profile and no other, and the pace. The server turns
 * them into the weights, the hard exclusions and the pace percentage of the
 * planning problem (ADR-0015, point 3); this is the only way a Profile
 * leaves the device.
 *
 * The lists stand in the order of `contracts`, each item once, so that the
 * same Profile always gives the same request.
 */
export function memberOfProfile(profile: Profile, memberId: string): RequestMember {
  const interests: RequestMember['interests'] = [];
  for (const themeId of themeIds) {
    const attitude = profile.interests[themeId];
    if (attitude === 'like' || attitude === 'dislike') interests.push({ themeId, attitude });
  }
  return {
    memberId,
    interests,
    dealbreakers: dealbreakers.filter((dealbreaker) => profile.dealbreakers.includes(dealbreaker)),
    pace: profile.pace,
  };
}
