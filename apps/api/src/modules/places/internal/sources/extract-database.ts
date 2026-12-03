import { type DuckDBConnection, DuckDBInstance, type Json } from '@duckdb/node-api';

/**
 * DuckDB with its spatial extension, which reads the extract of a country
 * straight from its `.osm.pbf` file (ADR-0031, point 16): the Places of a
 * city and its streets are queries over that file, and nothing is written but
 * the tables of an in-memory database that is gone when it is closed.
 *
 * The extension is looked for in the folder the configuration names. The
 * image brings it there; elsewhere DuckDB fetches it into that folder, from
 * its own site and signed, the first time it is used — the one request this
 * part makes besides the files the Sources name (`docs/development.md`).
 */
export interface ExtractDatabaseSettings {
  /** Where the spatial extension is, or is fetched to. */
  readonly extensionDir: string;
  /** Where DuckDB may spill what does not fit in memory; a folder of the cache. */
  readonly scratchDir: string;
  /** How many threads a query may take. */
  readonly threads?: number;
  /** How much memory DuckDB may hold before it spills, as DuckDB writes it: `4GB`. */
  readonly memoryLimit?: string;
}

/** A row as DuckDB gives it in JSON: a big integer is a string, a map a list of pairs. */
export type ExtractRow = Readonly<Record<string, Json>>;

/** An open database over which an extract is read; closed with {@link ExtractDatabase.close}. */
export class ExtractDatabase {
  private constructor(
    private readonly instance: DuckDBInstance,
    private readonly connection: DuckDBConnection,
  ) {}

  static async open(settings: ExtractDatabaseSettings): Promise<ExtractDatabase> {
    const instance = await DuckDBInstance.create(':memory:', {
      extension_directory: settings.extensionDir,
      temp_directory: settings.scratchDir,
      threads: String(settings.threads ?? 4),
      memory_limit: settings.memoryLimit ?? '4GB',
      // The order of rows must not depend on the threads that read them.
      preserve_insertion_order: 'true',
    });
    const connection = await instance.connect();
    try {
      await connection.run('INSTALL spatial');
      await connection.run('LOAD spatial');
      // Longitude first, latitude second, everywhere: DuckDB asks for the choice to be stated.
      await connection.run('SET geometry_always_xy = true');
    } catch (error) {
      connection.closeSync();
      instance.closeSync();
      throw error;
    }
    return new ExtractDatabase(instance, connection);
  }

  /** Runs a statement that answers nothing. */
  async run(statement: string, values: readonly string[] = []): Promise<void> {
    await this.connection.run(statement, [...values]);
  }

  /** The rows of a query, in JSON form. */
  async rows(query: string, values: readonly string[] = []): Promise<readonly ExtractRow[]> {
    const reader = await this.connection.runAndReadAll(query, [...values]);
    return reader.getRowObjectsJson();
  }

  close(): void {
    this.connection.closeSync();
    this.instance.closeSync();
  }
}

/**
 * Opens a database, runs the work, and closes the database whatever the work
 * did.
 */
export async function withExtractDatabase<Result>(
  settings: ExtractDatabaseSettings,
  work: (database: ExtractDatabase) => Promise<Result>,
): Promise<Result> {
  const database = await ExtractDatabase.open(settings);
  try {
    return await work(database);
  } finally {
    database.close();
  }
}

/** A path as a literal of SQL, for a table function that takes no parameter. */
export function sqlText(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}
