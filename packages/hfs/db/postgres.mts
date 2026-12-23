// postgres.mts - the one door of the `starci app db` verbs to a self-hosted PostgreSQL: psql and pg_dump through ctx.spawn (never a
// shell). The database is named by an environment variable holding a postgres connection URL (`--db-url-env <NAME>`, default
// DATABASE_URL); the password travels only in the child's PGPASSWORD, never in argv, a file, a line or an error. An in-container target
// (`inContainer`) runs the same tools inside the database's own container through docker exec, the password on stdin.
import fs from 'node:fs';
import path from 'node:path';
import { failure, refusal } from '../stack/errors.mjs';
import { firstLine, tool } from '../stack/context.mjs';
import { clientImageArgs } from './client-image.mjs';
import { LEDGER_SCHEMA } from '../runtime/scripts/hfs/databases.mjs';
import type { SpawnResult, VerbContext } from '../release/index.mjs';

/** The default environment variable that names the app's database. */
export const DEFAULT_DB_URL_ENV = 'DATABASE_URL';

const KEY = /^[A-Z][A-Z0-9_]*$/u;

const scrub = (text: unknown, secrets: readonly string[]): string => secrets.reduce((out, secret) => out.replaceAll(secret, '[value]'), String(text));

/** A database a verb reaches: its connection URL (password removed), the environment that carries the password, and the secrets to scrub from any text. */
export interface DbTarget {
  kind?: 'url';
  how: string;
  urlEnv?: string;
  url: string;
  env: Record<string, string>;
  secrets: string[];
  container?: string;
  /** In-container only: the container holds its own credentials (its POSTGRES_PASSWORD_FILE), so no password travels from this machine. */
  own?: boolean;
  /** In-container only: how a command runs inside it when `docker exec` does not reach it (a pod of a k3s environment: `kubectl exec` over SSH). */
  exec?: ContainerExec;
}

/** Runs one argv inside a container, its input on stdin. */
export type ContainerExec = (argv: readonly string[], input?: string) => SpawnResult;

/** { url, password } of a postgres connection URL with the password removed, or null when `value` is not one. */
export function parseConnection(value: string): { url: string; password: string } | null {
  try {
    const url = new URL(value);
    if (!/^postgres(?:ql)?:$/u.test(url.protocol)) return null;
    const password = decodeURIComponent(url.password);
    url.password = '';
    return { url: url.toString(), password };
  } catch { return null; }
}

/** The database `name` (an UPPER_CASE environment variable, default DATABASE_URL) names: { how, url, env, secrets }. */
export function dbTarget(ctx: VerbContext, name = DEFAULT_DB_URL_ENV): DbTarget & { kind: 'url'; urlEnv: string } {
  if (!KEY.test(name)) throw refusal('DB_USAGE', '--db-url-env must name an UPPER_CASE environment variable');
  const value = ctx.env[name];
  if (typeof value !== 'string' || value === '') throw refusal('DB_URL_ENV_MISSING', `${name} is not set`);
  const parsed = parseConnection(value);
  if (!parsed) throw refusal('DB_URL_INVALID', `${name} is not a postgres connection URL`);
  const target: DbTarget & { kind: 'url'; urlEnv: string } = { kind: 'url', how: `connection string from ${name}`, urlEnv: name, url: parsed.url, env: parsed.password ? { PGPASSWORD: parsed.password } : {}, secrets: [value, parsed.password].filter(Boolean) };
  // A dev environment's database runs in its own container (starci app stack up): STARCI_DB_CONTAINER runs the client tools inside it, so the host needs no PostgreSQL client.
  const container = ctx.env.STARCI_DB_CONTAINER;
  if (!container) return target;
  const inside = inContainer(target, container);
  const url = new URL(inside.url);
  url.port = '5432';
  return { ...target, ...inside, kind: 'url', urlEnv: name, url: url.toString() };
}

