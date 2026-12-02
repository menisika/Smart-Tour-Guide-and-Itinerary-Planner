// @vitest-environment jsdom
import {
  dealbreakers,
  requestMemberSchema,
  routeRequestSchema,
  themeIds,
} from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { memberOfProfile } from './member-of-profile';
import { neutralProfile, type Profile } from './profile.types';
import { everySetOfDealbreakers, generatedProfiles } from './testing/generated-profiles';

/** Twenty Profiles for each of the sixty-four sets of Dealbreakers. */
const profiles = generatedProfiles(20, 20261202);

describe('the Profile as a member of a Route request', () => {
  it('generates Profiles under every set of Dealbreakers', () => {
    expect(everySetOfDealbreakers()).toHaveLength(2 ** dealbreakers.length);
    expect(profiles).toHaveLength(20 * 2 ** dealbreakers.length);
    expect(profiles.some((profile) => profile.dealbreakers.length === dealbreakers.length)).toBe(
      true,
    );
  });

  it('is accepted by the schema of the request, for every generated Profile', () => {
    for (const profile of profiles) {
      const member = memberOfProfile(profile, 'member-1');
      expect(requestMemberSchema.safeParse(member).error, JSON.stringify(profile)).toBeUndefined();
    }
  });

  it('carries every Dealbreaker of the Profile and no other, for every generated Profile', () => {
    for (const profile of profiles) {
      const member = memberOfProfile(profile, 'member-1');
      const sent = new Set(member.dealbreakers);
      const set = new Set(profile.dealbreakers);

      expect(sent, JSON.stringify(profile)).toEqual(set);
      // Each once, in the order of the list of `contracts`.
      expect(member.dealbreakers).toHaveLength(set.size);
      expect(member.dealbreakers).toEqual(dealbreakers.filter((one) => set.has(one)));
    }
  });

  it('carries the themes that are not neutral, each once, and the pace', () => {
    for (const profile of profiles) {
      const member = memberOfProfile(profile, 'member-1');

      expect(
        Object.fromEntries(member.interests.map((one) => [one.themeId, one.attitude])),
      ).toEqual(profile.interests);
      expect(member.interests.map((one) => one.themeId)).toEqual(
        themeIds.filter((themeId) => profile.interests[themeId] !== undefined),
      );
      expect(member.pace).toBe(profile.pace);
      expect(member.memberId).toBe('member-1');
    }
  });

  it('sends nothing of the Profile but its Interests, Dealbreakers and pace', () => {
    const profile: Profile = { ...neutralProfile, storyLanguage: 'en' };
    expect(Object.keys(memberOfProfile(profile, 'member-1')).sort()).toEqual([
      'dealbreakers',
      'interests',
      'memberId',
      'pace',
    ]);
  });

  it('makes of the neutral Profile a member with no Interests, no Dealbreakers and the normal pace', () => {
    expect(memberOfProfile(neutralProfile, 'member-1')).toEqual({
      memberId: 'member-1',
      interests: [],
      dealbreakers: [],
      pace: 'normal',
    });
  });

  it('stands in a whole Route request the schema accepts', () => {
    const point = { kind: 'point', latitude: 10, longitude: 20 };
    for (const profile of profiles.slice(0, 64)) {
      const request = {
        cityId: 'city-1',
        travelMode: 'foot',
        members: [memberOfProfile(profile, 'member-1')],
        start: point,
        finish: point,
        when: { kind: 'now' },
        durationSeconds: 7200,
        goInside: true,
        unusualPercent: 50,
        excludeUnknownHours: false,
        pinnedPlaceIds: [],
        requestedKindIds: [],
        break: 'auto',
        optionNumber: 0,
      };
      const parsed = routeRequestSchema.safeParse(request);
      expect(parsed.error, JSON.stringify(parsed.error?.issues)).toBeUndefined();
    }
  });
});
