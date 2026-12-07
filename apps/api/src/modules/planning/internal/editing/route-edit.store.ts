import { Injectable } from '@nestjs/common';
import type { PlannedRoute, RouteEdit, RouteEdited } from '@promenade/contracts';

import { type Queryable, sql, type Transaction } from '../../../../platform/database/index.ts';

/** An edit the server computed, kept for the entry that adopts it. */
export interface StoredRouteEdit {
  readonly editId: string;
  /** The version the edit was computed on, which the adopting entry names as its parent. */
  readonly baseVersionId: string;
  /** The Route of that version as the device sent it. */
  readonly baseRoute: PlannedRoute;
  readonly edit: RouteEdit;
  readonly edited: RouteEdited;
}

interface EditRow {
  edit_id: string;
  base_version_id: string;
  base_route: PlannedRoute;
  edit: RouteEdit;
  edited: RouteEdited;
}

/**
 * The edits the server computed (`planning.route_edit`): an edit that needs
 * the data of the city is computed by `POST /api/routes/edits` and becomes a
 * version only when an entry "Route version edited" adopts it by identifier,
 * so that no entry of the journal carries a coordinate (ADR-0009, point 5, as
 * amended). A kept edit names no person.
 */
@Injectable()
export class RouteEditStore {
  async insert(tx: Transaction, stored: StoredRouteEdit): Promise<void> {
    await tx.query(sql`
      insert into planning.route_edit (edit_id, base_version_id, base_route, edit, edited)
      values (${stored.editId}, ${stored.baseVersionId}, ${JSON.stringify(stored.baseRoute)}::jsonb,
              ${JSON.stringify(stored.edit)}::jsonb, ${JSON.stringify(stored.edited)}::jsonb)`);
  }

  /** The edit kept under `editId`, or `null` when there is none. */
  async read(on: Queryable, editId: string): Promise<StoredRouteEdit | null> {
    const found = await on.query<EditRow>(sql`
      select edit_id, base_version_id, base_route, edit, edited
        from planning.route_edit
       where edit_id = ${editId}`);
    const [row] = found.rows;
    if (row === undefined) return null;
    return {
      editId: row.edit_id,
      baseVersionId: row.base_version_id,
      baseRoute: row.base_route,
      edit: row.edit,
      edited: row.edited,
    };
  }
}
