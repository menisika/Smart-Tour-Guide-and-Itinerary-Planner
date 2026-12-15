import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

/** The hosts that are not a Place's own website, as `apps/api/data/website-hosts.json` lists them. */
export const websiteHostsSchema = z.strictObject({
  about: z.string(),
  notOwn: z.record(z.string().min(1), z.array(z.string().min(1).max(253))),
});
export type WebsiteHosts = z.infer<typeof websiteHostsSchema>;

/** The list of the image. */
export const WEBSITE_HOSTS_FILE = fileURLToPath(
  new URL('../../../../../data/website-hosts.json', import.meta.url),
);

/**
 * Reads the list of hosts that are not a Place's own website (ADR-0031,
 * point 17). Beside the readers of a seed and of a gathering file, a file of
 * the module that reads from the disk (`.dependency-cruiser.cjs`): only what
 * came with the image.
 */
export async function readWebsiteHosts(path: string = WEBSITE_HOSTS_FILE): Promise<WebsiteHosts> {
  return websiteHostsSchema.parse(JSON.parse(await readFile(path, 'utf8')) as unknown);
}