/** Where a `-f` file of an in-container target is copied before the client reads it. */
const CONTAINER_DIR = '/tmp/starci-db';
/** The shell an in-container client runs under: the password comes in on stdin into PGPASSWORD, then the tool runs with its arguments. */
const STDIN_PASSWORD = 'IFS= read -r PGPASSWORD; export PGPASSWORD; exec "$@"';

/**
 * `target` reached inside the running container `container` (`docker exec` through this invocation's daemon), for a database only the stack's
 * network reaches (the first start of a self-hosted database, `stack deploy --urgent --first-start`): the image's own client tools run there
 * against the URL's database on 127.0.0.1, a `-f` file is copied in first, and the password travels on the exec's stdin, never in argv, a file
 * or an environment of this machine.
 */
export function inContainer(target: DbTarget, container: string): DbTarget & { container: string } {
  const url = new URL(target.url);
  url.hostname = '127.0.0.1';
  return { ...target, how: `${target.how}, inside container ${container.slice(0, 12)}`, url: url.toString(), container };
}

/** The shell an own-credentials client runs under: the password is read from the container's own secret file (the postgres image's POSTGRES_PASSWORD_FILE), so nothing about it crosses to the machine that runs docker. */
export const OWN_PASSWORD_SHELL = 'if [ -n "${POSTGRES_PASSWORD_FILE:-}" ] && [ -r "$POSTGRES_PASSWORD_FILE" ]; then PGPASSWORD=$(cat "$POSTGRES_PASSWORD_FILE"); export PGPASSWORD; fi; exec "$@"';
/** The role and database names a container is allowed to answer with (they reach a connection URL and a remote script). */
export const DB_IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/u;
/** What the container is asked: its role and database, one per line. */
const IDENTITY_SCRIPT = 'printf "%s\\n%s\\n" "${POSTGRES_USER:-postgres}" "${POSTGRES_DB:-${POSTGRES_USER:-postgres}}"';

/**
 * The role and database of the running container `container`: the ones the image was started with (POSTGRES_USER, default postgres;
 * POSTGRES_DB, default the role). Names only, never a secret.
 */
export function containerIdentity(ctx: VerbContext, container: string): { role: string; database: string } {
  return identityFrom(tool(ctx, 'docker', ['exec', container, 'sh', '-c', IDENTITY_SCRIPT]), container.slice(0, 12));
}

/** The role and database a container answered to IDENTITY_SCRIPT, `short` naming it in a refusal. */
function identityFrom(run: SpawnResult, short: string): { role: string; database: string } {
  if (run.error || run.status !== 0) throw failure('DB_CLI_FAILED', `cannot read the role and database of container ${short}: ${firstLine(run.stderr)}`);
  const [role, database] = String(run.stdout ?? '').split(/\r?\n/u);
  if (!role || !database || !DB_IDENT.test(role) || !DB_IDENT.test(database)) throw failure('DB_CLI_FAILED', `container ${short} names a role or database that is not a plain identifier`);
  return { role, database };
}

/**
 * The database of the running container `container` reached with the credentials that container holds: its own role and database on its own
 * loopback, the password read inside the container from its POSTGRES_PASSWORD_FILE. A CI job that reaches the Docker daemon holds no database
 * URL and no password: the deploy's migrate, emptiness proof and first start go through this target.
 */
export function ownContainerTarget(ctx: VerbContext, container: string): DbTarget & { container: string; own: true } {
  const { role, database } = containerIdentity(ctx, container);
  return { kind: 'url', how: `the database credentials held inside container ${container.slice(0, 12)}`, url: `postgresql://${role}@127.0.0.1:5432/${database}`, env: {}, secrets: [], container, own: true };
}

/** ownContainerTarget of a database `docker exec` does not reach: `exec` runs inside the pod `name` (k3s-seed.mts), and everything else is the same. */
export function ownExecTarget(name: string, exec: ContainerExec): DbTarget & { container: string; own: true; exec: ContainerExec } {
  const { role, database } = identityFrom(exec(['sh', '-c', IDENTITY_SCRIPT]), name);
  return { kind: 'url', how: `the database credentials held inside ${name}`, url: `postgresql://${role}@127.0.0.1:5432/${database}`, env: {}, secrets: [], container: name, own: true, exec };
}

