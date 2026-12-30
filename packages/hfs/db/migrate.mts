// migrate.mts - `starci app db migrate`: puts a self-hosted database's migration history in the state the app's repository declares, idempotently.
// An app declares its databases BY NAME (hfs.json `databases`, `db-databases-missing`, runtime/scripts/hfs/databases.mts): each is migrated on its own, from
// db/migrations/<name>/, into its own ledger (starci_migrations."<name>"), through its own URL (`<NAME>_DB_URL`, or the variable `--db-url-env` names) and
// inside its own schema. Without `--database` every declared database runs, in declaration order. psql applies each migration and records it in the ledger
// in ONE transaction (db/postgres.mts).
// The optional `database:` block of .starcistacks/application-stacks.yaml says where the databases run for a deploy (target, service) and the sealed password
// their first start gives the app role (appPassword); its `databases.<name>` entries name, per database, the baseline migration, the optional second baseline
// (standard), the held-back migrations (applied later by `db post-cutover`), the restamp pairs and the adopt history tables. The plan, from the ledger:
//   repair    revert each restamped old version still recorded and mark its new version applied
//   baseline  revert the archived rows, mark the baseline applied (it is NOT run) when the history predates it
//   forward   apply every other migration in stamp order, EXCEPT the held-back ones
// With no per-database entry every active migration of the database is forward. When the history already is baseline + forward it prints
// `nothing to do` and makes no mutating call. An app that declares no `databases` is refused (DB_DATABASES_UNDECLARED): there is no default database.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../runtime/engine/plain-object.mjs';
import { byCodeUnit } from '../runtime/engine/by-code-unit.mjs';
import { BOOTSTRAP_FILE } from '../runtime/scripts/hfs/rules/database-constants.mjs';
import { StackError, approvalMissing, failure, refusal } from '../stack/errors.mjs';
import { readDeclaration, runVerb } from '../release/index.mjs';
import { DbVerbError } from '../runtime/scripts/hfs/db-errors.mjs';
import { planInventory, summaryDrifts, summaryLine } from '../runtime/scripts/hfs/db-plan-verb.mjs';
import type { Kind, PlanInventory, Summary } from '../runtime/scripts/hfs/db-plan-verb.mjs';
import { databasesOf, chooseDatabase, type DatabaseScope } from '../runtime/scripts/hfs/databases.mjs';
import { historyDdl, schemaTableCount, dbTarget, historyVersions, markApplied, markReverted, psqlTransaction, queryRows, quoteIdent } from './postgres.mjs';
import type { DbTarget } from './postgres.mjs';
import { cdcGrantsSql } from './roles-sql.mjs';
import { withReplayFile } from './role-replay.mjs';
import { LEGACY_LEDGER, legacyRows } from './ledger-move.mjs';
import { localDatabaseTarget, localHeldScopes } from './local-target.mjs';
import type { FlagSpec, VerbContext, VerbIo, VerbResult } from '../release/index.mjs';

export { BOOTSTRAP_FILE };

const DATABASE_CODE = 'DB_CONFIG_INVALID';

