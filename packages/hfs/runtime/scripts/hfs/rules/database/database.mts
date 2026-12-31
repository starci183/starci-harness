// The public database check combines the independent path and SQL checks in their original order.
import { found } from '../read.mjs';
import { DB_DIR, DB_MIGRATION_PATH, MIGRATIONS_DIR } from './database-constants.mjs';
import { dbPathIssue, type DbPathIssue } from './database-path.mjs';
import { checkDatabaseContent } from './database-content.mjs';

export { migrationStamp } from './database-migrations.mjs';
export {
  DB_APP_ROLE, DB_FORCE_RLS_DEFAULT, DB_POLICY_TAUTOLOGY, DB_VIEW_UNSAFE, DB_STORAGE_PREFIX,
} from './database-access.mjs';
export const DB_DEFINER_REVOKE = 'DB_DEFINER_REVOKE';
export {
  DB_DEFINER_SAFE,
  DB_DYNAMIC_DDL,
  DB_FOREIGN_KEY_INDEX,
  DB_FOREIGN_KEY_NAME,
  DB_MIGRATION_SHAPE,
  DB_PRIMARY_KEY_SHAPE,
  DB_POLICY_SHAPE,
  DB_RLS_REQUIRED,
  DB_STORAGE_POLICY,
  DB_MIGRATION_PATH,
} from './database-constants.mjs';

/** The current wording of an issue, including when a previous run found it. */
export function dbPathFinding(file: string, issue: DbPathIssue) {
  if (issue === 'supabase') return found(DB_MIGRATION_PATH, file, `${file} is a Supabase project file; an app keeps its schema in ${MIGRATIONS_DIR}/<database>/<ts14>_<kebab>.sql (move the migrations, delete supabase/)`, {});
  if (issue === 'outside') return found(DB_MIGRATION_PATH, file, `${file} is SQL outside ${DB_DIR}/; a schema change is one ${MIGRATIONS_DIR}/<ts14>_<kebab>.sql`, {});
  return found(DB_MIGRATION_PATH, file, `${file} is SQL under ${DB_DIR}/ that is no migration, archive, bootstrap or grants file (db/grants/<kebab>.sql); a schema change is one ${MIGRATIONS_DIR}/<database>/<ts14>_<kebab>.sql, seed data is an entry of a seed level, .starcistacks/seeds/sql/ or .starcistacks/<env>/<stack>/seeds/sql/`, {});
}

export function dbPathFindings(files: string[]) {
  const findings = [];
  for (const file of files) {
    const issue = dbPathIssue(file);
    if (issue !== null) findings.push(dbPathFinding(file, issue));
  }
  return findings;
}

/** Run both stages without any cache. */
export async function checkDatabase(input: Parameters<typeof checkDatabaseContent>[0]) {
  return [...dbPathFindings(input.files), ...await checkDatabaseContent(input)];
}
