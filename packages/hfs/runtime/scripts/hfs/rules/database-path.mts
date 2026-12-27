// The path verdict depends on a file name alone. Wording and migration analysis are separate consumers.
import { BOOTSTRAP_FILE, DB_DIR, isActiveMigration, isArchivedMigration, isPendingMigration } from './database-constants.mjs';
import { isGrantsFile } from '../db-grants.mjs';
import { isSeedFile } from '../stack-seeds-config.mjs';

export type DbPathIssue = 'supabase' | 'outside' | 'unplaced';

/**
 * DB_MIGRATION_PATH: an app's schema lives only under db/: no supabase/ tree and no SQL file outside db/ but its seed data (the seed
 * levels of .starcistacks/, judged by R375), and every SQL file under db/ is a migration, the archive, the bootstrap, a pending contract file
 * (`db/pending/<kebab>.sql`, slot app.db.pending: a drop whose readers still exist, never applied), a grants file (slot app.db.grants) or nothing.
 */
export function dbPathIssue(file: string): DbPathIssue | null {
  if (file === 'supabase' || file.startsWith('supabase/')) return 'supabase';
  if (!file.endsWith('.sql') || isSeedFile(file)) return null;
  if (!file.startsWith(`${DB_DIR}/`)) return 'outside';
  return isActiveMigration(file) || isArchivedMigration(file) || file === BOOTSTRAP_FILE || isPendingMigration(file) || isGrantsFile(file) ? null : 'unplaced';
}
