// migrations-dir.mts - where a scaffold generator writes a new migration: the folder of the database the app declares (hfs.json `databases`, `db-databases-missing`).
import fs from 'node:fs';
import path from 'node:path';
import { chooseDatabase, databasesOf, type DatabaseScope } from '../runtime/scripts/hfs/databases.mjs';
import { ScaffoldError } from './service.mjs';

/**
 * The database a generator works on: the one hfs.json `databases` declares, or `requested`.
 * An app that declares no database, or several with none named, is refused with the code and the fix (there is no default database).
 */
export function databaseOf(repoRoot: string, requested?: string): DatabaseScope {
  let declaration: unknown = null;
  try { declaration = JSON.parse(fs.readFileSync(path.join(repoRoot, 'hfs.json'), 'utf8')); } catch { declaration = null; }
  const choice = chooseDatabase(databasesOf(declaration), requested);
  if (choice.problem) throw new ScaffoldError(choice.problem.code, choice.problem.message);
  return choice.database;
}

/** The migrations folder (`db/migrations/<name>`, relative to the repo root) a generator writes into: the folder of `databaseOf`. */
export const migrationsDirOf = (repoRoot: string, requested?: string): string => databaseOf(repoRoot, requested).migrationsDir;

/** The entity list of that database in platform/database/entities.ts: `<NAME>_ENTITIES` (`core` gives `CORE_ENTITIES`). */
export const entitiesListOf = (database: Pick<DatabaseScope, 'prefix'>): string => `${database.prefix}_ENTITIES`;

/** The injection a service of that database takes: `InjectEntityManagerOf("core")`. */
export const entityManagerInjectionOf = (database: Pick<DatabaseScope, 'name'>): string => `InjectEntityManagerOf("${database.name}")`;
