import type { NestExpressApplication } from '@nestjs/platform-express';

import type { AppConfig } from './platform/config/app-config.ts';
import { mountPublicWeb } from './platform/public-web/mount-public-web.ts';

/**
 * Everything that shapes the HTTP surface, in one place, so that tests start
 * the application exactly as the entry point does.
 */
export function configureApi(app: NestExpressApplication, config: AppConfig): void {
  // Close the database pool on SIGTERM, which is how the platform stops an instance.
  app.enableShutdownHooks();

  // Do not advertise the framework in every response.
  app.disable('x-powered-by');

  // Where the network address of a caller is read from: the connection, or
  // what the proxies in front of the API forward (ADR-0028, point 1).
  app.set('trust proxy', config.trustedProxyHops);

  // Every endpoint takes its full path from its definition in `contracts`:
  // under /api, except the health checks. Whatever is left belongs to the
  // public web.
  mountPublicWeb(app, config.publicWebDir);
}
