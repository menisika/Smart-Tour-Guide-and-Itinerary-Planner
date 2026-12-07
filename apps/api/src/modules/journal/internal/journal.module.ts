import { Module } from '@nestjs/common';

import { IdentityModule } from '../../identity/index.ts';
import { JOURNAL_API } from '../journal.api.ts';
import { JournalController } from './journal.controller.ts';
import { JournalIntake } from './journal-intake.ts';
import { StreamMarks } from './stream-marks.ts';

/**
 * The journal module: `POST /api/journal` and the high-water marks in the
 * Postgres schema `journal`. It applies no entry itself: a module that owns a
 * type of entry imports this one and registers its handler through
 * `JOURNAL_API`. It makes the record of a person through the identity
 * module's interface, and writes through the unit of work the platform offers
 * to the whole application.
 */
@Module({
  imports: [IdentityModule],
  controllers: [JournalController],
  providers: [StreamMarks, JournalIntake, { provide: JOURNAL_API, useExisting: JournalIntake }],
  exports: [JOURNAL_API],
})
export class JournalModule {}
