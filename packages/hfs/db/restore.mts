// restore.mts - `starci app db restore <file>`: puts back the databases of a dump `starci app db dump --passphrase-env` made, from inside the migrate image.
// Safe by default, in this order: the dump is decrypted and every part verified (a wrong passphrase, a damaged or truncated file is a refusal before any
// database is touched); each target must be the database the dump came from (same declared names, same PostgreSQL database name) and must be EMPTY (no
// object in any schema but an empty `public`); then, with --execute, each database is restored in ONE transaction (`psql -1`, ON_ERROR_STOP), so a failure
// leaves it as it was; the row count of every table is checked against the dump. `--replace` accepts a target that is not empty or not the one the dump came
// from: inside the same transaction it first drops every schema of the database (the ones the dump holds and the ones a newer version added), its
// publications and event triggers, then loads the dump. Without --execute nothing is changed: the verb says what it would do. Several physical databases are
// restored one transaction each, after every one has been checked.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FlagSpec, VerbContext, VerbIo, VerbResult } from '../release/index.mjs';
import { runVerb } from '../release/index.mjs';
import { StackError, failure, refusal } from '../stack/errors.mjs';
import type { BackupSession } from './backup-receipt.mjs';
import { queryRows as sessionRows, sha256 } from './backup-receipt.mjs';
import { isEncryptedDump, passphraseFrom, readEncrypted } from './dump-file.mjs';
import { MANIFEST_SCHEMA, tableCounts, withoutVariable } from './dump-encrypted.mjs';
import type { Manifest, ManifestDatabase } from './dump-encrypted.mjs';
import { isLoopback, requireArmed } from './migrate.mjs';
import { psqlTransaction, quoteIdent } from './postgres.mjs';
import { resultLine, selectTargets, withFailureResult } from './targets.mjs';
import type { PhysicalTarget } from './targets.mjs';

/** The flags of `starci app db restore`; the parser refuses every other. */
export const SPEC: FlagSpec = { boolean: ['--execute', '--replace', '--json'], value: ['--passphrase-env', '--db-url-env', '--database'] };

/** What a target holds now: its PostgreSQL database, the objects and schemas an app owns, and what a replace has to remove. */
interface Held { database: string; objects: number; schemas: string[]; publications: string[]; eventTriggers: string[] }

const HELD_SQL = `select current_database() as database,
  (select count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname !~ '^pg_' and n.nspname <> 'information_schema' and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
      and not exists (select 1 from pg_catalog.pg_depend d where d.classid = 'pg_catalog.pg_class'::regclass and d.objid = c.oid and d.deptype = 'e'))::int as objects,
  (select coalesce(json_agg(nspname order by nspname), '[]'::json) from pg_catalog.pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema') as schemas,
  (select coalesce(json_agg(pubname order by pubname), '[]'::json) from pg_catalog.pg_publication) as publications,
  (select coalesce(json_agg(evtname order by evtname), '[]'::json) from pg_catalog.pg_event_trigger) as event_triggers`;

function held(session: BackupSession): Held {
  const [row] = sessionRows(session, HELD_SQL);
  if (!row || typeof row.database !== 'string') throw failure('DB_BACKUP_QUERY_FAILED', 'the database did not describe itself');
  const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
  return { database: row.database, objects: Number(row.objects), schemas: list(row.schemas), publications: list(row.publications), eventTriggers: list(row.event_triggers) };
}

/** True for a database with nothing of an app in it: no relation anywhere and no schema but an empty `public`. */
const isEmpty = (state: Held): boolean => state.objects === 0 && state.schemas.every((schema) => schema === 'public');

/** The SQL that clears `state` of everything a restore will recreate: publications and event triggers, then every schema (public is emptied and kept). */
export function clearSql(state: Held): string {
  const drops = [
    ...state.publications.map((name) => `drop publication if exists ${quoteIdent(name)};`),
    ...state.eventTriggers.map((name) => `drop event trigger if exists ${quoteIdent(name)};`),
    ...state.schemas.filter((schema) => schema !== 'public').map((schema) => `drop schema if exists ${quoteIdent(schema)} cascade;`),
    ...(state.schemas.includes('public') ? ['drop schema public cascade;', 'create schema public;', 'grant usage on schema public to public;'] : []),
  ];
  return `${drops.join('\n')}\n`;
}