/**
 * `target` connected as another role of the same database (the migrator of a database, db-roles.mts), the rest of it unchanged. An own-credentials target reaches
 * the database over the container's own loopback, where the server trusts the connection, so the role needs no password from this machine; the password the
 * container holds is the superuser's and is never offered to it. Deploys migrate through this, never as the container's POSTGRES_USER, which is for the
 * bootstrap of the roles and the backup.
 */
export function withLogin<T extends DbTarget>(target: T, role: string): T {
  if (!DB_IDENT.test(role)) throw refusal('DB_USAGE', `${JSON.stringify(role)} is not a plain role name`);
  const url = new URL(target.url);
  url.username = role;
  url.password = '';
  return { ...target, how: `${target.how}, as ${role}`, url: url.toString() };
}

/** Runs `command` of an in-container target: copies each `-f` file in, then execs the tool through the password shell. */
function containerRun(ctx: VerbContext, target: DbTarget & { container: string }, command: string, args: readonly string[]): SpawnResult {
  const short = target.container.slice(0, 12);
  const step = (what: string, run: SpawnResult): void => {
    if (run.error || run.status !== 0) throw failure('DB_CLI_FAILED', `${what} in container ${short} failed: ${scrub(firstLine(run.stderr), target.secrets)}`);
  };
  const { exec } = target;
  step('mkdir', exec ? exec(['mkdir', '-p', CONTAINER_DIR]) : tool(ctx, 'docker', ['exec', target.container, 'mkdir', '-p', CONTAINER_DIR]));
  const inside = args.map((arg, index) => {
    if (args[index - 1] !== '-f') return arg;
    const copied = `${CONTAINER_DIR}/${index}-${path.basename(arg)}`;
    step(`${exec ? 'the copy' : 'docker cp'} of ${path.basename(arg)}`, exec ? exec(['sh', '-c', 'cat > "$1"', 'sh', copied], fs.readFileSync(arg, 'utf8')) : tool(ctx, 'docker', ['cp', arg, `${target.container}:${copied}`]));
    return copied;
  });
  if (exec) return target.own ? exec(['sh', '-c', OWN_PASSWORD_SHELL, 'sh', command, ...inside]) : exec(['sh', '-c', STDIN_PASSWORD, 'sh', command, ...inside], `${target.env.PGPASSWORD ?? ''}\n`);
  if (target.own) return tool(ctx, 'docker', ['exec', target.container, 'sh', '-c', OWN_PASSWORD_SHELL, 'sh', command, ...inside]);
  return tool(ctx, 'docker', ['exec', '-i', target.container, 'sh', '-c', STDIN_PASSWORD, 'sh', command, ...inside], { input: `${target.env.PGPASSWORD ?? ''}\n` });
}

/** True when the host has no such executable (the spawn failed before the tool ran). */
const missingOnHost = (run: SpawnResult): boolean => Boolean(run.error) && (run.error as NodeJS.ErrnoException).code === 'ENOENT';

/**
 * `command` of the pinned postgres image (client-image.mts) against a URL target, for a host without the tool: a one-shot container with the
 * connection passed in, the password only in the environment of the docker process. Docker missing is the refusal DB_CLI_MISSING.
 */
function imageRun(ctx: VerbContext, target: DbTarget, command: string, args: readonly string[]): SpawnResult {
  return tool(ctx, 'docker', clientImageArgs(command, args, [target.url]), { cwd: ctx.cwd, env: { ...ctx.env, ...target.env } });
}

