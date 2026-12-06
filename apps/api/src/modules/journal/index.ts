/** The public interface of the journal module. Other code imports this file only. */
export { JournalModule } from './internal/journal.module.ts';
export {
  JOURNAL_API,
  type JournalApi,
  type JournalEntryContext,
  type JournalEntryHandler,
  type JournalEntryOf,
  type JournalEntryOutcome,
} from './journal.api.ts';
