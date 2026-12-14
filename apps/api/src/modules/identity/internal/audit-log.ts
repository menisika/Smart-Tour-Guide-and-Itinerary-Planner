import { Inject, Injectable } from '@nestjs/common';
import {
  auditActionSchema,
  type AuditChanges,
  auditChangesSchema,
  type AuditEntityType,
  auditEntityTypeSchema,
} from '@promenade/contracts';

import { Database, sql, type Transaction } from '../../../platform/database/index.ts';
import type { AuditActor, AuditEntry, AuditLog, WrittenAuditEntry } from '../identity.api.ts';

/**
 * A value of a change larger than this, as JSON, is described by its size
 * instead of copied: the log keeps "the before and after of changed fields
 * where small" (ADR-0019, point 7), and a boundary can be hundreds of points.
 */
export const LARGEST_KEPT_VALUE_BYTES = 1024;

/** A value as the log keeps it: itself, or what it was when it is too large. */
function kept(value: unknown): unknown {
  const written = JSON.stringify(value ?? null);
  const bytes = Buffer.byteLength(written, 'utf8');
  return bytes > LARGEST_KEPT_VALUE_BYTES ? { omitted: true, bytes } : (value ?? null);
}

/** The changes as the log keeps them. */
export function keptChanges(changes: AuditChanges): AuditChanges {
  return Object.fromEntries(
    Object.entries(changes).map(([field, change]) => [
      field,
      { before: kept(change.before), after: kept(change.after) },
    ]),
  ) as AuditChanges;
}

interface EntryRow {
  audit_id: string;
  at: Date;
  actor_kind: 'person' | 'job';
  actor_person_id: string | null;
  actor_job: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  changes: unknown;
}

function entryOf(row: EntryRow): WrittenAuditEntry {
  const actor: AuditActor =
    row.actor_kind === 'person'
      ? { kind: 'person', personId: row.actor_person_id ?? '' }
      : { kind: 'job', job: row.actor_job ?? '' };
  return {
    auditId: row.audit_id,
    at: row.at.toISOString(),
    actor,
    action: auditActionSchema.parse(row.action),
    entity: {
      type: auditEntityTypeSchema.parse(row.entity_type),
      id: row.entity_id,
    },
    changes: row.changes === null ? null : auditChangesSchema.parse(row.changes),
  };
}

/**
 * The audit log in `identity.audit_entry` (`ACC-8`). An entry is inserted in
 * the caller's transaction and never changed: the table refuses an update, a
 * delete and a truncate from any role (the migration that creates it).
 */
@Injectable()
export class SqlAuditLog implements AuditLog {
  constructor(@Inject(Database) private readonly database: Database) {}

  async write(tx: Transaction, entry: AuditEntry): Promise<WrittenAuditEntry> {
    // A code the log does not know is a mistake of the caller, said before anything is sent.
    auditActionSchema.parse(entry.action);
    auditEntityTypeSchema.parse(entry.entity.type);
    const changes =
      entry.changes === undefined || entry.changes === null
        ? null
        : keptChanges(auditChangesSchema.parse(entry.changes));
    const written = await tx.query<EntryRow>(sql`
      insert into identity.audit_entry
        (actor_kind, actor_person_id, actor_job, action, entity_type, entity_id, changes)
      values (
        ${entry.actor.kind},
        ${entry.actor.kind === 'person' ? entry.actor.personId : null},
        ${entry.actor.kind === 'job' ? entry.actor.job : null},
        ${entry.action},
        ${entry.entity.type},
        ${entry.entity.id},
        ${changes === null ? null : JSON.stringify(changes)}::jsonb
      )
      returning audit_id::text as audit_id, at, actor_kind, actor_person_id, actor_job, action,
                entity_type, entity_id, changes
    `);
    const [row] = written.rows;
    if (row === undefined) throw new Error('The audit entry was not written.');
    return entryOf(row);
  }

  async entriesAbout(type: AuditEntityType, id: string): Promise<readonly WrittenAuditEntry[]> {
    const found = await this.database.query<EntryRow>(sql`
      select entry.audit_id::text as audit_id, entry.at, entry.actor_kind, entry.actor_person_id,
             entry.actor_job, entry.action, entry.entity_type, entry.entity_id, entry.changes
        from identity.audit_entry entry
       where entry.entity_type = ${type} and entry.entity_id = ${id}
       order by entry.audit_id
    `);
    return found.rows.map(entryOf);
  }

  async entriesBy(actor: AuditActor): Promise<readonly WrittenAuditEntry[]> {
    const found = await this.database.query<EntryRow>(sql`
      select entry.audit_id::text as audit_id, entry.at, entry.actor_kind, entry.actor_person_id,
             entry.actor_job, entry.action, entry.entity_type, entry.entity_id, entry.changes
        from identity.audit_entry entry
       where entry.actor_kind = ${actor.kind}
         and (${actor.kind === 'person' ? actor.personId : null}::text is null
              or entry.actor_person_id = ${actor.kind === 'person' ? actor.personId : null})
         and (${actor.kind === 'job' ? actor.job : null}::text is null
              or entry.actor_job = ${actor.kind === 'job' ? actor.job : null})
       order by entry.audit_id
    `);
    return found.rows.map(entryOf);
  }
}