/** A line that opens an error report of a PostgreSQL client: `ERROR:  ...` (psql prefixes it `psql:<file>:<line>: ` for a script), `FATAL:  ...` or `psql: error: ...`. */
const ERROR_LINE = /^(?:psql:[^\s:]+:\d+: |psql: )?(?:ERROR|FATAL|PANIC|error):/u;
/** The lines that belong to the error above them: DETAIL, HINT, LINE n (the statement text), CONTEXT, QUERY, STATEMENT, and the indented caret line. */
const ERROR_CONTINUATION = /^(?:DETAIL|HINT|LINE \d+|CONTEXT|QUERY|STATEMENT|LOCATION):/u;

/**
 * What a failed PostgreSQL client says, as one line: every `ERROR:` (or FATAL) line with the DETAIL, HINT and LINE lines that follow it, NOTICE and
 * WARNING lines dropped (a harmless `NOTICE: schema ... already exists, skipping` comes first and used to hide the real error). A stderr with no error
 * line (the tool died before PostgreSQL answered) falls back to its first line that is not a NOTICE or WARNING, else its first line.
 */
export function pgErrorSummary(stderr: string | undefined | null): string {
  const lines = String(stderr ?? '').split(/\r?\n/u).map((line) => line.trimEnd());
  const kept: string[] = [];
  let inside = false;
  for (const line of lines) {
    if (ERROR_LINE.test(line)) { inside = true; kept.push(line.trim()); continue; }
    if (inside && (ERROR_CONTINUATION.test(line.trim()) || /^\s/u.test(line))) { if (line.trim() !== '' && !/^\s*\^\s*$/u.test(line)) kept.push(line.trim()); continue; }
    inside = false;
  }
  if (kept.length > 0) return kept.join(' | ');
  const quiet = lines.filter((line) => line.trim() !== '' && !/^(?:psql:[^\s:]+:\d+: )?(?:NOTICE|WARNING|INFO|DEBUG\d?|LOG):/u.test(line));
  return firstLine(quiet.join('\n') || String(stderr ?? ''));
}

/** Runs a PostgreSQL client tool against `target`; a failure names the ERROR lines of stderr (pgErrorSummary) with every secret scrubbed (or withholds it). */
export function pgTool(ctx: VerbContext, target: DbTarget, command: string, args: readonly string[], { withhold = false, code = 'DB_CLI_FAILED' }: { withhold?: boolean; code?: string } = {}): { stdout: string; text: string } {
  // The host's own binary first; with none on the host the pinned postgres image runs it (docker run --rm), so a machine without PostgreSQL tools reaches any database it can connect to.
  let run = target.container ? containerRun(ctx, target as DbTarget & { container: string }, command, args) : tool(ctx, command, args, { cwd: ctx.cwd, env: { ...ctx.env, ...target.env } });
  if (!target.container && missingOnHost(run)) {
    run = imageRun(ctx, target, command, args);
    if (run.error) throw failure('DB_CLI_MISSING', `cannot run ${command}: the host has no PostgreSQL client tools and docker cannot run the pinned postgres image (install the client tools or start Docker)`);
  }
  if (run.error) throw failure('DB_CLI_MISSING', target.container ? `cannot run docker exec ${command} in container ${target.container.slice(0, 12)}` : `cannot run ${command}; install the PostgreSQL client tools (psql, pg_dump)`);
  if (run.status !== 0) throw failure(code, withhold ? `${command} failed; output withheld` : `${command} failed: ${scrub(pgErrorSummary(run.stderr), target.secrets)}`);
  return { stdout: run.stdout ?? '', text: `${run.stdout ?? ''}${run.stderr ?? ''}` };
}

const PSQL = ['-X', '-q', '-v', 'ON_ERROR_STOP=1'];

/** Runs SQL statements (`-c`) and files (`-f`) in ONE transaction: each step is { sql } or { file }. */
export function psqlTransaction(ctx: VerbContext, target: DbTarget, steps: readonly ({ sql: string; file?: undefined } | { file: string; sql?: undefined })[], options: { withhold?: boolean; code?: string } = {}): { stdout: string; text: string } {
  const args = [...PSQL, '-1', '-d', target.url, ...steps.flatMap((step) => (step.file !== undefined ? ['-f', step.file] : ['-c', step.sql as string]))];
  return pgTool(ctx, target, 'psql', args, options);
}