/** What `db restore` answers per database. */
interface Outcome { names: string[]; database: string; tables: number; rows: string; replaced: boolean }

function readManifest(directory: string, names: readonly string[]): Manifest {
  let manifest: Manifest;
  try { manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8')) as Manifest; } catch { throw failure('DB_DUMP_CORRUPT', 'the dump holds no readable manifest'); }
  if (manifest.schema !== MANIFEST_SCHEMA || !Array.isArray(manifest.databases) || manifest.databases.length === 0) throw refusal('DB_DUMP_FORMAT', `the dump is not ${MANIFEST_SCHEMA}`);
  for (const database of manifest.databases) {
    if (!names.includes(database.file) || path.basename(database.file) !== database.file) throw failure('DB_DUMP_CORRUPT', `the manifest names ${String(database.file)}, which the dump does not hold`);
    if (sha256(path.join(directory, database.file)) !== database.sha256) throw failure('DB_DUMP_CORRUPT', `${database.file} does not match the hash the manifest recorded`);
  }
  return manifest;
}

/** Pairs each dumped database with the target that has the same declared names; `replace` falls back to the same position when the names differ. */
function pair(wanted: readonly ManifestDatabase[], targets: readonly PhysicalTarget[], replace: boolean): { entry: ManifestDatabase; target: PhysicalTarget; renamed: boolean }[] {
  const keyOf = (names: readonly string[]): string => [...names].sort().join(',');
  const paired = wanted.map((entry, index) => {
    const same = targets.find((target) => keyOf(target.names) === keyOf(entry.names));
    if (same) return { entry, target: same, renamed: false };
    const byPosition = replace && targets.length === wanted.length ? targets[index] : undefined;
    if (!byPosition) throw refusal('DB_RESTORE_WRONG_TARGET', `the dump holds the database(s) [${entry.names.join(', ') || entry.database}] and this app has no target of those names${replace ? ' (and a different count of databases)' : ' (--replace pairs them by position when the counts agree)'}`);
    return { entry, target: byPosition, renamed: true };
  });
  if (new Set(paired.map((item) => item.target)).size !== paired.length) throw refusal('DB_RESTORE_WRONG_TARGET', 'two dumped databases map to one target');
  return paired;
}

/**
 * Decrypts and checks `file`, then (with `execute`) restores it. Refusals: DB_DUMP_FORMAT / DB_PASSPHRASE_WRONG (exit 2), DB_RESTORE_WRONG_TARGET and
 * DB_RESTORE_NOT_EMPTY (exit 2, lifted by `replace`), DB_NOT_ARMED (3); failures: DB_DUMP_CORRUPT, DB_RESTORE_FAILED (rolled back), DB_RESTORE_VERIFY (exit 1).
 */
export function restoreDump(ctx: VerbContext, options: { file: string | undefined; passphraseEnv: string | undefined; database?: string | undefined; urlEnv?: string | undefined; execute?: boolean; replace?: boolean }): VerbResult {
  if (!options.file) throw refusal('DB_USAGE', 'restore takes the dump file: starci app db restore <file> --passphrase-env <NAME>');
  const file = path.resolve(ctx.cwd, options.file);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw refusal('DB_DUMP_MISSING', `${options.file} is not a file`);
  if (!isEncryptedDump(file)) throw refusal('DB_DUMP_FORMAT', 'the file is not an encrypted dump of starci app db dump --passphrase-env');
  const passphrase = passphraseFrom(ctx.env, options.passphraseEnv);
  const child = withoutVariable(ctx, options.passphraseEnv as string);
  const replace = options.replace === true;
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-dbrestore-'));
  try {
    const manifest = readManifest(scratch, readEncrypted(file, passphrase, scratch));
    const wanted = options.database === undefined ? manifest.databases : manifest.databases.filter((entry) => entry.names.includes(options.database as string));
    if (wanted.length === 0) throw refusal('DB_DATABASE_UNKNOWN', `the dump holds no database called ${String(options.database)}`);
    const pairs = pair(wanted, selectTargets(child, { database: options.database, urlEnv: options.urlEnv }), replace);
    const states = pairs.map(({ entry, target, renamed }) => {
      const session: BackupSession = { ctx: child, target: target.target, project: manifest.project };
      const state = held(session);
      return { entry, target, session, state, wrongTarget: renamed || state.database !== entry.database };
    });
    const wrong = states.filter((item) => item.wrongTarget);
    const full = states.filter((item) => !isEmpty(item.state));
    if (!replace && wrong.length > 0) throw refusal('DB_RESTORE_WRONG_TARGET', `the dump of ${wrong[0]?.entry.database} would go into ${wrong[0]?.state.database}, which is not the database it came from; --replace overrides`);
    if (!replace && full.length > 0) throw refusal('DB_RESTORE_NOT_EMPTY', `${full[0]?.state.database} holds ${full[0]?.state.objects} object(s) in ${full[0]?.state.schemas.length} schema(s): a restore needs an empty database; --replace drops them inside the restore transaction`);
    const plan = states.map((item) => ({ ...item, replaces: !isEmpty(item.state) }));
    const outcomes: Outcome[] = plan.map(({ entry, replaces }) => ({ names: entry.names, database: entry.database, tables: entry.tables.length, rows: entry.tables.reduce((sum, table) => sum + BigInt(table.count), 0n).toString(), replaced: replaces }));
    const lines = outcomes.map((item) => `${item.names.join(', ') || item.database}  ${item.database}  ${item.tables} tables, ${item.rows} rows${item.replaced ? '  (replaces what is there)' : ''}`);
    if (options.execute !== true) {
      const data = { executed: false, replace, databases: outcomes };
      return { ok: true, lines: [...lines, 'dry run: the dump opened, its hashes match and the targets accept it. Nothing changed; --execute restores.', resultLine({ verb: 'db restore', ok: true, ...data })], data };
    }
    if (plan.some((item) => !isLoopback(item.target.target.url))) requireArmed(ctx);
    plan.forEach(({ entry, session, state, replaces }, index) => {
      const steps: ({ sql: string; file?: undefined } | { file: string; sql?: undefined })[] = [];
      if (replaces) { fs.writeFileSync(path.join(scratch, `clear${index}.sql`), clearSql(state), { mode: 0o600 }); steps.push({ file: path.join(scratch, `clear${index}.sql`) }); }
      steps.push({ file: path.join(scratch, entry.file) });
      try { psqlTransaction(child, session.target, steps, { withhold: true, code: 'DB_RESTORE_FAILED' }); }
      catch (error) {
        if (error instanceof StackError && error.code === 'DB_CLI_MISSING') throw error;
        throw failure('DB_RESTORE_FAILED', `${entry.database} was not restored and is as it was (one transaction rolled back; output withheld)${index > 0 ? `; the ${index} database(s) restored before it stay restored` : ''}`);
      }
    });
    if (!manifest.schemaOnly) {
      for (const { entry, session } of plan) {
        const now = new Map(tableCounts(session).map((table) => [`${table.schema}.${table.table}`, table.count]));
        const off = entry.tables.filter((table) => now.get(`${table.schema}.${table.table}`) !== table.count);
        if (off.length > 0) throw failure('DB_RESTORE_VERIFY', `${entry.database}: ${off.length} table(s) hold other row counts than the dump recorded (first: ${off[0]?.schema}.${off[0]?.table}); the restore is committed`);
      }
    }
    const data = { executed: true, replace, verified: !manifest.schemaOnly, databases: outcomes };
    return { ok: true, lines: [...lines, `restored ${outcomes.length} database(s), each in one transaction${manifest.schemaOnly ? '' : '; every table row count matches the dump'}.`, resultLine({ verb: 'db restore', ok: true, ...data })], data };
  } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
}

export function dbRestoreMain(argv: string[], io: VerbIo = {}): Promise<number> {
  return runVerb({ label: 'starci app db restore', name: 'db restore', code: 'DB_USAGE', io, argv, spec: SPEC,
    run: (ctx, flags, positional) => withFailureResult(ctx, 'db restore', flags.json === true, () => {
      if (positional.length > 1) throw refusal('DB_USAGE', 'restore takes one dump file');
      return restoreDump(ctx, { file: positional[0], passphraseEnv: flags['passphrase-env'] as string | undefined, database: flags.database as string | undefined, urlEnv: flags['db-url-env'] as string | undefined, execute: flags.execute === true, replace: flags.replace === true });
    }) });
}
