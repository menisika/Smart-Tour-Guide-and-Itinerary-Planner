import { describe, expect, it } from 'vitest';

import { footAccess } from './walkability.ts';

/**
 * The walkability rules, case by case: which ways of the map a person can
 * walk, and which of them are stairs.
 */
describe('which ways are walked', () => {
  it.each([
    'footway',
    'path',
    'pedestrian',
    'corridor',
    'platform',
    'bridleway',
    'living_street',
    'residential',
    'service',
    'track',
    'unclassified',
    'road',
    'tertiary',
    'tertiary_link',
    'secondary',
    'secondary_link',
    'primary',
    'primary_link',
  ])('walks a way tagged highway=%s', (highway) => {
    expect(footAccess({ highway })).toEqual({ stairs: false });
  });

  it('walks steps and says that they are stairs', () => {
    expect(footAccess({ highway: 'steps' })).toEqual({ stairs: true });
  });

  it.each(['motorway', 'motorway_link', 'construction', 'proposed', 'raceway', 'bus_guideway'])(
    'never walks a way tagged highway=%s',
    (highway) => {
      expect(footAccess({ highway })).toBeNull();
      expect(footAccess({ highway, foot: 'yes' })).toBeNull();
    },
  );

  it('walks nothing that is no highway', () => {
    expect(footAccess({})).toBeNull();
    expect(footAccess({ waterway: 'river' })).toBeNull();
    expect(footAccess({ railway: 'platform' })).toBeNull();
  });

  it.each(['no', 'private', 'use_sidepath', 'discouraged'])(
    'leaves out a way tagged foot=%s',
    (foot) => {
      expect(footAccess({ highway: 'residential', foot })).toBeNull();
      expect(footAccess({ highway: 'footway', foot })).toBeNull();
    },
  );

  it.each(['no', 'private'])('leaves out a way tagged access=%s unless foot allows', (access) => {
    expect(footAccess({ highway: 'service', access })).toBeNull();
    expect(footAccess({ highway: 'service', access, foot: 'yes' })).toEqual({ stairs: false });
    expect(footAccess({ highway: 'service', access, foot: 'designated' })).toEqual({
      stairs: false,
    });
    expect(footAccess({ highway: 'service', access, foot: 'permissive' })).toEqual({
      stairs: false,
    });
  });

  it('keeps a way whose access is for customers or by permission', () => {
    expect(footAccess({ highway: 'service', access: 'customers' })).toEqual({ stairs: false });
    expect(footAccess({ highway: 'path', access: 'permissive' })).toEqual({ stairs: false });
  });

  it('leaves out a road for motor vehicles only', () => {
    expect(footAccess({ highway: 'primary', motorroad: 'yes' })).toBeNull();
    expect(footAccess({ highway: 'primary', motorroad: 'no' })).toEqual({ stairs: false });
  });

  it.each(['trunk', 'trunk_link'])('walks a %s road only when it says so', (highway) => {
    expect(footAccess({ highway })).toBeNull();
    expect(footAccess({ highway, sidewalk: 'no' })).toBeNull();
    expect(footAccess({ highway, sidewalk: 'separate' })).toBeNull();
    expect(footAccess({ highway, foot: 'permissive' })).toBeNull();
    expect(footAccess({ highway, foot: 'yes' })).toEqual({ stairs: false });
    expect(footAccess({ highway, foot: 'designated' })).toEqual({ stairs: false });
    for (const sidewalk of ['both', 'left', 'right', 'yes']) {
      expect(footAccess({ highway, sidewalk })).toEqual({ stairs: false });
    }
  });

  it('walks a cycleway only when it is shared with people on foot', () => {
    expect(footAccess({ highway: 'cycleway' })).toBeNull();
    expect(footAccess({ highway: 'cycleway', foot: 'yes' })).toEqual({ stairs: false });
    expect(footAccess({ highway: 'cycleway', foot: 'designated' })).toEqual({ stairs: false });
    expect(footAccess({ highway: 'cycleway', foot: 'permissive' })).toEqual({ stairs: false });
    // Whatever it says about the two halves, it says that there are two users.
    expect(footAccess({ highway: 'cycleway', segregated: 'yes' })).toEqual({ stairs: false });
    expect(footAccess({ highway: 'cycleway', segregated: 'no' })).toEqual({ stairs: false });
    expect(footAccess({ highway: 'cycleway', foot: 'no', segregated: 'yes' })).toBeNull();
  });

  it('is not moved by what a way says besides', () => {
    expect(
      footAccess({ highway: 'footway', footway: 'crossing', tunnel: 'yes', surface: 'gravel' }),
    ).toEqual({ stairs: false });
    expect(footAccess({ highway: 'steps', bridge: 'yes', step_count: '14' })).toEqual({
      stairs: true,
    });
  });
});
