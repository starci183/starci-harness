// Single source of database-rule finding codes and the owned db/ paths of an app (slot app.db).
export const DB_MIGRATION_SHAPE = 'DB_MIGRATION_SHAPE';
export const DB_RLS_REQUIRED = 'DB_RLS_REQUIRED';
export const DB_DYNAMIC_DDL = 'DB_DYNAMIC_DDL';
export const DB_POLICY_SHAPE = 'DB_POLICY_SHAPE';
export const DB_DEFINER_SAFE = 'DB_DEFINER_SAFE';
export const DB_STORAGE_POLICY = 'DB_STORAGE_POLICY';
export const DB_MIGRATION_PATH = 'DB_MIGRATION_PATH';
export const DB_BASELINE_SHAPE = 'DB_BASELINE_SHAPE';
export const DB_ARCHIVE_MUTATED = 'DB_ARCHIVE_MUTATED';
export const DB_PGMQ_DECLARED = 'DB_PGMQ_DECLARED';
export const DB_EXTENSION_ALLOWED = 'DB_EXTENSION_ALLOWED';
export const DB_MIGRATION_DESTRUCTIVE = 'DB_MIGRATION_DESTRUCTIVE';
/** An entry of hfs.json db.destructiveRulings whose destroyed object is still referenced, or that names an object or migration it cannot prove. */
export const DB_DESTRUCTIVE_RULING_UNPROVEN = 'DB_DESTRUCTIVE_RULING_UNPROVEN';
export const HFS_SEED_PII = 'HFS_SEED_PII';
export const DB_VAULT_WRITE = 'DB_VAULT_WRITE';
/** R431: an app table's primary key is `id uuid`. */
export const DB_PRIMARY_KEY_SHAPE = 'DB_PRIMARY_KEY_SHAPE';
/** R431: a one-column foreign key is named `[<role>_]<referenced table singular>_id`. */
export const DB_FOREIGN_KEY_NAME = 'DB_FOREIGN_KEY_NAME';
/** R431: every foreign key has an index leading with its columns. */
export const DB_FOREIGN_KEY_INDEX = 'DB_FOREIGN_KEY_INDEX';

export const DB_DIR = 'db';
export const MIGRATIONS_DIR = `${DB_DIR}/migrations`;
/**
 * The migrations of an app live in one folder per declared database (hfs.json `databases`, R454): `db/migrations/<name>/<ts14>_<kebab>.sql`. The
 * migrations a database retired at a baseline cutover are `db/migrations/<name>/archive/` (slot app.db.migrations.archive): never applied, never
 * judged by L02-L08.
 */
export const ARCHIVE_SEGMENT = 'archive';
/** True for a file of an archive folder: `db/migrations/<name>/archive/<file>` (or, for a tree that declares no database, `db/migrations/archive/<file>`). */
export const isArchivedMigration = (file: string) => /^db\/migrations\/(?:[^/]+\/)?archive\/[^/]+$/.test(file);
/** The database folder of a migration path (`db/migrations/<name>/...`), or null for a file directly in db/migrations/. */
export const migrationDatabase = (file: string): string | null => {
  const rest = file.startsWith(`${MIGRATIONS_DIR}/`) ? file.slice(MIGRATIONS_DIR.length + 1) : '';
  const head = rest.includes('/') ? rest.slice(0, rest.indexOf('/')) : null;
  return head === ARCHIVE_SEGMENT ? null : head;
};
/** The name of an active migration below db/migrations/: `<database>/<ts14>_<kebab>.sql` (the file itself for a flat path). */
export const migrationName = (file: string) => (file.startsWith(`${MIGRATIONS_DIR}/`) ? file.slice(MIGRATIONS_DIR.length + 1) : file);
/** The name an archived migration had while it was active: `db/migrations/<db>/archive/x.sql` -> `<db>/x.sql`. */
export const archivedName = (file: string) => migrationName(file).replace(/(^|\/)archive\//, '$1');
/** The `<ts14>_<kebab>.sql` file name of a migration name. */
export const migrationLeaf = (name: string) => name.slice(name.lastIndexOf('/') + 1);
/**
 * A destructive migration whose readers still exist, kept until it may enter the chain (slot app.db.pending): `db/pending/<database>/<kebab>.sql`, never applied
 * and never judged by the migration rules; it enters db/migrations/<database>/ as a `<ts14>_contract_<kebab>.sql` stamped after the newest migration.
 */
export const PENDING_DIR = `${DB_DIR}/pending`;
/** True for a pending contract file of slot app.db.pending. */
export const isPendingMigration = (file: string) => /^db\/pending\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*\.sql$/.test(file);
/** True for a migration `starci app db migrate` applies: a path under db/migrations/ outside an archive. */
export const isActiveMigration = (file: string) => file.startsWith(`${MIGRATIONS_DIR}/`) && !isArchivedMigration(file);
/** The shared SQL seed `db baseline --squash --seed-tables` writes the reference rows to, an entry of the shared seed level (R375). */
export const SEED_FILE = '.starcistacks/seeds/sql/reference.sql';
/** The managed pre-migration bootstrap (slot app.db.bootstrap): the managed templates render it, and `db baseline --squash` owns one marked section. */
export const BOOTSTRAP_FILE = `${DB_DIR}/bootstrap.sql`;
export const BOOTSTRAP_SQUASH_BEGIN = '-- >>> starci app db baseline --squash: roles, role settings and grants a per-database dump loses (regenerate with the verb; do not edit) >>>';
export const BOOTSTRAP_SQUASH_END = '-- <<< starci app db baseline --squash <<<';
/**
 * db/bootstrap.sql split into the part sync renders (`head`) and the squash section (`section`, from its begin line through its end line, or
 * null). A begin marker without its end marker is no section, so the whole text stays the rendered part and differs from the render.
 */
export function bootstrapSection(text: string) {
  const start = text.indexOf(BOOTSTRAP_SQUASH_BEGIN);
  const end = start < 0 ? -1 : text.indexOf(BOOTSTRAP_SQUASH_END, start);
  if (start < 0 || end < 0 || (start > 0 && text[start - 1] !== '\n')) return { head: text, section: null };
  const newline = text.indexOf('\n', end);
  const stop = newline < 0 ? text.length : newline + 1;
  return { head: text.slice(0, start) + text.slice(stop), section: text.slice(start, stop) };
}
