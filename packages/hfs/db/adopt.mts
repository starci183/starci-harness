// adopt.mts - `starci app db adopt --database <name>`: gives one declared database (hfs.json `databases`, R454) a history in its own ledger
// (starci_migrations."<name>") when it holds a schema and an empty ledger, without replaying anything on it. `db migrate` refuses such a database
// (DB_MIGRATE_NOT_ADOPTED): it would replay db/bootstrap.sql and the chain over tables that already exist. Adoption takes one of three roads:
//   ledger move  the database was migrated before R454 named the databases: its history sits in the one legacy ledger every database shared
//                (supabase_migrations.schema_migrations, ledger-move.mts). The rows of the files of this database (by stamp, pre-move path or git
//                rename across the move) are recorded in its own ledger, in ONE transaction; nothing runs and the legacy table is left as it is.
//   baseline     another tool built the schema (TypeORM's synchronize, a hosted dashboard), and the database declares its baseline:
//     1. dumps the live schema (pg_dump --schema-only --no-owner --no-acl, the platform schemas auth, storage, extensions and starci_migrations
//        left out) and the same dump of a scratch database that received db/bootstrap.sql and the baseline migration (a throwaway container of
//        the app's managed db image, or --image), and REFUSES with a summary of every difference, comparing the dumps as entries (type, schema,
//        name, body), never as text;
//     2. in ONE transaction runs db/bootstrap.sql (idempotent), creates the ledger (historyDdl), applies the privileges the baseline replay
//        holds (GRANT and REVOKE are idempotent) and records the baseline applied (markApplied). The baseline itself never runs.
//   declared history  the chain was applied by hand (psql) and never recorded: `database.databases.<name>.adopt.appliedThrough` names the last
//                applied migration; every active migration through it is recorded in ONE transaction, none runs, guarded by the tables the chain leaves
//                (adoptDeclaredHistory). It needs no scratch database, so it runs from a Kubernetes Job (a chart's pre-upgrade migration hook).
// `starci app db migrate --database <name>` then applies what is still pending. An app that declares several databases names one (DB_DATABASE_REQUIRED).
// The database is the one `--db-url-env` names (default `<N>_DB_URL`), or with `--env <dev env>` the database of that environment's local stack
// (local-target.mts). Dry run by default; --execute applies, armed with STARCI_DB_ARMED=1 unless the database is on the loopback. The psql and
// pg_dump it needs run from the host, else from the pinned postgres image, or inside the local stack's db container.
import fs from 'node:fs';
import path from 'node:path';
import { refusal, failure } from '../stack/errors.mjs';
import { runVerb } from '../release/index.mjs';
import type { FlagSpec, VerbContext, VerbIo, VerbResult } from '../release/index.mjs';
import { BOOTSTRAP_FILE, asOwner, buildModel, declaredScopes, isLoopback, loadDatabase, requireArmed, requireSharedObjects, resolveTarget } from './migrate.mjs';
import type { DatabaseDecl, MigrationModel } from './migrate.mjs';
import { LEGACY_LEDGER, claimsOf, legacyRows, planLedgerMove, preMoveRenames } from './ledger-move.mjs';
import type { Claims, LegacyRow } from './ledger-move.mjs';
import { localDatabaseTarget } from './local-target.mjs';
import { PLATFORM_SCHEMAS, historyDdl, schemaTableCount, historyVersions, markApplied, pgTool, psqlTransaction, queryRows } from './postgres.mjs';
import type { DbTarget } from './postgres.mjs';
import { buildImage, dumpEntries, entryKey, exec, firstDifference, psqlArgs, replay, scratchTarget, startScratch } from '../runtime/scripts/hfs/db-squash.mjs';
import type { DumpEntry } from '../runtime/scripts/hfs/db-squash.mjs';
import { DbVerbError } from '../runtime/scripts/hfs/db-errors.mjs';
import { DB_BASE_IMAGE, DB_BASE_MAJOR, DB_DOCKERFILE } from './image.mjs';
import { PREVIOUS_MAJOR_IMAGES } from '../stack/db-upgrade-core.mjs';
import { SEED_RECEIPTS } from '../stack/seeds.mjs';

const DUMP_FLAGS = ['--schema-only', '--no-owner', ...PLATFORM_SCHEMAS.flatMap((schema) => ['-N', schema])];
const DIFF_LIMIT = 40;

