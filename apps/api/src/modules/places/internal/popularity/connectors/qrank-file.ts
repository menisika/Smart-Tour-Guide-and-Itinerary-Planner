import { DuckDBInstance, listValue } from '@duckdb/node-api';

/**
 * Reads the views of some Wikidata items from the open file of QRank: a CSV
 * compressed with gzip, `Entity,QRank`, one row per item — 34 million rows
 * (ADR-0011, point 10). DuckDB reads the file where the cache of snapshots
 * keeps it and returns only the rows asked for, so the file is never held in
 * memory.
 */
export interface QRankReader {
  /** The views of each item the file has, by item; an item it lacks is left out. */
  viewsOf(path: string, items: readonly string[]): Promise<ReadonlyMap<string, number>>;
}

export const QRANK_READER = Symbol('QRankReader');

export class DuckDbQRankReader implements QRankReader {
  async viewsOf(path: string, items: readonly string[]): Promise<ReadonlyMap<string, number>> {
    const views = new Map<string, number>();
    if (items.length === 0) return views;

    const instance = await DuckDBInstance.create(':memory:');
    try {
      const connection = await instance.connect();
      try {
        const reader = await connection.runAndReadAll(
          `select Entity as item, QRank as views
             from read_csv($path, header = true, compression = 'gzip',
                           columns = {'Entity': 'VARCHAR', 'QRank': 'BIGINT'})
            where Entity in (select unnest($items::varchar[]))`,
          { path, items: listValue([...new Set(items)]) },
        );
        for (const row of reader.getRowObjectsJS()) {
          const item = row['item'];
          const count = row['views'];
          if (typeof item !== 'string') continue;
          if (typeof count === 'bigint' || typeof count === 'number')
            views.set(item, Number(count));
        }
      } finally {
        connection.closeSync();
      }
    } finally {
      instance.closeSync();
    }
    return views;
  }
}
