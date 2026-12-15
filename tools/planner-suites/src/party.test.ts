import { type PlanningProblem } from '@promenade/contracts';
import { planRoute } from '@promenade/planner';
import { currentPlannerConfig } from '@promenade/planner/config';
import { describe, expect, it } from 'vitest';

import {
  checkParty,
  CONFLICT_MEMBER,
  PARTY_SEED,
  type PartyFinding,
  sampleConflicts,
  sampleParties,
} from './party.ts';

/** How many Parties and conflicts are drawn: the suite runs on every change (`NFR-38`). */
const PARTIES = 300;
const CONFLICTS = 120;

const describeFindings = (
  found: readonly { readonly finding: PartyFinding; readonly problem: PlanningProblem }[],
) =>
  found
    .slice(0, 3)
    .map(
      ({ finding, problem }) =>
        `${finding.kind} (option ${String(finding.optionNumber)}): ${finding.detail}\n${JSON.stringify(problem)}`,
    )
    .join('\n\n');

describe('the Party suite (PTY-7; ADR-0006, point 9)', () => {
  it('plans with the configuration that plans a Party', () => {
    expect(currentPlannerConfig.party).not.toBeNull();
  });

  it("offers no Route that breaks any member's Dealbreaker, over generated Parties", () => {
    const problems = sampleParties(PARTY_SEED, PARTIES);
    const found: { finding: PartyFinding; problem: PlanningProblem }[] = [];
    let routes = 0;
    let withDealbreakers = 0;
    for (const problem of problems) {
      if (problem.party.members.some((member) => member.dealbreakers.length > 0)) {
        withDealbreakers += 1;
      }
      const result = checkParty(planRoute, problem);
      routes += result.routes;
      for (const finding of result.findings) found.push({ finding, problem });
    }

    expect(found, describeFindings(found)).toEqual([]);
    // The suite cannot pass empty: most Parties get Routes, and most have Dealbreakers to keep.
    expect(routes).toBeGreaterThan(PARTIES);
    expect(withDealbreakers).toBeGreaterThan(PARTIES / 2);
  });

  it('names the member who likes only what another rules out as the one who gets least (§4.8, acceptance)', () => {
    const problems = sampleConflicts(PARTY_SEED + 1, CONFLICTS);
    const found: { finding: PartyFinding; problem: PlanningProblem }[] = [];
    let routes = 0;
    for (const problem of problems) {
      const result = checkParty(planRoute, problem, CONFLICT_MEMBER);
      routes += result.routes;
      for (const finding of result.findings) found.push({ finding, problem });
    }

    expect(found, describeFindings(found)).toEqual([]);
    expect(routes).toBeGreaterThan(CONFLICTS);
  });

  it('catches a planner that leaves the Dealbreakers of all but the first member out', () => {
    // A deliberately broken planner: it plans for the first member alone.
    const firstOnly = (problem: PlanningProblem) =>
      planRoute({
        ...problem,
        party: {
          members: problem.party.members.map((member, index) =>
            index === 0 ? member : { ...member, dealbreakers: [] },
          ),
        },
      });
    const problems = sampleConflicts(PARTY_SEED + 1, 40);
    const kinds = new Set(
      problems.flatMap((problem) =>
        checkParty(firstOnly, problem, CONFLICT_MEMBER).findings.map((finding) => finding.kind),
      ),
    );

    expect(kinds).toContain('dealbreaker-broken');
  });
});