/**
 * The tables the harness owns in an app database, never part of the schema an adopted database is compared with: the seed receipts (stack/seeds.mts SEED_RECEIPTS, the one name) and the
 * migration history (the starci_migrations schema, a platform schema the compare leaves out already).
 */
const HARNESS_TABLES: readonly string[] = [SEED_RECEIPTS];

/** The entries of a dump that belong to the tables `tables` (`public.x` or `x`): the table, its constraints and defaults, its indexes, the sequences it owns and their ownership. */
export function belongingTo(entries: readonly DumpEntry[], tables: readonly string[]): Set<DumpEntry> {
  const wanted = tables.map((table) => (table.includes('.') ? table : `public.${table}`));
  const bare = new Set(wanted.map((table) => table.split('.')[1] as string));
  const inSchema = (entry: DumpEntry, name: string): boolean => wanted.includes(`${entry.schema}.${name}`);
  const owned = new Set<string>();
  for (const entry of entries) {
    const match = entry.type === 'SEQUENCE OWNED BY' ? /OWNED BY ([\w".]+)\.[\w"]+;?\s*$/u.exec(entry.body) : null;
    const table = match?.[1]?.replaceAll('"', '').split('.').at(-1);
    if (table !== undefined && bare.has(table) && wanted.some((name) => name.endsWith(`.${table}`))) owned.add(`${entry.schema}.${entry.name}`);
  }
  const mentions = (entry: DumpEntry): boolean => [...bare].some((table) => new RegExp(`(?:ON|ONLY|TABLE) (?:${entry.schema}\\.)?"?${table}"?(?:[\\s(;]|$)`, 'u').test(entry.body));
  const picked = new Set<DumpEntry>();
  for (const entry of entries) {
    const head = entry.name.split(' ')[0] as string;
    if ((entry.type === 'TABLE' && inSchema(entry, entry.name)) || (entry.name.includes(' ') && bare.has(head) && wanted.includes(`${entry.schema}.${head}`) && !/^(?:TABLE|SEQUENCE|VIEW) /u.test(entry.name))
      || (entry.type === 'INDEX' && mentions(entry)) || ((entry.type === 'SEQUENCE' || entry.type === 'SEQUENCE OWNED BY') && owned.has(`${entry.schema}.${entry.name}`))
      || (['ACL', 'COMMENT'].includes(entry.type) && /^TABLE /u.test(entry.name) && inSchema(entry, entry.name.slice(6)))) picked.add(entry);
  }
  return picked;
}

/** The refusals of the verb are DbVerbErrors from the shared squash helpers; they surface as the verb's own refusal code. */
const asRefusal = (error: unknown): never => { throw error instanceof DbVerbError ? refusal('DB_ADOPT_SCRATCH', error.message) : error; };

/** The differences between the live schema's entries and the replay's, as `-` (live only), `+` (baseline only) and `~` (changed) lines. */
export function schemaDiff(live: readonly DumpEntry[], baseline: readonly DumpEntry[]): string[] {
  const [have, want] = [new Map(live.map((entry): [string, string] => [entryKey(entry), entry.body])), new Map(baseline.map((entry): [string, string] => [entryKey(entry), entry.body]))];
  const lines: string[] = [];
  for (const [key, body] of want) {
    if (!have.has(key)) lines.push(`+ ${key.replaceAll('|', ' ')}: in the baseline, not in the database`);
    else if (have.get(key) !== body) lines.push(`~ ${key.replaceAll('|', ' ')}: ${firstDifference(have.get(key) as string, body).replace('source', 'database').replace('replay', 'baseline')}`);
  }
  for (const key of have.keys()) if (!want.has(key)) lines.push(`- ${key.replaceAll('|', ' ')}: in the database, not in the baseline`);
  return lines;
}

/** Entries of a dump that are privileges: what the baseline replay grants, applied to the live database at adoption. */
const privilegeSql = (entries: readonly DumpEntry[]): string[] => entries.filter((entry) => entry.type === 'ACL' || entry.type === 'DEFAULT ACL').map((entry) => entry.body.replace(/^--.*$/gmu, '').trim()).filter(Boolean);

/** The major version of the PostgreSQL server of a database (`server_version_num` 170011 is 17). */
const majorOf = (ctx: VerbContext, target: DbTarget): number => Math.floor(Number(queryRows(ctx, target, "select current_setting('server_version_num')::int as num", { withhold: true })[0]?.num ?? 0) / 10000);

/** The pinned postgres image of a major (contexts/stack/pins.yaml: the managed db image's base and the previous majors db-upgrade uses), or null when none is pinned. */
export function pinnedImageOf(major: number): string | null {
  if (DB_BASE_MAJOR === major) return DB_BASE_IMAGE;
  return PREVIOUS_MAJOR_IMAGES[String(major)]?.debian ?? null;
}

/**
 * A constraint or index definition with the spellings two server majors disagree on taken out: the casts of literals (`'a'::text`), an `= ANY (ARRAY[...])` list (written `IN (...)`), redundant
 * parentheses and layout. Only the fallback of the compare uses it (no image of the live major is pinned); the literals themselves stay, so a changed allowed value is still a difference.
 */
export function normaliseDefinition(text: string): string {
  return text
    .replaceAll(/::(?:character varying|text|bpchar|name|integer|bigint|smallint|numeric|boolean|uuid|timestamp(?: with(?:out)? time zone)?)(?:\[\])?/gu, '')
    .replaceAll(/[()]/gu, '')
    .replaceAll(/=\s*ANY\s+ARRAY\s*\[([^\]]*)\]/gu, 'IN $1')
    .replaceAll(/\s*,\s*/gu, ',')
    .replaceAll(/\s+/gu, ' ').trim();
}

