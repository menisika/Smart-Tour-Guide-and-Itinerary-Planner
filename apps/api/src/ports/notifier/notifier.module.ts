import { Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../platform/config/app-config.ts';
import { NOTIFIER } from './notifier.port.ts';
import { SmtpNotifier } from './smtp-notifier.adapter.ts';

/**
 * Binds the `Notifier` port to its e-mail adapter, configured by `SMTP_URL`
 * and `NOTIFICATIONS_FROM`. Not global: the notifications module is the one
 * that imports it (ADR-0020, point 1).
 */
@Module({
  providers: [
    {
      provide: NOTIFIER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new SmtpNotifier({
          url: config.notifications.smtpUrl,
          from: config.notifications.from,
        }),
    },
  ],
  exports: [NOTIFIER],
})
export class NotifierModule {}
