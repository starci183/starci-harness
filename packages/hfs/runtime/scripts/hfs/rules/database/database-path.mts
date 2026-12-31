// The path verdict depends on a file name alone. Wording and migration analysis are separate consumers.
import { BOOTSTRAP_FILE, DB_DIR, isActiveMigration, isArchivedMigration } from './database-constants.mjs';
import { isGrantsFile } from '../../database/db-grants.mjs';
import { isSeedFile } from '../../stack/stack-seeds-config.mjs';

export type DbPathIssue = 'supabase' | 'outside' | 'unplaced';

/**
 * DB_MIGRATION_PATH: an app's schema lives only under db/: no supabase/ tree and no SQL file outside db/ but its seed data (the seed
 * levels of .starcistacks/, judged by `seeds-shape`), and every SQL file under db/ is a migration, the archive, the bootstrap, a grants file (slot
 * app.db.grants) or nothing.
 */
export function dbPathIssue(file: string): DbPathIssue | null {
  if (file === 'supabase' || file.startsWith('supabase/')) return 'supabase';
  if (!file.endsWith('.sql') || isSeedFile(file)) return null;
  if (!file.startsWith(`${DB_DIR}/`)) return 'outside';
  return isActiveMigration(file) || isArchivedMigration(file) || file === BOOTSTRAP_FILE || isGrantsFile(file) ? null : 'unplaced';
}