interface Compared { live: DumpEntry[]; baseline: DumpEntry[]; privileges: string[]; how: string; left: string[]; notes: string[] }

/** The live schema and the replay of bootstrap + baseline, both as entries, the replay on a server of the live major (see the notes it returns). */
function compared(ctx: VerbContext, target: DbTarget, root: string, files: Array<[string, string]>, image: string | undefined, leftOut: ReadonlyArray<{ label: string; tables: readonly string[] }>): Compared {
  const liveAll = dumpEntries(pgTool(ctx, target, 'pg_dump', [...DUMP_FLAGS, '--dbname', target.url], { withhold: true }).stdout).entries;
  const left: string[] = [];
  const notes: string[] = [];
  const without = (entries: DumpEntry[], report: boolean): DumpEntry[] => {
    let kept = entries;
    for (const group of leftOut) {
      if (group.tables.length === 0) continue;
      const out = belongingTo(kept, group.tables);
      if (report && out.size > 0) left.push(`${group.label}: ${group.tables.join(', ')} (${out.size} object(s))`);
      kept = kept.filter((entry) => !out.has(entry));
    }
    return kept;
  };
  const live = without(liveAll, true);
  const liveMajor = majorOf(ctx, target);
  /** Replays on `ref` and reads both dumps; null when the server there is not the live major (`needMajor`) or the replay cannot run (`soft`). */
  const attempt = (ref: string, label: string, { needMajor, soft }: { needMajor: boolean; soft: boolean }): Compared | null => {
    let scratch: ReturnType<typeof startScratch>;
    try { scratch = startScratch(ref); } catch (error) { if (soft) return null; return asRefusal(error); }
    try {
      const admin = scratchTarget(scratch, 'postgres');
      const major = Math.floor(Number(exec(admin, 'psql', [...psqlArgs(admin), '-Atc', 'show server_version_num']).trim()) / 10000);
      if (needMajor && major !== liveMajor) return null;
      let database: ReturnType<typeof replay>;
      try { database = replay(scratch, files); } catch (error) { if (soft) return null; return asRefusal(error); }
      let baseline = without(dumpEntries(exec(database, 'pg_dump', [...DUMP_FLAGS, '-d', database.url])).entries, false);
      const withAcl = dumpEntries(exec(database, 'pg_dump', ['--schema-only', '--no-owner', ...PLATFORM_SCHEMAS.flatMap((schema) => ['-N', schema]), '-d', database.url])).entries;
      let liveSide = live;
      if (major !== liveMajor) {
        // No server of the live major to replay on: the definitions are rendered by two majors, so both sides are compared through the textual normalisation.
        notes.push(`compare        textual normalisation of constraint and index definitions: the replay ran on PostgreSQL ${major} and the database on ${liveMajor}, and no image of ${liveMajor} could replay bootstrap + baseline`);
        const flat = (entries: DumpEntry[]): DumpEntry[] => entries.map((entry) => ({ ...entry, body: normaliseDefinition(entry.body) }));
        baseline = flat(baseline);
        liveSide = flat(live);
      } else notes.push(`compare        definitions rendered by the same server major (PostgreSQL ${liveMajor}) on both sides`);
      return { live: liveSide, baseline, privileges: privilegeSql(withAcl), left, notes, how: `${label} (PostgreSQL ${major})` };
    } catch (error) { return asRefusal(error); } finally { scratch.stop(); }
  };
  let app: string;
  try { app = image ?? buildImage(root); } catch (error) { return asRefusal(error); }
  const appLabel = image === undefined ? `a scratch container of the image ${DB_DOCKERFILE} builds` : `a scratch container of ${image}`;
  const same = attempt(app, appLabel, { needMajor: true, soft: false });
  if (same !== null) return same;
  // The app's db image runs another major than the database (a restore from an older server): the definitions would be rendered twice, so replay on the pinned image of the live major.
  const pinned = pinnedImageOf(liveMajor);
  if (pinned !== null) {
    const there = attempt(pinned, `a scratch container of the pinned ${pinned.split('@')[0] as string}`, { needMajor: true, soft: true });
    if (there !== null) return there;
    notes.push(`compare        the pinned PostgreSQL ${liveMajor} image could not replay bootstrap + baseline (an extension only the app's db image holds?)`);
  } else notes.push(`compare        no image of PostgreSQL ${liveMajor} is pinned`);
  const fallback = attempt(app, appLabel, { needMajor: false, soft: false });
  return fallback as Compared;
}

