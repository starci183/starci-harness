// dump-encrypted.mts - `starci app db dump --passphrase-env <NAME>`: the same full backup as the age dump, in one file a passphrase opens (dump-file.mts), written
// from inside the migrate image (psql, pg_dump and node; no age binary, no recipient file). One pg_dump per PHYSICAL database (selectTargets), each with its
// declared names, its schemas and the row counts `db restore` verifies after it ran. Owners and privileges stay in the SQL, roles are not dumped: a restore
// goes back into the cluster that holds them. The passphrase is read from the environment variable the flag names and never reaches a child process, a line,
// an error or a receipt.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { VerbContext, VerbResult } from '../release/index.mjs';
import { failure, refusal } from '../stack/errors.mjs';
import type { BackupSession } from './backup-receipt.mjs';
import { RECEIPT_SCHEMA, outsideRepository, queryRows, runPgTool, sha256 } from './backup-receipt.mjs';
import { passphraseFrom, writeEncrypted } from './dump-file.mjs';
import { inspect, resultLine, selectTargets } from './targets.mjs';

/** The schema name of the manifest inside an encrypted dump. */
export const MANIFEST_SCHEMA = 'starci/db-dump@1';
/** The file extension of an encrypted dump. */
export const DUMP_EXTENSION = '.starcidb';

/** The rows of one table at dump time. */
export interface TableCount { schema: string; table: string; count: string }
/** One physical database inside the dump: its SQL file, the declared names it holds and what to verify after a restore. */
export interface ManifestDatabase { file: string; sha256: string; bytes: number; names: string[]; database: string; schemas: string[]; tables: TableCount[] }
/** The manifest.json of an encrypted dump. */
export interface Manifest { schema: typeof MANIFEST_SCHEMA; at: string; project: string; serverVersion: string; schemaOnly: boolean; databases: ManifestDatabase[] }

/** The environment without `name`: the passphrase travels to no child process. */
export function withoutVariable(ctx: VerbContext, name: string): VerbContext {
  const env = { ...ctx.env };
  delete env[name];
  return Object.create(ctx, { env: { value: env } }) as VerbContext;
}

const SCHEMAS_SQL = "select nspname as schema from pg_catalog.pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema' order by nspname";

/** The schemas of the database the session reaches that an app can own: every one but the catalogs. */
export const schemasOf = (session: BackupSession): string[] => queryRows(session, SCHEMAS_SQL).map((row) => String(row.schema));

/**
 * The row count of every ordinary and partitioned table an extension does not own, in ONE query (a table of an extension may be absent from its dump, so its
 * count proves nothing). Counting runs on the server through query_to_xml, so a database of hundreds of tables is one round trip.
 */
export function tableCounts(session: BackupSession): TableCount[] {
  const rows = queryRows(session, `select n.nspname as schema_name, c.relname as table_name,
      (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text as count
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
      and not exists (select 1 from pg_catalog.pg_depend d where d.classid = 'pg_catalog.pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
    order by n.nspname, c.relname`);
  return rows.map((row) => {
    if (typeof row.schema_name !== 'string' || typeof row.table_name !== 'string' || !/^\d+$/u.test(String(row.count))) throw failure('DB_BACKUP_QUERY_FAILED', 'invalid rowcount');
    return { schema: row.schema_name, table: row.table_name, count: String(row.count) };
  });
}

/** Writes the encrypted dump and its receipt; plaintext lives only in a scratch directory that is removed whatever happens. */
export function dumpEncrypted(ctx: VerbContext, options: { passphraseEnv: string | undefined; out: string | undefined; database?: string | undefined; urlEnv?: string | undefined; schemaOnly?: boolean | undefined }): VerbResult {
  if (!options.out) throw refusal('DB_USAGE', '--out is required');
  const passphrase = passphraseFrom(ctx.env, options.passphraseEnv);
  const child = withoutVariable(ctx, options.passphraseEnv as string);
  const out = outsideRepository(ctx.cwd, path.resolve(ctx.cwd, options.out));
  const targets = selectTargets(child, options);
  const at = new Date(ctx.now()).toISOString();
  const project = path.basename(ctx.cwd).replace(/[^A-Za-z0-9_-]/gu, '-') || 'database';
  const name = `${project}-${at.replace(/[-:.]/gu, '')}`;
  fs.mkdirSync(out, { recursive: true, mode: 0o700 });
  const archive = path.join(out, `${name}${DUMP_EXTENSION}`);
  const receiptPath = path.join(out, `${name}.receipt.json`);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-dbdump-'));
  let complete = false;
  try {
    let serverVersion = '';
    const databases: ManifestDatabase[] = targets.map(({ names, target }, index) => {
      const session: BackupSession = { ctx: child, target, project };
      const identity = inspect(child, target);
      serverVersion = identity.version;
      const file = `db${index}.sql`;
      runPgTool(session, 'pg_dump', ['--no-subscriptions', ...(options.schemaOnly === true ? ['--schema-only'] : []), '--file', path.join(scratch, file), '--dbname', target.url]);
      return { file, sha256: sha256(path.join(scratch, file)), bytes: fs.statSync(path.join(scratch, file)).size, names, database: identity.database, schemas: schemasOf(session), tables: tableCounts(session) };
    });
    const manifest: Manifest = { schema: MANIFEST_SCHEMA, at, project, serverVersion, schemaOnly: options.schemaOnly === true, databases };
    fs.writeFileSync(path.join(scratch, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
    const bytes = writeEncrypted(archive, passphrase, [{ name: 'manifest.json', file: path.join(scratch, 'manifest.json') }, ...databases.map((database) => ({ name: database.file, file: path.join(scratch, database.file) }))]);
    const summary = databases.map((database) => ({ names: database.names, database: database.database, schemas: database.schemas.length, tables: database.tables.length, rows: database.tables.reduce((sum, table) => sum + BigInt(table.count), 0n).toString() }));
    const receipt = { schema: RECEIPT_SCHEMA, project, target: 'passphrase', at, file: path.basename(archive), bytes, sha256: sha256(archive), schemaOnly: manifest.schemaOnly, databases: summary };
    fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, { mode: 0o600 });
    complete = true;
    const data = { file: archive, receipt: receiptPath, bytes, sha256: receipt.sha256, schemaOnly: manifest.schemaOnly, databases: summary };
    return { ok: true, lines: [`dump ${archive}`, `${bytes} bytes, sha256 ${receipt.sha256}`, ...summary.map((item) => `${item.names.join(', ') || item.database}  ${item.database}  ${item.tables} tables, ${item.rows} rows`), 'encrypted with the passphrase of the environment variable; db restore reads it back', resultLine({ verb: 'db dump', ok: true, ...data })], data };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
    if (!complete) { fs.rmSync(archive, { force: true }); fs.rmSync(receiptPath, { force: true }); }
  }
}
