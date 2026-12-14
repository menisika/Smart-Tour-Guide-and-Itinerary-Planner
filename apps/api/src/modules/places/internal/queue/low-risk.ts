import { type ChangeSort, changeSortSchema } from '@promenade/contracts';
import { z } from 'zod';

/** The kinds of origin a low-risk sort may come from: a Source, a Freshness Check, a rule, Preparation. */
const originKindSchema = z.enum(['source', 'freshness-check', 'derived', 'preparation']);

/**
 * Which Proposed Changes a Curator may accept as a group at once (ADR-0031,
 * point 13): data, `apps/api/data/low-risk-changes.json`, read by
 * `gatheringFiles.readLowRiskChanges`. A file that lists a sort of `never`
 * as low risk is refused: a closure, a reopening, a change of kind or of
 * where a Place stands is never accepted unread.
 */
export const lowRiskChangesSchema = z
  .strictObject({
    about: z.string().optional(),
    lowRisk: z.array(
      z.strictObject({
        sort: changeSortSchema,
        origins: z.array(originKindSchema).min(1),
        /** For names: whether the local name may be of low risk. */
        localName: z.boolean().optional(),
      }),
    ),
    never: z.array(changeSortSchema),
    /** The keys of the tags that are contacts; one ending in `:` stands for every key it begins. */
    contactKeys: z.array(z.string().min(1).max(64)).min(1),
    /** Hours that say a Place is closed: a change of hours to one of them is never of low risk. */
    hoursSayingClosed: z.array(z.string().min(1).max(32)),
  })
  .refine(
    (file) => file.lowRisk.every((rule) => !file.never.includes(rule.sort)),
    'A sort that is never of low risk is listed as of low risk.',
  )
  .refine(
    (file) =>
      (['closure', 'reopening', 'kind', 'location'] as const).every((sort: ChangeSort) =>
        file.never.includes(sort),
      ),
    'A closure, a reopening, a change of kind and a move are never of low risk: list them under `never`.',
  );
export type LowRiskChanges = z.infer<typeof lowRiskChangesSchema>;