/** The function families `db post-cutover` checks (database.postCutover). */
export interface PostCutover { schema?: string; functionPrefixes?: string[]; functionNames?: string[]; functions?: string[]; minAgeHours?: number }
/** A restamped migration: the old stamp and the new one. */
export interface RestampPair { from: string; to: string }
/** The normalised `database:` block of .starcistacks/application-stacks.yaml. */
export interface DatabaseDecl {
  /** The database this decl is for: its name, schema, environment keys, migrations folder and ledger (hfs.json `databases`). */
  database: DatabaseScope;
  migrationsDir: string; archiveDir: string; baseline: string | null; standard: string | null;
  heldBack: string[]; restamp: RestampPair[]; postCutover: PostCutover | null;
  /** Where the database runs: `stack` is a service of the environment's own stack (the deploy reaches it inside its container), `external` is outside it (the deploy keeps `--db-url-env`). */
  target: DatabaseTarget;
  /** The stack service of a `stack` database. */
  service: string;
  /**
   * `db adopt`: the legacy history tables of the tool that built the database (a TypeORM `migrations` table), left as they are by the compare; and
   * `appliedThrough`, the stamp of the last migration of the chain that was applied by hand (psql) to a database whose ledger is empty, so adopt records
   * every active migration up to it without running any (the declared-history road), or null.
   */
  adopt: { legacyHistory: string[]; appliedThrough: string | null };
  /** The sealed custody value the bootstrap and the first start give the app role of the database (hfs.json `databases.<name>.roles.app`, default `<name>_app`) as its password, or null when none is declared. */
  appPassword: SealedRef | null;
}
/** One value of an environment's sealed custody: the member under `.starcistacks/<env>/<stack>/secrets` and the key inside it. */
export interface SealedRef { member: string; key: string }
/** Where the database of an app runs (see DatabaseDecl.target). */
export type DatabaseTarget = 'stack' | 'external';
/** Which migrations a pass applies: all of them, the expand ones a deploy applies before the services update, or the contract ones it applies after accept. */
export type MigrationPhase = 'all' | 'expand' | 'contract';
/** An archived migration: its file name under the restamped version, and that version. */
interface ArchiveRow { name: string; version: string }
/** The migration files of the app classified: baseline pair, held-back, forward, restamp pairs and archive. */
export interface MigrationModel {
  root: string; decl: DatabaseDecl; files: string[]; baselineFile: string | undefined; standardFile: string | undefined;
  baseline: string | null; standard: string | null; held: string[]; push: string[]; heldVersions: string[]; pushPending: string[];
  archive: ArchiveRow[]; pushVersions: Set<string>; allowed: Set<string>;
}
/** What a database verb works with: the context, the model and the target (and, for post-cutover, the declaration). */
export interface MigrationSession { ctx: VerbContext; model: MigrationModel; target: DbTarget; decl?: DatabaseDecl }
/** What the plan decides, from the model and the recorded history. */
interface MigrationPlan {
  done: boolean; repairs: RestampPair[]; reverts: string[]; mark: boolean; push: string[]; bootstrap: boolean; missingFiles: string[]; unexpected: string[]; final: number;
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/u;
const IDENT = /^[a-z][a-z0-9_]*$/u;
const STAMP = /^\d{14}$/u;
const SIGNATURE = /^[A-Za-z0-9_."(), ]+$/u;
const MIGRATION = /^(\d{14})_([A-Za-z0-9_-]+)\.sql$/u;

type Check = (value: unknown) => boolean;
// reason: the `database:` block is YAML parsed from disk; the checks below judge each field before anything reads it
type Block = Record<string, any>;

const matches = (pattern: RegExp): Check => (value) => typeof value === 'string' && pattern.test(value);
const listOf = (item: Check): Check => (value) => Array.isArray(value) && value.every((entry) => item(entry));
const pairOk: Check = (value) => plain(value) && Object.keys(value as Block).length === 2 && matches(STAMP)((value as Block).from) && matches(STAMP)((value as Block).to);
const SERVICE = /^[a-z][a-z0-9_-]*$/u;
const LEGACY_TABLE = /^[a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?$/u;
const POST_FIELDS = ['schema', 'functionPrefixes', 'functionNames', 'functions', 'minAgeHours'];
const POST_CHECKS: Record<string, Check> = {
  schema: matches(IDENT), functionPrefixes: listOf(matches(IDENT)), functionNames: listOf(matches(IDENT)),
  functions: listOf(matches(SIGNATURE)), minAgeHours: (value) => Number.isFinite(value) && (value as number) >= 0,
};
const SEALED_FIELDS = ['key', 'member'];
const sealedOk: Check = (value) => plain(value) && Object.keys(value as Block).sort().join() === SEALED_FIELDS.join() && matches(/^[a-z][a-z0-9-]*$/u)((value as Block).member) && matches(/^[A-Z][A-Z0-9_]*$/u)((value as Block).key);
const postOk: Check = (value) => plain(value) && Object.keys(value as Block).every((key) => POST_FIELDS.includes(key) && (POST_CHECKS[key] as Check)((value as Block)[key]));

/** The fields of the `database:` block that are about where the databases run, shared by every database of the app. */
const SHARED_CHECKS: Record<string, [Check, string]> = {
  target: [(value) => value === 'stack' || value === 'external', 'must be stack (a service of the environment stack) or external'],
  service: [matches(SERVICE), `must match ${SERVICE} (the stack service that runs the database)`],
  appPassword: [sealedOk, 'must be { member, key }: the sealed member of the environment (lower-case) and the UPPER_CASE key whose value the app role gets'],
};
/** The fields of one database's entry (`database.databases.<name>`): its chain's baseline, held-back, restamp and adopt declarations. */
const OWN_CHECKS: Record<string, [Check, string]> = {
  baseline: [matches(NAME), `must match ${NAME} (the name after the stamp)`],
  standard: [matches(NAME), `must match ${NAME} (the name after the stamp)`],
  heldBack: [listOf(matches(NAME)), 'must be a list of migration names'],
  restamp: [listOf(pairOk), 'must be a list of { from, to } fourteen-digit stamps'],
  postCutover: [postOk, `must use only ${POST_FIELDS.join(', ')} with valid values`],
  adopt: [(value) => plain(value) && Object.keys(value as Block).every((key) => key === 'legacyHistory' || key === 'appliedThrough') && ((value as Block)['legacyHistory'] === undefined || listOf(matches(LEGACY_TABLE))((value as Block)['legacyHistory'])) && ((value as Block)['appliedThrough'] === undefined || matches(STAMP)(String((value as Block)['appliedThrough']))), 'must be { legacyHistory: [<table> or <schema.table>], appliedThrough: <14-digit stamp> }: the legacy history tables of the tool that built the database, and the last migration applied by hand to a database without a ledger'],
};

const OWN_DEFAULTS = Object.freeze({ baseline: null, standard: null, heldBack: [] as string[], restamp: [] as RestampPair[], postCutover: null, adopt: { legacyHistory: [] as string[], appliedThrough: null } });
/** The adopt entry of a database as the verbs read it: YAML may give the stamp as a number, so it is read back as its fourteen digits. */
const adoptOf = (block: Block | undefined): DatabaseDecl['adopt'] => ({ legacyHistory: [...(block?.['legacyHistory'] ?? [])], appliedThrough: block?.['appliedThrough'] === undefined ? null : String(block['appliedThrough']) });
const SHARED_DEFAULTS = Object.freeze({ target: 'stack' as DatabaseTarget, service: 'db', appPassword: null });

/** Judges the shared fields and the entry of database `name` of the `database:` block. Returns { config } or { problems }; every field is optional (`standard` needs `baseline`). */
function normalizeDatabase(block: unknown, name: string): { config: Omit<DatabaseDecl, 'database' | 'migrationsDir' | 'archiveDir'>; problems?: undefined } | { config?: undefined; problems: string[] } {
  if (!plain(block)) return { problems: ['database: must be a mapping'] };
  const fields = block as Block;
  const problems: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (key === 'databases') continue;
    if (Object.hasOwn(SHARED_CHECKS, key)) { if (!(SHARED_CHECKS[key] as [Check, string])[0](value)) problems.push(`database.${key}: ${(SHARED_CHECKS[key] as [Check, string])[1]}`); }
    else if (Object.hasOwn(OWN_CHECKS, key)) problems.push(`database.${key}: belongs to one database; move it to database.databases.${name}.${key}`);
    else problems.push(`database.${key}: is not a field of the database block`);
  }
  const all = fields['databases'];
  if (all !== undefined && !plain(all)) problems.push('database.databases: must be a mapping of database name to its entry');
  const own = plain(all) && plain((all as Block)[name]) ? (all as Block)[name] as Block : {};
  if (plain(all)) for (const key of Object.keys(all as Block)) if (!plain((all as Block)[key])) problems.push(`database.databases.${key}: must be a mapping`);
  for (const [key, value] of Object.entries(own)) {
    if (!Object.hasOwn(OWN_CHECKS, key)) problems.push(`database.databases.${name}.${key}: is not a field of a database entry`);
    else if (!(OWN_CHECKS[key] as [Check, string])[0](value)) problems.push(`database.databases.${name}.${key}: ${(OWN_CHECKS[key] as [Check, string])[1]}`);
  }
  if (own['standard'] !== undefined && own['baseline'] === undefined) problems.push(`database.databases.${name}.standard: needs database.databases.${name}.baseline`);
  if (problems.length > 0) return { problems };
  const shared = Object.fromEntries(Object.keys(SHARED_CHECKS).filter((key) => fields[key] !== undefined).map((key) => [key, fields[key]]));
  const ownFields = Object.fromEntries(Object.keys(OWN_CHECKS).filter((key) => own[key] !== undefined).map((key) => [key, own[key]]));
  return { config: { ...SHARED_DEFAULTS, ...OWN_DEFAULTS, ...shared, ...ownFields, adopt: adoptOf(own['adopt'] as Block | undefined) } as Omit<DatabaseDecl, 'database' | 'migrationsDir' | 'archiveDir'> };
}

/** The databases hfs.json declares, in order (empty when it declares none). */
export function declaredScopes(root: string): DatabaseScope[] {
  try { return databasesOf(JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8'))); } catch { return []; }
}

/**
 * The normalised declaration of database `name` of the app at `root`: its hfs.json entry (the folder db/migrations/<name>/, its ledger, its schema and
 * environment keys) and the `database:` block of .starcistacks/application-stacks.yaml. `name` may be left out only when the app declares exactly one
 * database; an app that declares none is a refusal with the shape to add (DB_DATABASES_UNDECLARED), an invalid block is a refusal too.
 */
export function loadDatabase(root: string, name?: string): DatabaseDecl {
  const choice = chooseDatabase(declaredScopes(root), name);
  if (choice.problem) throw refusal(choice.problem.code, choice.problem.message);
  const database = choice.database;
  const block = readDeclaration(root).database;
  const place = { database, migrationsDir: database.migrationsDir, archiveDir: database.archiveDir };
  if (block === undefined) return { ...SHARED_DEFAULTS, ...OWN_DEFAULTS, ...place, adopt: adoptOf(undefined) };
  const { config, problems } = normalizeDatabase(block, database.name);
  if (!config) throw refusal(DATABASE_CODE, `${problems.length} problem(s) in database: ${problems.slice(0, 6).join('; ')}`);
  return { ...config, ...place };
}

/* ---- the repository model */

/** The .sql names of a directory, an absent directory holding none (an app with no SQL migration yet, or one whose schema a TypeORM runner owns). */
const sqlNames = (dir: string, what: string): string[] => {
  if (!fs.existsSync(dir)) return [];
  try { return fs.readdirSync(dir).filter((name) => name.endsWith('.sql')).sort(byCodeUnit); } catch { throw refusal('DB_MIGRATIONS_MISSING', `${what} (${dir}) is not readable`); }
};

const stampOf = (file: string): string => file.split('_')[0] as string;
const nameOf = (file: string): string => file.slice(file.indexOf('_') + 1, -'.sql'.length);

function archiveOf(root: string, decl: DatabaseDecl): ArchiveRow[] {
  if (!fs.existsSync(path.join(root, decl.archiveDir))) return [];
  const moved = new Map(decl.restamp.map((pair) => [pair.from, pair.to]));
  return sqlNames(path.join(root, decl.archiveDir), 'the archive directory').map((file) => {
    const version = moved.get(stampOf(file)) ?? stampOf(file);
    return { name: `${version}_${file.slice(file.indexOf('_') + 1)}`, version };
  });
}

function stampProblems(model: Omit<MigrationModel, 'pushVersions' | 'allowed'>, decl: DatabaseDecl): void {
  const { files, baselineFile, standardFile, baseline, standard } = model;
  for (const file of files) {
    const version = stampOf(file);
    if (baselineFile && file !== baselineFile && version <= (baseline as string)) throw refusal('DB_STAMP_ORDER', `${file} sorts at or before the baseline: it would run before the baseline on a fresh database`);
    if (standardFile && file !== baselineFile && file !== standardFile && version <= (standard as string)) throw refusal('DB_STAMP_ORDER', `${file} sorts before the second baseline`);
    if (decl.restamp.some((pair) => pair.to === version)) throw refusal('DB_STAMP_COLLISION', `${file} collides with a restamp target`);
  }
}

/** The migration files of the app and its baseline pair; refuses badly named, duplicate-stamped or missing files. */
function checkedFiles(root: string, decl: DatabaseDecl): { files: string[]; baselineFile: string | undefined; standardFile: string | undefined } {
  const files = sqlNames(path.join(root, decl.migrationsDir), 'the migrations directory');
  const bad = files.filter((file) => !MIGRATION.test(file));
  if (bad.length > 0) throw refusal('DB_MIGRATION_NAME', `migration files must be <14-digit stamp>_<name>.sql (got ${bad[0]})`);
  if (new Set(files.map(stampOf)).size !== files.length) throw refusal('DB_STAMP_DUPLICATE', 'two migrations share one stamp');
  const baselineFile = decl.baseline === null ? undefined : files.find((file) => file.endsWith(`_${decl.baseline}.sql`));
  const standardFile = decl.standard === null ? undefined : files.find((file) => file.endsWith(`_${decl.standard}.sql`));
  if (decl.baseline !== null && !baselineFile) throw refusal('DB_BASELINE_MISSING', `no migration named ${decl.baseline} in ${decl.migrationsDir}`);
  if (decl.standard !== null && !standardFile) throw refusal('DB_BASELINE_MISSING', `no migration named ${decl.standard} in ${decl.migrationsDir}`);
  return { files, baselineFile, standardFile };
}

/** Classifies the migration files of the app: baseline pair, held-back, forward, restamp pairs and archive. Refuses an inconsistent repository. */
export function buildModel(root: string, decl: DatabaseDecl): MigrationModel {
  const { files, baselineFile, standardFile } = checkedFiles(root, decl);
  const held = files.filter((file) => decl.heldBack.some((name) => file.endsWith(`_${name}.sql`)));
  const push = files.filter((file) => !held.includes(file));
  const baseline = baselineFile ? stampOf(baselineFile) : null;
  const model: Omit<MigrationModel, 'pushVersions' | 'allowed'> = {
    root, decl, files, baselineFile, standardFile, baseline, standard: standardFile ? stampOf(standardFile) : null, held, push,
    heldVersions: held.map(stampOf), pushPending: push.filter((file) => file !== baselineFile).map(stampOf), archive: archiveOf(root, decl),
  };
  stampProblems(model, decl);
  const base = baseline === null ? [] : [baseline];
  return { ...model, pushVersions: new Set([...base, ...model.pushPending]), allowed: new Set([...base, ...model.pushPending, ...model.heldVersions]) };
}

const fileOf = (model: MigrationModel, version: string): string => model.files.find((file) => file.startsWith(`${version}_`)) as string;

/* ---- phases: expand before the services update, contract after accept */

/** True for a contract migration, a file named `<stamp>_..contract_...sql` (contexts/release/migration/shape.yaml): its author chose that it runs only after the release is accepted. */
export const isContractMigration = (file: string): boolean => /^\d{14}_(?:[A-Za-z0-9-]+_)?contract_[A-Za-z0-9_-]+\.sql$/u.test(file);

/**
 * The model one phase of a deploy works with. `expand` leaves the contract migrations out of the forward set (they are not pending yet, and a
 * history that already holds them is still explained); `contract` keeps only them. The baseline stays in both: it was applied before.
 */
export function phaseModel(model: MigrationModel, phase: MigrationPhase): MigrationModel {
  if (phase === 'all') return model;
  const keep = (version: string): boolean => isContractMigration(fileOf(model, version)) === (phase === 'contract');
  const pushPending = model.pushPending.filter(keep);
  return { ...model, pushPending, pushVersions: new Set([...(model.baseline === null ? [] : [model.baseline]), ...pushPending]) };
}

/* ---- the target */

/** The database a migrate reaches: the target a caller opened (a deploy's container), else the URL in `--db-url-env`, else the database's own `<NAME>_DB_URL`. */
export const resolveTarget = (ctx: VerbContext, decl: DatabaseDecl, options: { target?: DbTarget; urlEnv?: string | undefined } = {}): DbTarget => options.target ?? dbTarget(ctx, options.urlEnv ?? decl.database.keys.url);

/** True for a database on this machine's loopback (the local db service): applying to it needs no arming. */
/**
 * A migration connects as the database's migrator and nothing else (db-roles.mts): never the superuser, which only bootstraps and backs up, and never
 * the owner, which cannot log in. The migration itself runs under `SET ROLE <owner>` (applyVersions), so every object it makes belongs to the owner.
 */
export function requireMigratorLogin(target: DbTarget, database: Pick<DatabaseScope, 'name' | 'roles'>): void {
  let login = '';
  try { login = decodeURIComponent(new URL(target.url).username); } catch { login = ''; }
  if (login !== database.roles.migrator) throw refusal('DB_MIGRATE_ROLE', `migrations of database ${database.name} run as its migrator ${database.roles.migrator}, never as ${login === '' ? 'a login the URL does not name' : login}; connect as ${database.roles.migrator} (the bootstrap creates it as a member of ${database.roles.owner}, which the superuser runs at deploy and \`starci app stack up\` runs in dev); the superuser is for the bootstrap and the backup only`);
}

/** The first step of every migration transaction: everything the migration creates belongs to the owner (`set local` ends with the transaction). */
export const asOwner = (database: Pick<DatabaseScope, 'roles'>): { sql: string } => ({ sql: `set local role ${quoteIdent(database.roles.owner)}` });

export const isLoopback = (url: string): boolean => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname);

/** Refuses a mutation unless the operator armed it with STARCI_DB_ARMED=1. */
export function requireArmed(ctx: VerbContext): void {
  if (ctx.env.STARCI_DB_ARMED !== '1') throw approvalMissing('DB_NOT_ARMED', 'set STARCI_DB_ARMED=1 to apply database changes');
}

/**
 * What the shared bootstrap must have made for `database` before its first migration: the schemas auth and storage and the table auth.users when the app ships
 * `db/bootstrap.sql`, and every extension the database declares (`databases.<name>.extensions`). Empty when the app needs none.
 */
export function sharedNeeds(root: string, database: Pick<DatabaseScope, 'extensions'>): { bootstrap: boolean; extensions: readonly string[] } {
  return { bootstrap: fs.existsSync(path.join(root, BOOTSTRAP_FILE)), extensions: database.extensions };
}

/** The shared objects `needs` names that are missing from the database the target reaches (empty when all exist). */
export function missingSharedObjects(ctx: VerbContext, target: DbTarget, needs: ReturnType<typeof sharedNeeds>): string[] {
  const [row] = queryRows(ctx, target, `select (select count(*) from pg_namespace where nspname in ('auth', 'storage', 'extensions'))::int as schemas, to_regclass('auth.users') is not null as users, coalesce((select json_agg(extname) from pg_extension), '[]'::json) as extensions`);
  const have = new Set<string>(Array.isArray(row?.extensions) ? row.extensions : []);
  return [...(needs.bootstrap && !(row?.schemas === 3 && row.users === true) ? [`the schemas auth, storage, extensions and auth.users of ${BOOTSTRAP_FILE}`] : []), ...needs.extensions.filter((extension) => !have.has(extension)).map((extension) => `the extension ${extension}`)];
}

/**
 * The shared objects belong to the whole PostgreSQL database, not to one module database, so a migrator (which is a member of its own owner only) never creates
 * them: the superuser step does, once per physical database (`starci app db bootstrap`). A database whose history is empty is refused when they are missing,
 * naming the step to run.
 */
export function requireSharedObjects(ctx: VerbContext, target: DbTarget, database: Pick<DatabaseScope, 'name' | 'extensions'>, root: string): void {
  const needs = sharedNeeds(root, database);
  if (!needs.bootstrap && needs.extensions.length === 0) return;
  const missing = missingSharedObjects(ctx, target, needs);
  if (missing.length === 0) return;
  throw refusal('DB_SHARED_BOOTSTRAP_MISSING', `database ${database.name} needs ${missing.join(' and ')}, which belong to the whole PostgreSQL database and are made by the superuser, never by a migrator or a migration (a non-trusted extension needs a superuser); run once as the superuser: starci app db bootstrap --db-url-env <SUPERUSER_URL_ENV> --database ${database.name} --execute`);
}

/** The recorded history as a Set of versions. */
export const listRemote = (session: MigrationSession): Set<string> => historyVersions(session.ctx, session.target, session.model.decl.database.ledger);

/* ---- the plan */

/** Pure: what to do given the recorded history. `done` means baseline + forward are present and nothing else is. */
export function planMigration(model: MigrationModel, remote: ReadonlySet<string>): MigrationPlan {
  const done = [...model.pushVersions].every((version) => remote.has(version)) && [...remote].every((version) => model.allowed.has(version));
  const sim = new Set(remote);
  const repairs = model.decl.restamp.filter((pair) => sim.has(pair.from));
  for (const pair of repairs) {
    sim.delete(pair.from);
    sim.add(pair.to);
  }
  const hasBaseline = model.baseline !== null;
  const baseline = model.baseline as string;
  const reverts = !hasBaseline || sim.has(baseline) ? [] : model.archive.map((item) => item.version).filter((version) => sim.has(version));
  for (const version of reverts) sim.delete(version);
  // A baseline is marked (never run) only on a database that already holds history; an empty database runs it as the first migration.
  const mark = hasBaseline && !sim.has(baseline) && remote.size > 0;
  if (mark) sim.add(baseline);
  const forward = hasBaseline && !sim.has(baseline) ? [baseline, ...model.pushPending] : model.pushPending;
  const push = forward.filter((version) => !sim.has(version));
  for (const version of push) sim.add(version);
  const archived = new Set(model.archive.map((item) => item.version));
  const missingFiles = repairs.map((pair) => pair.to).filter((version) => !archived.has(version));
  const bootstrap = remote.size === 0 && push.length > 0 && fs.existsSync(path.join(model.root, BOOTSTRAP_FILE));
  return { done, repairs, reverts, mark, push, bootstrap, missingFiles, unexpected: [...sim].filter((version) => !model.allowed.has(version)), final: sim.size };
}


function planLines(model: MigrationModel, session: MigrationSession, remote: ReadonlySet<string>, plan: MigrationPlan): string[] {
  return [
    `database       ${model.decl.database.name} (schema ${model.decl.database.schema}, ledger ${model.decl.database.ledger})`,
    `target         ${session.target.how}`,
    `history        ${remote.size} version(s)`,
    [`repairs        ${plan.repairs.length} restamped version(s) to move`, ...plan.repairs.map((pair) => `  ${pair.from} -> ${pair.to}`)].join('\n'),
    `archive revert ${plan.reverts.length} archived version(s) recorded`,
    `baseline       ${model.baseline === null ? 'none declared' : `${model.baseline} ${plan.mark ? 'will be marked applied (not run)' : 'applied or run in order'}`}`,
    `forward        ${plan.push.length} migration(s): ${plan.push.map((version) => fileOf(model, version)).join(', ') || 'none'}`,
    `held back      ${model.held.join(', ') || 'none'} (never applied here; starci app db post-cutover)`,
    `bootstrap      ${plan.bootstrap ? `${BOOTSTRAP_FILE}: its shared objects (auth, storage, extensions) must already exist, made by the superuser step \`starci app db bootstrap\` (the history is empty)` : 'not needed'}`,
  ];
}

const dataOf = (model: MigrationModel, plan: MigrationPlan, remote: ReadonlySet<string>, extra: Record<string, unknown>): Record<string, unknown> => ({
  remoteCount: remote.size, repairs: plan.repairs.length, reverts: plan.reverts, baseline: model.baseline, markBaseline: plan.mark, push: plan.push,
  heldBack: model.heldVersions, done: plan.done, pushFiles: plan.push.map((version) => fileOf(model, version)), ...extra,
});

/* ---- applying */

/** Applies `versions` in order: each file and its history row in one transaction, so a failure leaves the history true. */
export function applyVersions(session: MigrationSession, versions: string[]): string[] {
  const { ctx, target, model } = session;
  for (const version of versions) {
    const file = fileOf(model, version);
    const { ledger, schema } = model.decl.database;
    // The migration runs inside the database's own schema: an unqualified name lands there, the ledger row is written in the same transaction.
    withReplayFile(model.decl.database, path.join(model.root, model.decl.migrationsDir, file), (input) => {
      psqlTransaction(ctx, target, [asOwner(model.decl.database), { sql: historyDdl(ledger) }, { sql: `set local search_path to ${quoteIdent(schema)}, public` }, { file: input }, { sql: markApplied(ledger, version, nameOf(file)) }]);
    });
  }
  return versions;
}

function applyPlan(session: MigrationSession, plan: MigrationPlan): string[] {
  const { ctx, target, model } = session;
  const { ledger } = model.decl.database;
  const history = [
    ...plan.repairs.flatMap((pair) => [markReverted(ledger, pair.from), markApplied(ledger, pair.to, nameOf(model.archive.find((item) => item.version === pair.to)?.name ?? `${pair.to}_restamped.sql`))]),
    ...plan.reverts.map((version) => markReverted(ledger, version)),
    ...(plan.mark ? [markApplied(ledger, model.baseline as string, nameOf(model.baselineFile as string))] : []),
  ];
  if (history.length > 0) psqlTransaction(ctx, target, [asOwner(model.decl.database), { sql: historyDdl(ledger) }, ...history.map((sql) => ({ sql }))]);
  const pushed = applyVersions(session, plan.push);
  // The cdc role reads only the tables the database declares: now that they exist, SELECT on them (the bootstrap ran before the first migration).
  if (model.decl.database.cdc !== null) psqlTransaction(ctx, target, [asOwner(model.decl.database), { sql: cdcGrantsSql(model.decl.database.cdc) }]);
  return pushed;
}

/**
 * `starci app db migrate`. options: { execute, urlEnv, target }. Dry run reads the history once and prints the plan (the entry adds the
 * read-only inventory of cron jobs and queues, see withInventory; this function stays ok while work is pending, for the urgent floor); --execute applies it,
 * armed with STARCI_DB_ARMED=1 unless the database is on the loopback (the local db service of `npm run db:push`). Already baseline + forward: `nothing to do`, no mutating call, ok.
 */
export async function migrateDatabase(ctx: VerbContext, decl: DatabaseDecl, options: { execute?: boolean; urlEnv?: string | undefined; target?: DbTarget; phase?: MigrationPhase } = {}): Promise<VerbResult> {
  const model = phaseModel(buildModel(ctx.cwd, decl), options.phase ?? 'all');
  const session: MigrationSession = { ctx, model, target: resolveTarget(ctx, decl, options) };
  requireMigratorLogin(session.target, decl.database);
  const remote = listRemote(session);
  // A database that holds app tables and no migration history was built by another tool (a restore, a TypeORM synchronize): migrate would replay the bootstrap and the baseline over them.
  if (remote.size === 0) {
    const tables = schemaTableCount(ctx, session.target, decl.database.schema);
    if (tables > 0) {
      const legacy = legacyRows(ctx, session.target);
      const why = legacy !== null && legacy.length > 0 ? `; the legacy ledger ${LEGACY_LEDGER} still holds ${legacy.length} row(s), which adopt moves into ${decl.database.ledger}` : '';
      throw refusal('DB_MIGRATE_NOT_ADOPTED', `the schema ${decl.database.schema} of database ${decl.database.name} already holds ${tables} table(s) and its migration ledger is empty or missing${why}; adopt it first: starci app db adopt --database ${decl.database.name} (with the --env or --db-url-env of this run), then with --execute`);
    }
  }
  const plan = planMigration(model, remote);
  if (plan.done) return { ok: true, lines: [`target         ${session.target.how}`, 'the history already is the baseline plus the forward migrations (held-back ones may or may not be applied). Nothing to do.'], data: dataOf(model, plan, remote, { executed: false }) };
  const lines = planLines(model, session, remote, plan);
  const red = [
    ...plan.missingFiles.map((version) => `no archived migration file for the restamped version ${version}`),
    ...plan.unexpected.map((version) => `recorded version ${version} is outside baseline + forward + held-back and no restamp or archive row explains it`),
  ];
  if (red.length > 0) return { ok: false, lines: [...lines, ...red.map((item) => `RED: ${item}`), 'nothing applied.'], data: dataOf(model, plan, remote, { red, unexpected: plan.unexpected, executed: false }) };
  if (plan.push.length > 0 && remote.size === 0) requireSharedObjects(ctx, session.target, decl.database, model.root);
  if (options.execute !== true) return { ok: true, lines: [...lines, `dry run: read-only (one history read); the final history would be ${plan.final} version(s). Nothing applied.`], data: dataOf(model, plan, remote, { executed: false }) };
  if (!isLoopback(session.target.url)) requireArmed(ctx);
  const pushed = applyPlan(session, plan);
  const final = listRemote(session);
  if (!planMigration(model, final).done) throw failure('DB_FINAL_MISMATCH', `the history is not baseline + forward migrations (${[...final].join(', ')})`);
  return { ok: true, lines: [...lines, `applied: ${pushed.length} forward migration(s); the history now holds ${final.size} version(s). Held back: ${model.held.join(', ') || 'nothing'}.`], data: dataOf(model, plan, remote, { executed: true, pushed, remoteCountAfter: final.size }) };
}

/**
 * The dry run of the verb, after its own plan: the read-only inventory of the active migrations of the database against its server (the ledger, pg_cron
 * jobs, pgmq queues), counts only. The cron jobs and queues belong to the physical database, so they are read over the migrations of every declared
 * database. The verdict keeps plan's exit codes: ok (exit 0) when the repository and the database agree, not ok (exit 1) when a migration is still to
 * apply or a cron job or queue differs, a refusal (exit 2) when the migrations or the inventory cannot be read. A result that is already red stays as it is.
 * The held-back migrations are not drift for the history (migrate's `done` judges it), so only the cron and queue counts add to a finished history.
 */
function withInventory(ctx: VerbContext, target: DbTarget, decl: DatabaseDecl, result: VerbResult): VerbResult {
  if (!result.ok) return result;
  let inventory: PlanInventory;
  try { inventory = planInventory(ctx.cwd, (sql) => queryRows(ctx, target, sql, { withhold: true }), decl.database, declaredScopes(ctx.cwd)); }
  catch (error) {
    // Plan's exit 2 covers every refusal and failure of the read: unreadable migrations, a psql failure, an inventory that cannot be read.
    if (error instanceof DbVerbError) throw refusal('DB_PLAN_REFUSED', error.message);
    if (error instanceof StackError) throw refusal(error.code, error.message.slice(error.code.length + 2));
    throw error;
  }
  const pending = result.data?.done !== true;
  const drift = pending || summaryDrifts(inventory.summaries.cron) || summaryDrifts(inventory.summaries.queues);
  const lines = [`read-only database plan: ${drift ? 'drift detected' : 'repo and database agree'}`, ...(Object.entries(inventory.summaries) as Array<[Kind, Summary]>).map(([kind, item]) => summaryLine(kind, item))];
  return { ok: !drift, lines: [...(result.lines ?? []), ...lines], data: { ...result.data, readOnly: true, drift, ...inventory.summaries } };
}

/** The flags of `starci app db migrate`; the parser refuses every other. */
export const SPEC: FlagSpec = { boolean: ['--execute', '--json'], value: ['--db-url-env', '--database', '--env'] };

/**
 * Entry of the verb: `starci app db migrate [--database <name>] [--env <dev env> | --db-url-env <NAME>] [--execute] [--json]`. One declared database with
 * `--database`, else every declared database in declaration order, each into its own ledger. `--env` reaches the database of that environment's local
 * stack (local-target.mts), where every declared database lives. Execute requires database arming. Without --execute it is the read-only plan:
 * exit 0 when the repository and the database agree, 1 on drift, 2 when refused.
 */
export function dbMigrateMain(argv: string[], io: VerbIo = {}): Promise<number> {
  return runVerb({
    label: 'starci app db migrate', name: 'db migrate', code: 'DB_USAGE', io, argv, spec: SPEC,
    run: async (ctx, flags, positional) => {
      if (positional.length) throw refusal('DB_USAGE', 'migrate takes flags only');
      if (flags.env !== undefined && flags['db-url-env'] !== undefined) throw refusal('DB_USAGE', '--env (the local stack of a dev environment) and --db-url-env (a database a variable names) are alternatives: give one');
      const execute = flags.execute === true;
      const named = flags.database as string | undefined;
      const declared = declaredScopes(ctx.cwd);
      const choice = chooseDatabase(declared, named ?? (declared.length === 1 ? undefined : '*'));
      let selected: DatabaseScope[] = declared;
      if (named !== undefined) {
        const one = chooseDatabase(declared, named);
        if (one.problem) throw refusal(one.problem.code, one.problem.message);
        selected = [one.database];
      } else if (declared.length === 0 && choice.problem) throw refusal(choice.problem.code, choice.problem.message);
      // `--env` without `--database` migrates the databases that unit holds (`database.holds`), never one another unit's database component holds.
      else if (flags.env !== undefined) selected = await localHeldScopes(ctx, flags.env as string);
      const results: VerbResult[] = [];
      for (const database of selected) {
        const decl = loadDatabase(ctx.cwd, database.name);
        // `--env` reaches the local stack as this database's own migrator.
        const local = flags.env === undefined ? undefined : await localDatabaseTarget(ctx, flags.env as string, database);
        const target = local ?? resolveTarget(ctx, decl, { urlEnv: flags['db-url-env'] as string | undefined });
        const result = await migrateDatabase(ctx, decl, { execute, target });
        results.push(execute ? result : withInventory(ctx, target, decl, result));
        // A red database stops the run: the next one is not touched while an earlier one needs the owner.
        if (!result.ok) break;
      }
      if (results.length === 1) return results[0] as VerbResult;
      return {
        ok: results.every((result) => result.ok),
        lines: results.flatMap((result, index) => [`== database ${selected[index]?.name} ==`, ...(result.lines ?? [])]),
        data: { databases: Object.fromEntries(results.map((result, index) => [selected[index]?.name, result.data ?? {}])) },
      };
    },
  });
}
