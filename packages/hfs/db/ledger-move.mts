// ledger-move.mts - the rows of the one ledger every database shared before an app named its databases (contexts/code/be/database/adopt.yaml, `db-databases-missing`), claimed per database.
// Before `db-databases-missing` `starci app db migrate` recorded every migration of an app in ONE table, supabase_migrations.schema_migrations (LEGACY_LEDGER), from the
// flat folder db/migrations/. `db-databases-missing` moved each migration into its database's folder (db/migrations/<name>/) and gives each database its own ledger
// (starci_migrations."<name>"), so a database migrated before the move holds its history in the legacy table and an empty ledger of its own: migrate
// refuses it (DB_MIGRATE_NOT_ADOPTED). `starci app db adopt --database <name>` moves that history: a legacy row belongs to database <name> when its
// version is the stamp of a file of that database (active, held back or archived), of the file that file was moved from (its pre-move path
// db/migrations/<file>, or the source git's rename detection pairs it with across the move, rules/database-landed.mts), or the old stamp of one of
// the database's restamp pairs. A row two databases claim is told apart by its recorded name; one still claimed twice refuses. Rows of no database
// stay where they are, as does the legacy table itself: it is no ledger of the runner any more.
import fs from 'node:fs';
import path from 'node:path';
import { byCodeUnit } from '../runtime/engine/by-code-unit.mjs';
import { MIGRATIONS_DIR } from '../runtime/scripts/hfs/rules/database-constants.mjs';
import { migrationRenames, preMovePath } from '../runtime/scripts/hfs/rules/database-landed.mjs';
import { tool } from '../stack/context.mjs';
import { literal, queryRows } from './postgres.mjs';
import type { DbTarget } from './postgres.mjs';
import type { MigrationModel } from './migrate.mjs';
import type { VerbContext } from '../release/index.mjs';

/** The single ledger of every database before `db-databases-missing` (Supabase's layout, so a history restored from a hosted Supabase carried over). */
export const LEGACY_LEDGER = 'supabase_migrations.schema_migrations';

/** One row of the legacy ledger: the version and the name it recorded (null when the row carries none). */
export interface LegacyRow { version: string; name: string | null }
/** What one legacy stamp stands for in a database: the version and name its row is recorded under in that database's ledger. */
export interface Claim { version: string; name: string | null }
/** The legacy stamps a database claims, each with the row it becomes. */
export type Claims = Map<string, Claim>;
/** The move of one database: the rows copied (legacy row and the row it becomes), and the legacy rows left to other databases or to none. */
export interface LedgerMove { moves: Array<{ from: LegacyRow; to: Claim }>; ambiguous: Array<{ row: LegacyRow; databases: string[] }>; foreign: number; unclaimed: number; total: number }

const MIGRATION = /^(\d{14})_(.+)\.sql$/u;
const stampOf = (file: string): string => file.slice(0, 14);
const nameOf = (file: string): string => (MIGRATION.exec(file)?.[2] ?? '');

/** The rows of the legacy ledger, or null when the table is absent (a database migrated only after `db-databases-missing`, or never). */
export function legacyRows(ctx: VerbContext, target: DbTarget): LegacyRow[] | null {
  const [presence] = queryRows(ctx, target, `select pg_catalog.to_regclass(${literal(LEGACY_LEDGER)}) is not null as present`, { withhold: true });
  if (presence?.present !== true) return null;
  return queryRows(ctx, target, `select version, name from ${LEGACY_LEDGER} order by version`, { withhold: true }).map((row) => ({ version: String(row.version), name: row.name === null || row.name === undefined ? null : String(row.name) }));
}

/** The .sql files of a folder of the app (none when it is absent). */
const sqlFiles = (root: string, dir: string): string[] => {
  const at = path.join(root, dir);
  return fs.existsSync(at) ? fs.readdirSync(at).filter((file) => MIGRATION.test(file)).sort(byCodeUnit) : [];
};

