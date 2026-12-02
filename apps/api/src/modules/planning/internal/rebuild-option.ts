import { plannerConfigById } from '@promenade/planner/config';

import type { PublishedCity } from '../../places/index.ts';
import type { StoredRouteRequest } from '../planning.api.ts';
import { loadCity } from './loaded-cities.ts';
import { type OptionOutcome, type Plan, planOption } from './offer-routes.ts';
import { prepareRequest } from './prepare-request.ts';

/**
 * Plans an option of a stored Route request again, from the record alone and
 * the files of the version of the city it names (`RTE-8`, `NFR-2`;
 * specification §3.4: a Route keeps its request parameters, so it can always
 * be explained and rebuilt).
 *
 * Nothing else is read: not the clock — "now" is the instant stored with the
 * request — not the database, not which version is published today, not the
 * settings of the module as they are now. The planner configuration and the
 * settings are the ones the record names, whatever the current ones are.
 *
 * It refuses files that are not of the version the record names, and a
 * planner configuration this build no longer holds.
 */
export function rebuildOption(input: {
  readonly stored: StoredRouteRequest;
  readonly optionNumber: number;
  /** The files of the version `stored.versions.cityVersion` names. */
  readonly version: PublishedCity;
  readonly plan: Plan;
}): Promise<OptionOutcome> {
  const { stored, optionNumber, version, plan } = input;
  const { cityVersion, plannerConfigId } = stored.versions;

  if (
    version.manifest.cityId !== cityVersion.cityId ||
    version.manifest.versionId !== cityVersion.versionId
  ) {
    throw new RangeError(
      `The request was planned on the version ${cityVersion.versionId} of the city ${cityVersion.cityId}, and the files are of ${version.manifest.versionId} of ${version.manifest.cityId}.`,
    );
  }
  const config = plannerConfigById(plannerConfigId);
  if (config === undefined) {
    throw new RangeError(`No planner configuration is called "${plannerConfigId}".`);
  }

  const prepared = prepareRequest({
    request: stored.request,
    startAt: stored.startAt,
    city: loadCity(version, stored.request.travelMode),
    settings: stored.settings,
    config,
  });
  return planOption(prepared, optionNumber, plan);
}
