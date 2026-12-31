// bootstrap.mts - `starci app db bootstrap`: the superuser step of an external or helm-deployed PostgreSQL, the one verb a chart's bootstrap Job calls with the
// migrate image instead of hand-written role SQL. As the superuser `--db-url-env` names it runs, idempotently and in one pass:
//   1. the roles bootstrap (db/roles-sql.mts rolesBootstrapSql) of every SELECTED database: its four roles, its schema, its grants;
//   2. the shared objects (sharedBootstrapSql): the extensions the selected databases declare (`databases.<name>.extensions`, created in schema `extensions`, since only a
//      superuser may create a non-trusted one) and those of `db/bootstrap.sql` (auth, storage), owned by one shared role every selected owner is a member of;
//   4. last, the grants between databases (`db/grants/<name>.sql`, db/grants-sql.mts) to the roles of the selected databases; one whose object no migration made yet waits
//      for the next run, so a deployment runs the verb before its migrations and again after them;
//   3. for a database that declares change data capture, its `<db>_cdc` role (LOGIN, REPLICATION) and SELECT on its declared tables that exist.
// The shared objects belong to the whole PostgreSQL database, so a migrator never creates them (`db migrate` refuses with DB_SHARED_BOOTSTRAP_MISSING when
// they are absent). Databases may live on different servers: the verb takes an explicit selection (`--database a,b`, repeatable) and creates nothing for a
// database that is not selected. Without a selection it proceeds only when EVERY declared database's own URL (`<NAME>_DB_URL`) provably names this server and
// database; otherwise DB_BOOTSTRAP_SELECTION. A selected database whose URL is unset or names another server is DB_BOOTSTRAP_SERVER. The migrator password is
// taken from the database's own URL when it logs in as the migrator; the app and readonly passwords from `<NAME>_DB_APP_PASSWORD` and `<NAME>_DB_READONLY_PASSWORD`
// and `<NAME>_DB_CDC_PASSWORD` when set. No secret is printed. Without --execute it prints the plan and touches nothing (no database call).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { refusal } from '../stack/errors.mjs';
import { runVerb } from '../release/index.mjs';
import { BOOTSTRAP_FILE, declaredScopes, isLoopback, requireArmed } from './migrate.mjs';
import { dbTarget, parseConnection, pgTool } from './postgres.mjs';
import { grantsScript, waitingGrants } from './grants-sql.mjs';
import { SAFE_ROLE_PASSWORD, SHARED_OWNER, SHARED_SCHEMAS, rolesBootstrapSql, sharedBootstrapSql } from './roles-sql.mjs';
import type { DatabaseScope } from '../runtime/scripts/hfs/database/databases.mjs';
import type { FlagSpec, VerbContext, VerbIo, VerbResult } from '../release/index.mjs';

/** The flags of `starci app db bootstrap`; the parser refuses every other. */
export const SPEC: FlagSpec = { boolean: ['--execute', '--json'], value: ['--db-url-env', '--database'] };

/** host:port/database of a postgres URL, the identity of one physical database; null when it is no postgres URL. */
export function serverOf(value: string | undefined): string | null {
  if (value === undefined || value === '') return null;
  const parsed = parseConnection(value);
  if (parsed === null) return null;
  const url = new URL(parsed.url);
  return `${url.hostname.toLowerCase()}:${url.port === '' ? '5432' : url.port}${url.pathname}`;
}

/** The user of a postgres URL. */
const loginOf = (value: string | undefined): string => { try { return decodeURIComponent(new URL(value ?? '').username); } catch { return ''; } };
/** The password of a postgres URL. */
const passwordOf = (value: string | undefined): string => parseConnection(value ?? '')?.password ?? '';

/** The selected databases: every `--database` value (comma lists and repeats), each a declared name, in declaration order, without duplicates. */
export function selectionOf(declared: readonly DatabaseScope[], argv: readonly string[]): string[] {
  const names: string[] = [];
  argv.forEach((arg, index) => { if (arg === '--database') names.push(...String(argv[index + 1] ?? '').split(',').map((name) => name.trim()).filter(Boolean)); });
  for (const name of names) if (!declared.some((scope) => scope.name === name)) throw refusal('DB_BOOTSTRAP_SELECTION', `database ${name} is not declared in hfs.json databases (${declared.map((scope) => scope.name).join(', ')})`);
  return declared.filter((scope) => names.includes(scope.name)).map((scope) => scope.name);
}

