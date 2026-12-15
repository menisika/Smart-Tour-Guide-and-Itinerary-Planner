import { Inject, Injectable, Module, type OnModuleInit, Optional } from '@nestjs/common';

import { Database } from '../../../platform/database/index.ts';
import { SchedulerRegistry } from '../../../platform/scheduler/index.ts';
import { NotifierModule } from '../../../ports/notifier/index.ts';
import { NOTIFICATIONS_API } from '../notifications.api.ts';
import { NOTIFICATIONS_CLOCK, systemNotificationsClock } from './notifications-clock.ts';
import { NotificationsService, OUTBOX_STORE } from './notifications.service.ts';
import { OutboxStore } from './outbox-store.ts';

/**
 * What the module dispatches at the hourly tick (ADR-0020, points 1 and 5;
 * ADR-0024, rule 3): the entries of the outbox that failed or were due later,
 * sent inside the tick's request. Registered in the API, which serves the
 * tick; in a job, which serves none, nothing is.
 */
@Injectable()
export class NotificationsScheduling implements OnModuleInit {
  constructor(
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Optional()
    @Inject(SchedulerRegistry)
    private readonly registry: SchedulerRegistry | null = null,
  ) {}

  onModuleInit(): void {
    this.registry?.registerTask({
      taskId: 'notifications.outbox',
      every: 'hourly',
      work: {
        kind: 'in-request',
        run: async (now) => {
          await this.notifications.deliverDue(now);
        },
      },
    });
  }
}

/**
 * The notifications module (ADR-0020): its outbox, in the schema
 * `notifications`, and the `Notifier` port it delivers through — the only
 * module that reaches the port. Others write an intent through
 * `NOTIFICATIONS_API` in the transaction of their change. Building it opens
 * no connection: the channel is reached at the first sending.
 */
@Module({
  imports: [NotifierModule],
  providers: [
    {
      provide: OUTBOX_STORE,
      inject: [Database],
      useFactory: (database: Database) => new OutboxStore(database),
    },
    { provide: NOTIFICATIONS_CLOCK, useValue: systemNotificationsClock },
    NotificationsService,
    { provide: NOTIFICATIONS_API, useExisting: NotificationsService },
    NotificationsScheduling,
  ],
  exports: [NOTIFICATIONS_API],
})
export class NotificationsModule {}
