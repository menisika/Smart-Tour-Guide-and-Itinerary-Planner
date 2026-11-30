import { z } from 'zod';

import { clientVersionNumberSchema } from './client-version.ts';

/**
 * Answer of `GET /api/compatibility`: the oldest version of each client the
 * API still serves. A client asks once when it starts; one that is too old
 * gets `client.update-required` instead of this answer.
 */
export const compatibilityReportSchema = z.strictObject({
  minimumClientVersion: z.strictObject({
    mobile: clientVersionNumberSchema,
    web: clientVersionNumberSchema,
    console: clientVersionNumberSchema,
  }),
});

export type CompatibilityReport = z.infer<typeof compatibilityReportSchema>;