/** What the verb decided: the databases it bootstraps and why, before any SQL. */
export interface BootstrapPlan { scopes: DatabaseScope[]; server: string }

/** Pure over the environment: which databases the superuser URL bootstraps; throws DB_BOOTSTRAP_SELECTION or DB_BOOTSTRAP_SERVER. */
export function planBootstrap(declared: readonly DatabaseScope[], selected: readonly string[], superuserUrl: string, env: Readonly<Record<string, string | undefined>>): BootstrapPlan {
  const server = serverOf(superuserUrl);
  if (server === null) throw refusal('DB_URL_INVALID', '--db-url-env does not name a postgres connection URL');
  if (declared.length === 0) throw refusal('DB_DATABASES_UNDECLARED', 'hfs.json declares no `databases`: the roles of a database are derived from its name');
  const same = (scope: DatabaseScope): boolean => serverOf(env[scope.keys.url]) === server;
  if (selected.length === 0) {
    const apart = declared.filter((scope) => !same(scope));
    if (apart.length > 0) throw refusal('DB_BOOTSTRAP_SELECTION', `no --database was given and the declared databases cannot be proven to share this server: ${apart.map((scope) => `${scope.name} (${scope.keys.url} ${env[scope.keys.url] ? 'names another server or database' : 'is not set'})`).join(', ')}; select what lives here with --database <name>[,<name>] (nothing is created for a database that is not selected)`);
    return { scopes: [...declared], server };
  }
  const scopes = declared.filter((scope) => selected.includes(scope.name));
  for (const scope of scopes) if (!same(scope)) throw refusal('DB_BOOTSTRAP_SERVER', `database ${scope.name} is selected but ${scope.keys.url} ${env[scope.keys.url] ? 'does not name the server and database --db-url-env reaches' : 'is not set'}; nothing was bootstrapped`);
  return { scopes, server };
}

/** The passwords a database's bootstrap sets: the migrator's from its own URL, the app's and readonly's from their variables; each must be of the safe kind. */
export function passwordsOf(scope: DatabaseScope, env: Readonly<Record<string, string | undefined>>): Partial<Record<'migrator' | 'app' | 'readonly' | 'cdc', string>> {
  const found: Partial<Record<'migrator' | 'app' | 'readonly' | 'cdc', string>> = {};
  const url = env[scope.keys.url];
  if (loginOf(url) === scope.roles.migrator && passwordOf(url) !== '') found.migrator = passwordOf(url);
  const app = env[`${scope.prefix}_DB_APP_PASSWORD`];
  const readonly = env[`${scope.prefix}_DB_READONLY_PASSWORD`];
  const cdc = env[`${scope.prefix}_DB_CDC_PASSWORD`];
  if (app) found.app = app;
  if (readonly) found.readonly = readonly;
  if (cdc && scope.cdc !== null) found.cdc = cdc;
  for (const [kind, value] of Object.entries(found)) if (!SAFE_ROLE_PASSWORD.test(value)) throw refusal('DB_BOOTSTRAP_PASSWORD', `the ${kind} password of database ${scope.name} must be at least 8 characters of letters, digits, dash and underscore`);
  return found;
}

