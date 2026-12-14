import type {
  AuditAction,
  AuditChanges,
  AuditEntityType,
  ChangeRecord,
} from '@promenade/contracts';

/**
 * The public interface of the console module (S1.3-05): the endpoints of the
 * internal console, served over the interfaces of the other modules. No
 * other module calls it; what it names here is what every console action
 * hands to the audit log.
 */

/** What a console action did, for its one entry of the audit log (`ACC-8`). */
export interface ActionDone<Result> {
  readonly action: AuditAction;
  readonly entity: { readonly type: AuditEntityType; readonly id: string };
  readonly changes: AuditChanges | null;
  readonly result: Result;
}

/** The before and after of what change records changed, by attribute, for the audit log. */
export function changesOfRecords(records: readonly ChangeRecord[]): AuditChanges {
  const changes: Record<string, { before: unknown; after: unknown }> = {};
  for (const record of records) {
    const subject = record.subject;
    if (subject.kind === 'attribute') {
      changes[subject.attribute] = { before: subject.from, after: subject.to };
    } else if (subject.kind === 'closed' || subject.kind === 'reopened') {
      changes['status'] = { before: subject.from, after: subject.to };
    } else if (subject.kind === 'merged') {
      changes['mergedInto'] = { before: null, after: subject.into };
    } else if (subject.kind === 'split') {
      changes['splitOff'] = { before: null, after: subject.off };
    }
  }
  return changes as AuditChanges;
}