/** The rows of one read-only query as plain objects (json_agg on the server, so no psql formatting is parsed). */
export function queryRows(ctx: VerbContext, target: DbTarget, sql: string, options: { withhold?: boolean; code?: string } = {}): Record<string, any>[] { // reason: rows are JSON that psql printed; each caller reads the columns it selected
  const wrapped = `select coalesce(json_agg(row_to_json(q)), '[]'::json) from (${sql.replace(/;\s*$/u, '')}) q`;
  const { stdout } = pgTool(ctx, target, 'psql', [...PSQL, '-A', '-t', '-d', target.url, '-c', wrapped], options);
  let rows: any; // reason: JSON parsed from psql output, validated as an array of plain objects below
  try { rows = JSON.parse(stdout.trim() || '[]'); } catch { throw failure('DB_QUERY_UNREADABLE', 'the database answered rows psql could not print as JSON; output withheld'); }
  if (!Array.isArray(rows) || rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) throw failure('DB_QUERY_UNREADABLE', 'the database answer is not a rows array');
  return rows;
}

/** A SQL identifier, quoted. */
export const quoteIdent = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/** A SQL string literal of `value`. */
export const literal = (value: unknown): string => `'${String(value).replaceAll("'", "''")}'`;

/** The versions the ledger of one database records (`starci_migrations."<name>"`, databases.mts); an absent table is an empty history (a database `migrate` has never touched). */
export function historyVersions(ctx: VerbContext, target: DbTarget, ledger: string): Set<string> {
  const [presence] = queryRows(ctx, target, `select pg_catalog.to_regclass(${literal(ledger)}) is not null as present`);
  if (presence?.present !== true) return new Set();
  return new Set(queryRows(ctx, target, `select version from ${ledger} order by version`).map((row) => String(row.version)));
}

/** The schemas the platform owns in an app database (the bootstrap's `auth`, `storage`, `extensions` and the migration ledgers): never an app's own tables. */
export const PLATFORM_SCHEMAS: readonly string[] = ['auth', 'storage', 'extensions', LEDGER_SCHEMA];

/** The count of the tables an app's own schemas hold (every schema but the platform's, `pg_*` and `information_schema`). */
export const APP_TABLES_SQL = `select count(*)::int as count from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and n.nspname !~ '^pg_' and n.nspname <> 'information_schema' and n.nspname <> all (array[${PLATFORM_SCHEMAS.map((schema) => `'${schema}'`).join(', ')}])`;

/** How many tables the app's schemas hold in `target`. */
export function appTableCount(ctx: VerbContext, target: DbTarget): number {
  const [row] = queryRows(ctx, target, APP_TABLES_SQL, { withhold: true });
  return Number(row?.count ?? 0);
}

/** The tables that exist in one schema of `target`: what decides whether a database's own schema already holds a schema a migrate would replay over. */
export function schemaTableCount(ctx: VerbContext, target: DbTarget, schema: string): number {
  const [row] = queryRows(ctx, target, `select count(*)::int as count from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and n.nspname = ${literal(schema)}`, { withhold: true });
  return Number(row?.count ?? 0);
}

/** The statement that creates the ledger of one database when it is absent (columns: version, statements, name). */
export const historyDdl = (ledger: string): string => `create schema if not exists ${LEDGER_SCHEMA}; create table if not exists ${ledger} (version text primary key, statements text[], name text)`;

/** Records `version` (named `name`) as applied in `ledger`. */
export const markApplied = (ledger: string, version: string, name: string): string => `insert into ${ledger} (version, name) values (${literal(version)}, ${literal(name)}) on conflict (version) do update set name = excluded.name`;

/** Removes `version` from `ledger`. */
export const markReverted = (ledger: string, version: string): string => `delete from ${ledger} where version = ${literal(version)}`;