/** The whole SQL of one run: each selected database's roles, then (when the app ships db/bootstrap.sql) the shared objects, then the grants between databases. Secrets are in it: it goes to a private file, never argv or a line. */
export function bootstrapScript(root: string, plan: BootstrapPlan, env: Readonly<Record<string, string | undefined>>): { sql: string; secrets: string[]; shared: boolean; grants: boolean } {
  const file = path.join(root, BOOTSTRAP_FILE);
  const shared = fs.existsSync(file);
  let scopeRoles: string[] = [];
  try {
    const declared = (JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')) as { db?: { scopeRoles?: unknown } }).db?.scopeRoles;
    if (Array.isArray(declared)) scopeRoles = declared.map((entry) => (entry as { role?: unknown } | null)?.role).filter((role): role is string => typeof role === 'string');
  } catch { /* no readable hfs.json: no scope roles */ }
  const secrets: string[] = [];
  const parts = plan.scopes.map((scope) => {
    const passwords = passwordsOf(scope, env);
    secrets.push(...Object.values(passwords));
    return rolesBootstrapSql({ schema: scope.schema, roles: scope.roles, passwords, extraRoles: scopeRoles, platformRoles: shared, cdc: scope.cdc });
  });
  const extensions = [...new Set(plan.scopes.flatMap((scope) => scope.extensions))];
  const needed = shared || extensions.length > 0;
  if (needed) parts.push(sharedBootstrapSql({ bootstrapSql: shared ? fs.readFileSync(file, 'utf8') : null, extensions, owners: plan.scopes.map((scope) => scope.roles.owner) }));
  const grants = grantsScript(root, plan.scopes);
  if (grants !== null) parts.push(grants);
  return { sql: parts.join('\n'), secrets, shared: needed, grants: grants !== null };
}

/** `starci app db bootstrap` as a function: `argv` carries the `--database` selection, `urlEnv` names the superuser URL. */
export function bootstrapDatabases(ctx: VerbContext, options: { argv: readonly string[]; urlEnv: string | undefined; execute: boolean }): VerbResult {
  if (options.urlEnv === undefined) throw refusal('DB_USAGE', 'bootstrap needs --db-url-env <NAME>: the variable that holds the SUPERUSER connection URL of the server');
  const declared = declaredScopes(ctx.cwd);
  const superuser = dbTarget(ctx, options.urlEnv);
  const plan = planBootstrap(declared, selectionOf(declared, options.argv), String(ctx.env[options.urlEnv]), ctx.env);
  const script = bootstrapScript(ctx.cwd, plan, ctx.env);
  const lines = [
    `server         ${superuser.how} (${plan.server})`,
    ...plan.scopes.map((scope) => `database       ${scope.name}: roles ${scope.roles.owner}, ${scope.roles.migrator}, ${scope.roles.app}, ${scope.roles.readonly}; schema ${scope.schema}`),
    `shared         ${script.shared ? `schemas ${SHARED_SCHEMAS.join(', ')} owned by ${SHARED_OWNER}; extensions: ${[...new Set(plan.scopes.flatMap((scope) => scope.extensions))].join(', ') || 'none declared'}` : `none (no ${BOOTSTRAP_FILE}, no extensions declared)`}`,
    ...plan.scopes.filter((scope) => scope.cdc !== null).map((scope) => `cdc            ${scope.name}: role ${scope.cdc?.role} (LOGIN, REPLICATION), SELECT on ${scope.cdc?.tables.join(', ')}`),
    ...(script.grants ? ['grants         db/grants/*.sql: the grants between databases, applied last'] : []),
    `not selected   ${declared.filter((scope) => !plan.scopes.includes(scope)).map((scope) => scope.name).join(', ') || 'none'} (untouched)`,
  ];
  const data = { databases: plan.scopes.map((scope) => scope.name), shared: script.shared, executed: false };
  if (!options.execute) return { ok: true, lines: [...lines, 'dry run: no database was reached. Nothing applied.'], data };
  if (!isLoopback(superuser.url)) requireArmed(ctx);
  // The SQL carries passwords: a private file for psql -f (never argv), removed at once, every secret scrubbed from an error.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-bootstrap-'));
  const file = path.join(dir, 'bootstrap.sql');
  let printed = '';
  try {
    fs.writeFileSync(file, script.sql, { mode: 0o600 });
    printed = pgTool(ctx, { ...superuser, secrets: [...superuser.secrets, ...script.secrets] }, 'psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', superuser.url, '-f', file], { code: 'DB_BOOTSTRAP_FAILED' }).text;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const waiting = waitingGrants(printed);
  return { ok: true, lines: [...lines, ...waiting.map((grant) => `grant waits    ${grant}: run the bootstrap again after the migrations`), `bootstrapped ${plan.scopes.length} database(s) on ${plan.server}; running it again changes nothing.`], data: { ...data, executed: true, ...(script.grants ? { grantsWaiting: waiting } : {}) } };
}

/**
 * Entry of the verb: `starci app db bootstrap --db-url-env <SUPERUSER_URL_ENV> [--database <name>[,<name>]]... [--execute] [--json]`. Dry run by default;
 * --execute needs STARCI_DB_ARMED=1 unless the server is on the loopback.
 */
export function dbBootstrapMain(argv: string[], io: VerbIo = {}): Promise<number> {
  return runVerb({
    label: 'starci app db bootstrap', name: 'db bootstrap', code: 'DB_USAGE', io, argv, spec: SPEC,
    run: (ctx, flags, positional) => {
      if (positional.length) throw refusal('DB_USAGE', 'bootstrap takes flags only');
      return bootstrapDatabases(ctx, { argv, urlEnv: flags['db-url-env'] as string | undefined, execute: flags.execute === true });
    },
  });
}