/**
 * The renames git detects from the tree before the move to the work tree, new path -> old path (app-root relative): the parent of the last commit that
 * changed a file of the flat folder db/migrations/*.sql (or its archive) is the tree before `db-databases-missing` moved them. Empty when the flat folder still holds
 * migrations (nothing moved), when git has no such commit (the app was born with named databases) or cannot be read.
 */
export function preMoveRenames(ctx: VerbContext, root: string): Map<string, string> {
  if (sqlFiles(root, MIGRATIONS_DIR).length > 0) return new Map();
  const git = (args: string[], { cwd }: { cwd: string }): { ok: boolean; stdout: string } => {
    const run = tool(ctx, 'git', args, { cwd });
    return { ok: !run.error && run.status === 0, stdout: String(run.stdout ?? '') };
  };
  const last = git(['rev-list', '-1', 'HEAD', '--', `:(glob)${MIGRATIONS_DIR}/*.sql`, `:(glob)${MIGRATIONS_DIR}/archive/*.sql`], { cwd: root });
  const sha = last.ok ? last.stdout.trim() : '';
  if (!/^[0-9a-f]{40,64}$/u.test(sha)) return new Map();
  return migrationRenames(root, `${sha}^`, git);
}

/**
 * The legacy stamps database `model` claims: each file of its folder and archive by its own stamp (its pre-move path db/migrations/<file> has the
 * same one), the stamp of the flat file git pairs it with across the move (`renames`, recorded under the file's own stamp and name), and the old stamp
 * of each restamp pair (kept as recorded: migrate repairs it).
 */
export function claimsOf(model: MigrationModel, renames: ReadonlyMap<string, string>): Claims {
  const { decl } = model;
  const claims: Claims = new Map();
  const files = [...model.files.map((file) => `${decl.migrationsDir}/${file}`), ...sqlFiles(model.root, decl.archiveDir).map((file) => `${decl.archiveDir}/${file}`)];
  for (const file of files) {
    const base = path.posix.basename(file);
    const claim = { version: stampOf(base), name: nameOf(base) };
    claims.set(claim.version, claim);
    for (const source of [renames.get(file), preMovePath(file)]) {
      if (source === undefined || source === null || ![MIGRATIONS_DIR, `${MIGRATIONS_DIR}/archive`].includes(path.posix.dirname(source))) continue;
      const old = path.posix.basename(source);
      if (MIGRATION.test(old) && !claims.has(stampOf(old))) claims.set(stampOf(old), claim);
    }
  }
  for (const pair of decl.restamp) if (!claims.has(pair.from)) claims.set(pair.from, { version: pair.from, name: null });
  return claims;
}

/**
 * Pure: which legacy rows move into the ledger of the database whose claims are `mine`, given the claims of every other declared database (`others`,
 * by name). A row one other database claims too moves only when its recorded name is this database's file name and not the other's; otherwise it
 * is ambiguous. Two rows that become one version (the moved file and its pre-rename stamp) move once.
 */
export function planLedgerMove(rows: readonly LegacyRow[], mine: Claims, others: ReadonlyMap<string, Claims>): LedgerMove {
  const move: LedgerMove = { moves: [], ambiguous: [], foreign: 0, unclaimed: 0, total: rows.length };
  const taken = new Set<string>();
  for (const row of rows) {
    const claim = mine.get(row.version);
    const rivals = [...others].filter(([, claims]) => claims.has(row.version));
    if (claim === undefined) { if (rivals.length > 0) move.foreign += 1; else move.unclaimed += 1; continue; }
    if (rivals.length > 0) {
      const ours = row.name !== null && row.name === claim.name;
      const theirs = rivals.filter(([, claims]) => row.name !== null && claims.get(row.version)?.name === row.name);
      if (!ours || theirs.length > 0) { move.ambiguous.push({ row, databases: rivals.map(([name]) => name) }); continue; }
    }
    const to = { version: claim.version, name: claim.name ?? row.name };
    if (taken.has(to.version)) continue;
    taken.add(to.version);
    move.moves.push({ from: row, to });
  }
  return move;
}