/** A table a migration names: `[schema.]name`, unquoted and lower-cased, with the database's schema when it names none. */
const TABLE_NAME = String.raw`((?:"?[A-Za-z_][\w$]*"?\.)?"?[A-Za-z_][\w$]*"?)`;
const CREATE_TABLE = new RegExp(String.raw`\bcreate\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?${TABLE_NAME}`, 'giu');
const DROP_TABLE = new RegExp(String.raw`\bdrop\s+table\s+(?:if\s+exists\s+)?${TABLE_NAME}`, 'giu');
const RENAME_TABLE = new RegExp(String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${TABLE_NAME}\s+rename\s+to\s+"?([A-Za-z_][\w$]*)"?`, 'giu');
const qualified = (raw: string, schema: string): string => {
  const parts = raw.replaceAll('"', '').toLowerCase().split('.');
  return parts.length === 2 ? `${parts[0]}.${parts[1]}` : `${schema}.${parts[0]}`;
};
/** SQL without its comments, so a commented-out statement names no table. */
const withoutComments = (sql: string): string => sql.replaceAll(/\/\*[\s\S]*?\*\//gu, ' ').replaceAll(/--[^\n]*/gu, ' ');

/**
 * The tables the chain up to and including `files` leaves, in order: each `create table` adds one, each `drop table` and `alter table .. rename to`
 * takes it away (a rename adds the new name). A statement inside a DO block or a function body is read the same: the guard is textual, held by review.
 */
export function tablesAfter(files: ReadonlyArray<{ sql: string }>, schema: string): Set<string> {
  const tables = new Set<string>();
  for (const { sql } of files) {
    const text = withoutComments(sql);
    const events: Array<{ at: number; apply: () => void }> = [];
    for (const match of text.matchAll(CREATE_TABLE)) events.push({ at: match.index, apply: () => tables.add(qualified(match[1] as string, schema)) });
    for (const match of text.matchAll(DROP_TABLE)) events.push({ at: match.index, apply: () => tables.delete(qualified(match[1] as string, schema)) });
    for (const match of text.matchAll(RENAME_TABLE)) events.push({ at: match.index, apply: () => {
      const from = qualified(match[1] as string, schema);
      tables.delete(from);
      tables.add(`${from.split('.')[0] as string}.${(match[2] as string).toLowerCase()}`);
    } });
    for (const event of events.sort((a, b) => a.at - b.at)) event.apply();
  }
  return tables;
}

/**
 * What the declared history claims and what the database holds, as three lists: the tables the recorded files leave that the database lacks, the
 * tables only the files after the stamp create that the database already holds (a stamp declared too early), and the tables a recorded file created
 * and a recorded file dropped or renamed that the database still holds (a stamp declared too late). All empty: the claim holds.
 */
export function historyDifferences(recorded: ReadonlyArray<{ sql: string }>, later: ReadonlyArray<{ sql: string }>, live: ReadonlySet<string>, schema: string): { missing: string[]; early: string[]; lingering: string[] } {
  const expected = tablesAfter(recorded, schema);
  // Every table the recorded files had at some point: what each prefix of them leaves.
  const ever = new Set<string>();
  for (let end = 1; end <= recorded.length; end++) for (const table of tablesAfter(recorded.slice(0, end), schema)) ever.add(table);
  const afterAll = tablesAfter([...recorded, ...later], schema);
  const missing = [...expected].filter((table) => !live.has(table)).sort();
  const early = [...afterAll].filter((table) => !expected.has(table) && !ever.has(table) && live.has(table)).sort();
  const lingering = [...ever].filter((table) => !expected.has(table) && live.has(table)).sort();
  return { missing, early, lingering };
}

/**
 * The declared-history road (`database.databases.<name>.adopt.appliedThrough`): a chain applied by hand (psql) to a database that has no ledger. Every
 * active migration whose stamp is at most the declared one is recorded applied, in ONE transaction, and none runs; `db migrate` then applies the rest.
 * The guard needs no scratch database (it runs where no container can start, a Kubernetes Job): every table the recorded files leave must exist in the
 * database, none they drop or rename may remain, and no table only a later file creates may exist yet; anything else refuses (DB_ADOPT_HISTORY_MISMATCH)
 * and records nothing.
 */
function adoptDeclaredHistory(ctx: VerbContext, decl: DatabaseDecl, model: MigrationModel, target: DbTarget, options: AdoptOptions): VerbResult {
  const { ledger, name, schema } = decl.database;
  const through = decl.adopt.appliedThrough as string;
  const active = [...model.files].sort();
  if (!active.some((file) => file.startsWith(`${through}_`))) throw refusal('DB_ADOPT_THROUGH_UNKNOWN', `database.databases.${name}.adopt.appliedThrough ${through} names no migration of ${decl.migrationsDir}/ (its active files: ${active.map((file) => file.slice(0, 14)).join(', ') || 'none'})`);
  const read = (file: string): { file: string; sql: string } => ({ file, sql: fs.readFileSync(path.join(ctx.cwd, decl.migrationsDir, file), 'utf8') });
  const recorded = active.filter((file) => file.slice(0, 14) <= through).map(read);
  const later = active.filter((file) => file.slice(0, 14) > through).map(read);
  const live = new Set(queryRows(ctx, target, `select n.nspname || '.' || c.relname as name from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and n.nspname not like 'pg\\_%' and n.nspname <> 'information_schema'`, { withhold: true }).map((row) => String(row.name)));
  const { missing, early, lingering } = historyDifferences(recorded, later, live, schema);
  if (missing.length > 0 || early.length > 0 || lingering.length > 0) {
    throw refusal('DB_ADOPT_HISTORY_MISMATCH', `the database is not the chain of ${name} applied through ${through}:${missing.length ? ` the recorded migrations leave ${missing.join(', ')}, which the database lacks (declare an earlier appliedThrough);` : ''}${lingering.length ? ` a recorded migration drops or renames ${lingering.join(', ')}, which the database still holds (declare an earlier appliedThrough);` : ''}${early.length ? ` only a migration after ${through} creates ${early.join(', ')}, which the database already holds (declare a later appliedThrough);` : ''} nothing recorded.`);
  }
  const lines = [
    ...headOf(decl, target),
    `proof          every table the ${recorded.length} migration(s) through ${through} leave exists, none they drop or rename remains, and none only a later migration creates (database.databases.${name}.adopt.appliedThrough)`,
    `history        ${ledger} is created and ${recorded.length} migration(s) recorded applied; none runs, no bootstrap runs:`,
    ...recorded.map(({ file }) => `  ${file}`),
    `pending        ${later.length === 0 ? 'none' : `${later.length} migration(s) after ${through}, applied by starci app db migrate --database ${name}`}`,
  ];
  const data = { adopted: false, executed: false, road: 'declared-history', through, recorded: recorded.map(({ file }) => file.slice(0, 14)), pending: later.map(({ file }) => file.slice(0, 14)) };
  if (options.execute !== true) return { ok: true, lines: [...lines, 'dry run: read-only. Nothing applied; --execute records the history.'], data };
  if (!isLoopback(target.url)) requireArmed(ctx);
  psqlTransaction(ctx, target, [asOwner(decl.database), { sql: historyDdl(ledger) }, ...recorded.map(({ file }) => ({ sql: markApplied(ledger, file.slice(0, 14), file.slice(15, -'.sql'.length)) }))]);
  const after = historyVersions(ctx, target, ledger);
  const absent = recorded.map(({ file }) => file.slice(0, 14)).filter((version) => !after.has(version));
  if (absent.length > 0) throw failure('DB_ADOPT_FINAL_MISMATCH', `${ledger} lacks ${absent.join(', ')} after the adoption`);
  return { ok: true, lines: [...lines, `adopted: ${ledger} holds ${after.size} version(s). starci app db migrate --database ${name} applies what is still pending.`], data: { ...data, adopted: true, executed: true } };
}

/** The options of one adoption: --execute, the target (or the variable that names it), the scratch image of the compare, and --if-pending (the stack's own call). */
export interface AdoptOptions { execute?: boolean; urlEnv?: string | undefined; image?: string | undefined; ifPending?: boolean; target?: DbTarget }

/** The lines every answer of the verb opens with: which database, where. */
const headOf = (decl: DatabaseDecl, target: DbTarget): string[] => [`database       ${decl.database.name} (schema ${decl.database.schema}, ledger ${decl.database.ledger})`, `target         ${target.how}`];

/**
 * The ledger move of database `decl` (ledger-move.mts): null when no legacy row belongs to it (the next road decides), else the plan, and with
 * --execute the rows recorded in its ledger in ONE transaction. The claims of every other declared database keep a row out that is theirs.
 */
function moveLedger(ctx: VerbContext, decl: DatabaseDecl, model: MigrationModel, target: DbTarget, rows: readonly LegacyRow[], options: AdoptOptions): VerbResult | null {
  const renames = preMoveRenames(ctx, ctx.cwd);
  const others = new Map<string, Claims>(declaredScopes(ctx.cwd).filter((scope) => scope.name !== decl.database.name).map((scope) => [scope.name, claimsOf(buildModel(ctx.cwd, loadDatabase(ctx.cwd, scope.name)), renames)]));
  const plan = planLedgerMove(rows, claimsOf(model, renames), others);
  const { name, ledger } = decl.database;
  if (plan.ambiguous.length > 0) throw refusal('DB_ADOPT_LEDGER_AMBIGUOUS', `${plan.ambiguous.length} row(s) of ${LEGACY_LEDGER} match a migration of ${name} and of another database, and their recorded name does not tell them apart: ${plan.ambiguous.slice(0, 6).map((item) => `${item.row.version} (${item.row.name ?? 'no name'}; also ${item.databases.join(', ')})`).join(', ')}. Restamp one of the two files (starci app db restamp --database <name>); nothing applied.`);
  if (plan.moves.length === 0) return null;
  const renamed = plan.moves.filter((item) => item.from.version !== item.to.version);
  const lines = [
    ...headOf(decl, target),
    `legacy ledger  ${LEGACY_LEDGER} holds ${plan.total} row(s): ${plan.moves.length} of ${name} (the files of ${decl.migrationsDir}/ by stamp, pre-move path or git rename), ${plan.foreign} of other databases, ${plan.unclaimed} of no migration file`,
    ...renamed.map((item) => `  ${item.from.version} ${item.from.name ?? ''} -> ${item.to.version} ${item.to.name ?? ''} (moved and renamed)`),
    `history        ${ledger} is created and the ${plan.moves.length} row(s) recorded applied; no migration runs, ${LEGACY_LEDGER} is left as it is`,
  ];
  const data = { adopted: false, executed: false, road: 'ledger-move', moved: plan.moves.map((item) => item.to.version), foreign: plan.foreign, unclaimed: plan.unclaimed, legacyRows: plan.total };
  if (options.execute !== true) return { ok: true, lines: [...lines, 'dry run: read-only. Nothing applied; --execute moves the rows.'], data };
  if (!isLoopback(target.url)) requireArmed(ctx);
  psqlTransaction(ctx, target, [asOwner(decl.database), { sql: historyDdl(ledger) }, ...plan.moves.map((item) => ({ sql: markApplied(ledger, item.to.version, item.to.name ?? '') }))]);
  const after = historyVersions(ctx, target, ledger);
  const missing = plan.moves.filter((item) => !after.has(item.to.version)).map((item) => item.to.version);
  if (missing.length > 0) throw failure('DB_ADOPT_FINAL_MISMATCH', `${ledger} lacks ${missing.join(', ')} after the move`);
  return { ok: true, lines: [...lines, `adopted: ${ledger} holds ${after.size} version(s). starci app db migrate --database ${name} applies what is still pending.`], data: { ...data, adopted: true, executed: true } };
}

/**
 * `starci app db adopt` for one database. The dry run proves the road (the legacy rows it moves, or the schema equal to the baseline's) and prints
 * the plan, writing nothing; --execute adopts. With --if-pending (the local stack's call) a database with nothing to adopt is green. Every refusal
 * names its code (DB_ADOPT_*) and the next step.
 */
export async function adoptDatabase(ctx: VerbContext, decl: DatabaseDecl, options: AdoptOptions = {}): Promise<VerbResult> {
  const model = buildModel(ctx.cwd, decl);
  const target = resolveTarget(ctx, decl, options);
  const { ledger, name, schema } = decl.database;
  const stamp = model.baseline;
  const remote = historyVersions(ctx, target, ledger);
  if (remote.size > 0) {
    if (stamp !== null && remote.has(stamp)) return { ok: true, lines: [...headOf(decl, target), `the baseline ${stamp} is already recorded in ${ledger}. Nothing to do; starci app db migrate --database ${name} applies the forward migrations.`], data: { adopted: false, executed: false, baseline: stamp, pending: false } };
    if (options.ifPending === true || stamp === null) return { ok: true, lines: [...headOf(decl, target), `${ledger} already holds ${remote.size} version(s): nothing to adopt; starci app db migrate --database ${name} applies what is pending.`], data: { adopted: false, executed: false, baseline: stamp, pending: false } };
    throw refusal('DB_ADOPT_HISTORY_NOT_EMPTY', `${ledger} already holds ${remote.size} version(s) and none is the baseline ${stamp}: that database is migrated, not adopted (starci app db migrate --database ${name}, or db restamp)`);
  }
  const legacy = legacyRows(ctx, target);
  const moved = legacy !== null && legacy.length > 0 ? moveLedger(ctx, decl, model, target, legacy, options) : null;
  if (moved !== null) return moved;
  const count = schemaTableCount(ctx, target, schema);
  if (count === 0 && options.ifPending === true) return { ok: true, lines: [...headOf(decl, target), `the schema ${schema} holds no tables: nothing to adopt (starci app db migrate --database ${name} builds it).`], data: { adopted: false, executed: false, baseline: stamp, pending: false } };
  if (count === 0) throw refusal('DB_ADOPT_EMPTY', `the schema ${schema} of database ${name} holds no tables: there is nothing to adopt; starci app db migrate --database ${name} --execute builds it from bootstrap and its migrations`);
  const legacyWhy = legacy === null ? `there is no legacy ledger ${LEGACY_LEDGER}` : `no row of the legacy ledger ${LEGACY_LEDGER} is a migration of ${decl.migrationsDir}/`;
  if (decl.adopt.appliedThrough !== null) return adoptDeclaredHistory(ctx, decl, model, target, options);
  if (stamp === null) throw refusal('DB_ADOPT_NO_BASELINE', `the schema ${schema} of database ${name} holds ${count} table(s), ${ledger} is empty and ${legacyWhy}: adopt proves the schema equals a baseline and marks it applied, so declare it as database.databases.${name}.baseline in .starcistacks/application-stacks.yaml (or, for a chain applied by hand, database.databases.${name}.adopt.appliedThrough: <stamp of the last applied migration>)`);
  if (decl.standard !== null) throw refusal('DB_ADOPT_STANDARD', `adopt takes a database with one baseline; database.databases.${name}.standard (a second baseline) is migrated, not adopted`);
  const baselineFile = model.baselineFile as string;
  const bootstrap = path.join(ctx.cwd, BOOTSTRAP_FILE);
  const hasBootstrap = fs.existsSync(bootstrap);
  const files: Array<[string, string]> = [
    ...(hasBootstrap ? [[BOOTSTRAP_FILE, fs.readFileSync(bootstrap, 'utf8')] as [string, string]] : []),
    [`${decl.migrationsDir}/${baselineFile}`, fs.readFileSync(path.join(ctx.cwd, decl.migrationsDir, baselineFile), 'utf8')],
  ];
  const { live, baseline, privileges, how, left, notes } = compared(ctx, target, ctx.cwd, files, options.image, [{ label: 'left as is, harness-owned', tables: HARNESS_TABLES }, { label: 'left as is, legacy history', tables: decl.adopt.legacyHistory }]);
  const diff = schemaDiff(live, baseline);
  if (diff.length > 0) {
    const shown = diff.slice(0, DIFF_LIMIT);
    throw refusal('DB_ADOPT_SCHEMA_DIFFERS', `the database schema is not the baseline ${stamp} (${diff.length} difference(s); - only in the database, + only in the baseline, ~ changed):\n${shown.map((line) => `  ${line}`).join('\n')}${diff.length > DIFF_LIMIT ? `\n  ... ${diff.length - DIFF_LIMIT} more` : ''}\nnothing applied.`);
  }
  const lines = [
    ...headOf(decl, target),
    `proof          schema of the database (${live.length} object(s), platform schemas ${PLATFORM_SCHEMAS.join(', ')} left out) equals bootstrap + baseline replayed on ${how}`,
    ...notes,
    ...left.map((line) => `leave          ${line}`),
    `bootstrap      ${hasBootstrap ? `${BOOTSTRAP_FILE}: its shared objects must exist (starci app db bootstrap, the superuser step)` : 'none in this app'}`,
    `privileges     ${privileges.length} grant statement(s) of the baseline replay`,
    `history        ${ledger} is created and the baseline ${stamp} (${baselineFile.slice(15, -'.sql'.length)}) recorded applied; the baseline is not run`,
  ];
  const data = { adopted: false, executed: false, road: 'baseline', baseline: stamp, objects: live.length, privileges: privileges.length };
  if (options.execute !== true) return { ok: true, lines: [...lines, 'dry run: read-only. Nothing applied; --execute adopts.'], data };
  if (!isLoopback(target.url)) requireArmed(ctx);
  // The shared objects of db/bootstrap.sql are the superuser's (`starci app db bootstrap`), never made by a module owner.
  if (hasBootstrap) requireSharedObjects(ctx, target, decl.database);
  psqlTransaction(ctx, target, [
    asOwner(decl.database),
    { sql: historyDdl(ledger) },
    ...privileges.map((sql) => ({ sql })),
    { sql: markApplied(ledger, stamp, baselineFile.slice(15, -'.sql'.length)) },
  ]);
  const after = historyVersions(ctx, target, ledger);
  if (!after.has(stamp)) throw failure('DB_ADOPT_FINAL_MISMATCH', `the history does not record the baseline ${stamp} after adoption`);
  return { ok: true, lines: [...lines, `adopted: the history holds ${[...after].join(', ')}. starci app db migrate --database ${name} applies the forward migrations after it.`], data: { ...data, adopted: true, executed: true } };
}

/** The flags of `starci app db adopt`; the parser refuses every other. */
export const SPEC: FlagSpec = { boolean: ['--execute', '--json', '--if-pending'], value: ['--db-url-env', '--image', '--database', '--env'] };

/**
 * Entry of the verb: `starci app db adopt [--database <name>] [--env <dev env> | --db-url-env <NAME>] [--execute] [--if-pending] [--image <ref>] [--json]`.
 * `--database` names the database; it may be left out only when the app declares one (DB_DATABASE_REQUIRED otherwise).
 */
export function dbAdoptMain(argv: string[], io: VerbIo = {}): Promise<number> {
  return runVerb({
    label: 'starci app db adopt', name: 'db adopt', code: 'DB_USAGE', io, argv, spec: SPEC,
    run: async (ctx, flags, positional) => {
      if (positional.length) throw refusal('DB_USAGE', 'adopt takes flags only');
      if (flags.env !== undefined && flags['db-url-env'] !== undefined) throw refusal('DB_USAGE', '--env (the local stack of a dev environment) and --db-url-env (a database a variable names) are alternatives: give one');
      const decl = loadDatabase(ctx.cwd, flags.database as string | undefined);
      const target = flags.env === undefined ? undefined : await localDatabaseTarget(ctx, flags.env as string, decl.database);
      return adoptDatabase(ctx, decl, { execute: flags.execute === true, urlEnv: flags['db-url-env'] as string | undefined, image: flags.image as string | undefined, ifPending: flags['if-pending'] === true, ...(target === undefined ? {} : { target }) });
    },
  });
}
