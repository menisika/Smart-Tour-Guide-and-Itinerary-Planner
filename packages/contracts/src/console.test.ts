import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  attributeOfEdit,
  consoleEditsSchema,
  consolePlacesQuerySchema,
  curatorEditSchema,
} from './console.ts';
import { defineEndpoint, EndpointDeclarationError, endpoints } from './endpoints.ts';
import { errorCodes } from './errors.ts';
import { INTERNAL_ROLES_CLAIM, internalRoles, rolesOfClaims } from './internal-roles.ts';
import { isPlaceAttributeKey, keyPlaceValueSchema } from './place-changes.ts';

const nothing = z.strictObject({});

describe('an internal endpoint', () => {
  it('names the roles that may call it, and refuses to be declared without one', () => {
    expect(() =>
      defineEndpoint({
        operationId: 'noRole',
        method: 'GET',
        path: '/api/console/x',
        summary: '',
        response: nothing,
        access: 'internal',
      }),
    ).toThrow(EndpointDeclarationError);
  });

  it('is the only kind that names a role', () => {
    expect(() =>
      defineEndpoint({
        operationId: 'publicWithRole',
        method: 'GET',
        path: '/api/x',
        summary: '',
        response: nothing,
        roles: ['curator'],
      }),
    ).toThrow(/only an internal endpoint needs a role/);
  });

  it('every console endpoint is internal and names a role; no other endpoint names one', () => {
    for (const endpoint of endpoints) {
      const console = endpoint.path.startsWith('/api/console/');
      expect(endpoint.access === 'internal', endpoint.operationId).toBe(console);
      expect(endpoint.roles.length > 0, endpoint.operationId).toBe(console);
    }
  });

  it('every console endpoint answers with codes of the registry', () => {
    for (const endpoint of endpoints.filter((one) => one.access === 'internal')) {
      for (const code of endpoint.errors) expect(errorCodes).toContain(code);
    }
  });
});

describe('the roles a token claims', () => {
  it('are read in the order of the roles, and nothing else is', () => {
    expect(
      rolesOfClaims({ [INTERNAL_ROLES_CLAIM]: ['administrator', 'owner', 'curator'] }),
    ).toEqual(['curator', 'administrator']);
  });

  it('are none when the claim is missing or is not a list', () => {
    expect(rolesOfClaims({})).toEqual([]);
    expect(rolesOfClaims({ [INTERNAL_ROLES_CLAIM]: 'curator' })).toEqual([]);
  });

  it('are the three of the specification', () => {
    expect(internalRoles).toEqual(['curator', 'moderator', 'administrator']);
  });
});

describe("a Curator's edit", () => {
  it('names the attribute change records speak of', () => {
    const edits = [
      curatorEditSchema.parse({ attribute: 'name', locale: 'en', value: 'Old bridge' }),
      curatorEditSchema.parse({ attribute: 'parking', travelMode: 'car', value: null }),
      curatorEditSchema.parse({ attribute: 'keyPlace', value: true }),
      curatorEditSchema.parse({ attribute: 'manual', value: false }),
    ];
    expect(edits.map(attributeOfEdit)).toEqual(['name:en', 'parking:car', 'keyPlace', 'manual']);
    for (const edit of edits) expect(isPlaceAttributeKey(attributeOfEdit(edit))).toBe(true);
  });

  it('refuses a value that does not fit its attribute', () => {
    expect(curatorEditSchema.safeParse({ attribute: 'status', value: 'gone' }).success).toBe(false);
    expect(
      curatorEditSchema.safeParse({ attribute: 'triggerRadiusMeters', value: 0 }).success,
    ).toBe(false);
    expect(curatorEditSchema.safeParse({ attribute: 'colour', value: 'red' }).success).toBe(false);
  });

  it('edits an attribute once in a save', () => {
    const twice = {
      edits: [
        { attribute: 'name', locale: 'en', value: 'A' },
        { attribute: 'name', locale: 'en', value: 'B' },
      ],
    };
    expect(consoleEditsSchema.safeParse(twice).success).toBe(false);
    expect(
      consoleEditsSchema.safeParse({
        edits: [
          { attribute: 'name', locale: 'en', value: 'A' },
          { attribute: 'name', locale: 'ru', value: 'Б' },
        ],
      }).success,
    ).toBe(true);
  });
});

describe('the Key Place of a Place', () => {
  it('says how it got on the list, or is none', () => {
    expect(keyPlaceValueSchema.parse({ how: 'views' })).toEqual({ how: 'views' });
    expect(keyPlaceValueSchema.parse(null)).toBeNull();
    expect(keyPlaceValueSchema.safeParse({ how: 'luck' }).success).toBe(false);
    expect(isPlaceAttributeKey('keyPlace')).toBe(true);
  });
});

describe('a search of the list of Places', () => {
  it('reads its numbers from the text of a query', () => {
    expect(consolePlacesQuerySchema.parse({ limit: '50', offset: '100', within: '250' })).toEqual({
      limit: 50,
      offset: 100,
      within: 250,
    });
  });

  it('refuses a parameter it does not know, and an empty search', () => {
    expect(consolePlacesQuerySchema.safeParse({ colour: 'red' }).success).toBe(false);
    expect(consolePlacesQuerySchema.safeParse({ q: '   ' }).success).toBe(false);
  });
});
