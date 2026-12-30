// local-up.mts - `starci app stack up --env <dev env> [--execute]`: the one command that brings the whole dev environment up (contexts/project/dev-stack/dev-up.yaml).
// Order: the base port range against the machine's other projects (an overlap refuses before anything starts), host prerequisites, dev custody, setup (install, codegen), compose services and their health, the environment's own database role,
// migrations with a receipt, the migration runners (seed commands of mode always), the services declared `after: migrate` and their health, the seed levels and the loader of the pinned seed-standards with their receipts, the other seed commands, native app processes, readiness, the dev tunnel routes (contexts/project/ingress/tunnel-route.yaml), origins. Idempotent: what runs is kept, what changed is converged.
// Native processes run built (their `serve` block: build, then the built artifact) unless `--watch` opts into their own watcher argv (local-run.mts ProcessMode).
// The local Docker engine rebuilds any custom service image whose build inputs changed and is a cached no-op otherwise; `storage-init` mirrors statics/ once `storage` is healthy.
// A dry run prints the plan. It never generates a replacement secret, never removes a volume and touches only its own compose project.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { devImages, withDevImages } from './local-images.mjs';
import { firstLine } from './context.mjs';
import type { RunResult, StackContext } from './context.mjs';
import { dbTarget } from '../db/postgres.mjs';
import { grantsScript } from '../db/grants-sql.mjs';
import { rolesBootstrapSql, sharedBootstrapSql } from '../db/roles-sql.mjs';
import { appDatabase, devPassword, loginOf, localDatabases } from './local-roles.mjs';
import { failure, refusal } from './errors.mjs';
import type { ActionResult } from './remote.mjs';
import { isAdvisoryRow, type LocalConfig } from './local-config.mjs';
import { missingKeys, missingStep, openCustody } from './local-custody.mjs';
import type { Custody } from './local-custody.mjs';
import { hostRefusal, preflight, runSetup } from './local-prepare.mjs';
import { DEFAULT_TIMEOUT_SECONDS, SERVE_SLOT_ENV, buildCommand, nextSlot, launchedCommand, modeOf, makeDataDirectories, commandDigest, processCommand, compose, composeValues, databaseUrl, ownedProcess, portHolder, probe, runCommand, runEnvironment, serviceReady, startProcess, stateOf, stopProcess, waitFor } from './local-run.mjs';
import type { LocalDeps, ProcessMode } from './local-run.mjs';
import type { LocalDatabaseCore, LocalProcess } from '../runtime/scripts/hfs/stack-local-config.mjs';
import { launch } from './local-host.mjs';
import { baseOverlap, overlapLine, peersOf } from './local-peers.mjs';
import { readRecord, writeRecord } from './local-state.mjs';
import type { ServeSlot } from './local-state.mjs';
import { SEED_RECEIPTS, seedStep } from './seeds.mjs';
import { planTunnel, routeTunnel } from './local-tunnel.mjs';
import { endEarlierTrees, ensureEdge, freePort, needsEdge } from './local-edge.mjs';

const SAFE_PASSWORD = /^[A-Za-z0-9_-]{8,}$/u;
/** A line break of a verb's report, either form. */
const LINE_BREAK = /\r?\n/u;
/** The line break the refusals of this module join their report with. */
const EOL = '\n';

/** The digest of the migration folder (names and contents): what a migrate receipt records. */
export function migrationsDigest(repoRoot: string): string {
  const directory = path.join(repoRoot, 'db', 'migrations');
  const hash = crypto.createHash('sha256');
  let names: string[] = [];
  try { names = fs.readdirSync(directory).filter((name) => name.endsWith('.sql')).sort(); } catch { return 'none'; }
  for (const name of names) hash.update(name).update(fs.readFileSync(path.join(directory, name)));
  return hash.digest('hex').slice(0, 16);
}

/** The route folder roots of a Next app, app-relative: `src/app` (the app template) or `app`. */
const ROUTE_ROOTS = ['src/app', 'app'];

/**
 * The digest of a Next app's route folder tree: the sorted relative paths of every folder under its route root (`(entry)/sign-in`), names only, no contents, so
 * reading it is one directory walk. null when the app has no route root.
 */
export function routeTreeDigest(appDir: string): string | null {
  const root = ROUTE_ROOTS.map((name) => path.join(appDir, name)).find((candidate) => fs.existsSync(candidate));
  if (root === undefined) return null;
  const folders: string[] = [];
  const walk = (dir: string, rel: string): void => {
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const child = rel === '' ? entry.name : `${rel}/${entry.name}`;
      folders.push(child);
      walk(path.join(dir, entry.name), child);
    }
  };
  walk(root, '');
  return crypto.createHash('sha256').update(folders.sort().join('\n')).digest('hex').slice(0, 16);
}

/**
 * Clears a front-end app's `.next` when its route folders moved since the last `up` (a renamed route group such as `(auth)` to `(entry)`): `next dev` keeps the
 * compiled routes of the old tree in `.next` and goes on serving the groups that no longer exist. The check is the recorded digest of each app's route folder tree
 * (routeTreeDigest), so an unchanged tree keeps its cache and its fast start; a tree with no digest yet (the first up that records one) clears it once, since an older
 * `.next` cannot be trusted either. While a process of the environment still runs, its `next dev` holds `.next`: nothing is cleared and nothing recorded, so the next
 * up after a `stack down` clears it.
 */
export async function clearMovedRoutes(ctx: StackContext, local: LocalConfig, deps: LocalDeps = {}): Promise<string[]> {
  const appsDir = path.join(local.repoRoot, 'fe', 'apps');
  let apps: string[] = [];
  try { apps = fs.readdirSync(appsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort(); } catch { return []; }
  const dir = stateOf(ctx, local);
  const record = readRecord(dir);
  const held = record.receipts.routes ?? {};
  const moved = apps.flatMap((app) => {
    const digest = routeTreeDigest(path.join(appsDir, app));
    return digest === null || held[`fe/apps/${app}`] === digest ? [] : [{ app, digest }];
  });
  if (moved.length === 0) return [];
  for (const [name, known] of Object.entries(record.processes)) {
    if ((await ownedProcess(ctx, known, deps)).ours) return [`routes: the route folders of ${moved.map(({ app }) => app).join(', ')} moved, .next kept while process ${name} runs; run stack down and up again to clear it`];
  }
  const lines: string[] = [];
  for (const { app, digest } of moved) {
    const cache = path.join(appsDir, app, '.next');
    const had = fs.existsSync(cache);
    if (had) fs.rmSync(cache, { recursive: true, force: true });
    held[`fe/apps/${app}`] = digest;
    if (had) lines.push(`routes: fe/apps/${app} route folders changed since the last up; cleared its .next`);
  }
  record.receipts.routes = held;
  writeRecord(dir, record);
  return lines;
}

/**
 * Creates the environment's database and, for every database it holds (`database.holds`, else every one hfs.json declares), its four roles (db-roles.mts) with the schema, the grants and the passwords
 * (psql in the db container as the superuser, SQL on stdin, never argv): the superuser is this bootstrap's, no migration and no process connects as it. A
 * database an earlier `up` made under the old environment login (a superuser that owned everything) hands its objects to the owner and loses SUPERUSER and LOGIN.
 */
async function provisionDatabase(ctx: StackContext, local: LocalConfig, custody: Custody): Promise<string> {
  if (!local.database) return 'database: none declared';
  const lines = [await provisionRoles(ctx, local, custody, local.database)];
  for (const database of local.databases) lines.push(await provisionOne(ctx, local, custody, database));
  return lines.join('; ');
}

/** Runs `sql` on stdin through psql in the db container as the superuser, connected to `into`; a failure names its first stderr line with every password removed. */
async function adminPsql(ctx: StackContext, local: LocalConfig, custody: Custody, database: NonNullable<LocalConfig['database']>, into: string, sql: string, secrets: string[], what: string): Promise<void> {
  const result = await compose(ctx, local, ['exec', '-T', database.service, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', database.adminUser, '-d', into], { values: composeValues(local, custody), input: sql });
  if (result.status !== 0) throw failure('STACK_LOCAL_DB_ROLE', `could not ${what}: ${secrets.reduce((text, secret) => text.replaceAll(secret, '[redacted]'), result.stderr.trim().split(/\r?\n/u)[0] ?? '')}`);
}

/** The four roles of every declared database in the environment's database, with the passwords custody derives. */
async function provisionRoles(ctx: StackContext, local: LocalConfig, custody: Custody, database: NonNullable<LocalConfig['database']>): Promise<string> {
  const root = custody.values.get(database.password.key) ?? '';
  if (!SAFE_PASSWORD.test(root)) throw refusal('STACK_LOCAL_DB_PASSWORD', `${database.password.key} must be at least 8 characters of letters, digits, dash and underscore (the generated password kind is); the owner replaces it with secret unset and secret init`);
  const scopes = localDatabases(local);
  if (scopes.length === 0) throw refusal('STACK_LOCAL_DB_ROLES', 'hfs.json declares no `databases`: the roles of a database are derived from its name');
  appDatabase(local);
  const secrets = [root];
  const logins = (scope: (typeof scopes)[number]): Record<'migrator' | 'app' | 'readonly', string> & { cdc?: string } => {
    const [migrator, app, readonly] = (['migrator', 'app', 'readonly'] as const).map((login) => loginOf(local, custody, scope, login)?.password ?? '');
    secrets.push(migrator as string, app as string, readonly as string);
    // The change-data-capture reader (Debezium) connects as the cdc role with this dev password, never as the superuser: composeValues hands it to compose.
    const cdc = scope.cdc === null ? undefined : devPassword(root, scope.cdc.role);
    if (cdc !== undefined) secrets.push(cdc);
    return { migrator: migrator as string, app: app as string, readonly: readonly as string, ...(cdc === undefined ? {} : { cdc }) };
  };
  await adminPsql(ctx, local, custody, database, 'postgres', `SELECT 'CREATE DATABASE "${database.name}"' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '${database.name}')\\gexec\n`, secrets, `create the database ${database.name}`);
  const first = scopes[0];
  for (const scope of scopes) {
    const sql = rolesBootstrapSql({ schema: scope.schema, roles: scope.roles, passwords: logins(scope), platformRoles: fs.existsSync(path.join(local.repoRoot, 'db', 'bootstrap.sql')), cdc: scope.cdc });
    await adminPsql(ctx, local, custody, database, database.name, sql, secrets, `bootstrap the roles of database ${scope.name}`);
  }
  // The shared objects of db/bootstrap.sql (auth, storage, extensions) are the superuser's, made once for every database here; a migrator never makes them.
  const sharedFile = path.join(local.repoRoot, 'db', 'bootstrap.sql');
  const extensions = [...new Set(scopes.flatMap((scope) => scope.extensions))];
  if (fs.existsSync(sharedFile) || extensions.length > 0) await adminPsql(ctx, local, custody, database, database.name, sharedBootstrapSql({ bootstrapSql: fs.existsSync(sharedFile) ? fs.readFileSync(sharedFile, 'utf8') : null, extensions, owners: scopes.map((scope) => scope.roles.owner) }), secrets, 'bootstrap the shared objects (db/bootstrap.sql, extensions)');
  await grantBetween(ctx, local, custody);
  // The login an earlier `up` made (a superuser that owned every object) is retired: its objects go to the first database's owner.
  if (first !== undefined && !scopes.some((scope) => Object.values(scope.roles).includes(database.role))) {
    await adminPsql(ctx, local, custody, database, database.name, `DO $do$ BEGIN IF EXISTS (SELECT FROM pg_roles WHERE rolname = '${database.role}') THEN REASSIGN OWNED BY "${database.role}" TO "${first.roles.owner}"; ALTER ROLE "${database.role}" NOSUPERUSER NOLOGIN; END IF; END $do$;\n`, secrets, `retire the earlier login ${database.role}`);
  }
  return `database: ${database.name} ready on port ${local.ports[database.port]} with ${scopes.map((scope) => `${scope.roles.owner}, ${scope.roles.migrator}, ${scope.roles.app}, ${scope.roles.readonly}`).join('; ')}`;
}

/** The grants between databases (`db/grants/<name>.sql`), as the superuser: before adopt and migrate for what already exists, after migrate for what it made. */
async function grantBetween(ctx: StackContext, local: LocalConfig, custody: Custody): Promise<string[]> {
  const { database } = local;
  const sql = database ? grantsScript(local.repoRoot, localDatabases(local), { quiet: true }) : null;
  if (!database || sql === null) return [];
  await adminPsql(ctx, local, custody, database, database.name, sql, [custody.values.get(database.password.key) ?? ''].filter(Boolean), 'apply the grants of db/grants');
  return ['grants: db/grants applied'];
}

/** Creates one database and its own login role (the `database` block's, or a connection's of `databases`). */
async function provisionOne(ctx: StackContext, local: LocalConfig, custody: Custody, database: LocalDatabaseCore): Promise<string> {
  const password = custody.values.get(database.password.key) ?? '';
  if (!SAFE_PASSWORD.test(password)) throw refusal('STACK_LOCAL_DB_PASSWORD', `${database.password.key} must be at least 8 characters of letters, digits, dash and underscore (the generated password kind is); the owner replaces it with secret unset and secret init`);
  const sql = [
    `DO $do$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${database.role}') THEN CREATE ROLE "${database.role}" LOGIN SUPERUSER PASSWORD '${password}'; ELSE ALTER ROLE "${database.role}" LOGIN SUPERUSER PASSWORD '${password}'; END IF; END $do$;`,
    `SELECT 'CREATE DATABASE "${database.name}" OWNER "${database.role}"' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '${database.name}')\\gexec`,
    '',
  ].join('\n');
  const result = await compose(ctx, local, ['exec', '-T', database.service, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', database.adminUser, '-d', 'postgres'], { values: composeValues(local, custody), input: sql });
  if (result.status !== 0) throw failure('STACK_LOCAL_DB_ROLE', `could not provision the role ${database.role}: ${(result.stderr.trim().split(/\r?\n/u)[0] ?? '').replaceAll(password, '[redacted]')}`);
  return `database: role ${database.role} and database ${database.name} ready on port ${local.ports[database.port]}${'connection' in database ? ` (connection ${String((database as { connection: string }).connection)})` : ''}`;
}

/** Migrates through `starci app db migrate` in this process; the URL stays in the environment of that call. */
async function migrate(ctx: StackContext, local: LocalConfig, custody: Custody, deps: LocalDeps): Promise<string> {
  const database = local.database;
  if (!database || databaseUrl(local, custody) === null) return 'migrate: no database declared';
  const container = firstLine((await compose(ctx, local, ['ps', '-q', database.service])).stdout);
  const report: string[] = [];
  const run = deps.migrate ?? (async (urlEnv: string, environment: NodeJS.ProcessEnv, cwd: string, name?: string): Promise<number> => {
    const { main } = await import('../src/main.mjs');
    const keep = (text: string): void => { report.push(...String(text).split(/\r?\n/u).map((line) => line.trim()).filter(Boolean)); };
    return main(['db', 'migrate', ...(name === undefined ? [] : ['--database', name]), '--db-url-env', urlEnv, '--execute'], { cwd, env: environment, stdout: keep, stderr: keep }) as Promise<number>;
  });
  // Each declared database migrates as its own migrator (a migration runs under SET ROLE <owner>), in declaration order.
  for (const scope of localDatabases(local)) {
    const url = databaseUrl(local, custody, 'migrator', scope) as string;
    const code = await run('DATABASE_URL', { ...ctx.env, DATABASE_URL: url, STARCI_DB_CONTAINER: container }, local.repoRoot, scope.name);
    if (code !== 0) {
      const coded = report.find((line) => /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/u.test(line)) ?? report[0];
      throw failure('STACK_LOCAL_MIGRATE', `starci app db migrate exited ${code}${coded === undefined ? '' : `: ${coded.slice(0, 400).replaceAll(url, '[redacted]')}`}; read its full report with: starci app db migrate --env ${local.env}`);
    }
  }
  const dir = stateOf(ctx, local);
  const record = readRecord(dir);
  record.receipts.migrate = { at: new Date(ctx.now()).toISOString(), digest: migrationsDigest(local.repoRoot) };
  writeRecord(dir, record);
  return `migrate: applied, receipt ${record.receipts.migrate.digest}`;
}

/**
 * Adopts each held database (`database.holds`, else hfs.json `databases`, in order) that holds a schema and an empty ledger of its own, before migrate meets it
 * (`starci app db adopt --database <name> --execute --if-pending`, in this process): a database migrated before `db-databases-missing` named the databases gets the
 * rows of its files moved from the legacy ledger into its own (db/ledger-move.mts); a schema another tool built is compared with bootstrap + the
 * database's declared baseline and refused on any difference. A fresh empty database and an already migrated one adopt nothing. A refusal stops
 * `up` before migrate and names the per-database command that prints the whole report.
 */
async function adopt(ctx: StackContext, local: LocalConfig, custody: Custody, deps: LocalDeps): Promise<string> {
  const database = local.database;
  if (!database || databaseUrl(local, custody) === null) return 'adopt: no database declared';
  const scopes = localDatabases(local);
  const names = scopes.map((scope) => scope.name);
  if (names.length === 0) return 'adopt: no database declared in hfs.json';
  const container = firstLine((await compose(ctx, local, ['ps', '-q', database.service])).stdout);
  const report: string[] = [];
  const keep = (text: string): void => { report.push(...String(text).split(LINE_BREAK).map((line) => line.trim()).filter(Boolean)); };
  const run = deps.adopt ?? (async (urlEnv: string, environment: NodeJS.ProcessEnv, cwd: string, sink: string[], name?: string): Promise<number> => {
    const { main } = await import('../src/main.mjs');
    return main(['db', 'adopt', ...(name === undefined ? [] : ['--database', name]), '--db-url-env', urlEnv, '--execute', '--if-pending'], { cwd, env: environment, stdout: (text: string) => { keep(text); sink.push(...report.splice(0)); }, stderr: (text: string) => { keep(text); sink.push(...report.splice(0)); } }) as Promise<number>;
  });
  const done: string[] = [];
  for (const name of names) {
    const lines: string[] = [];
    // Each database adopts as its own migrator.
    const url = databaseUrl(local, custody, 'migrator', scopes.find((scope) => scope.name === name)) as string;
    const code = await run('DATABASE_URL', { ...ctx.env, DATABASE_URL: url, STARCI_DB_CONTAINER: container }, local.repoRoot, lines, name);
    const shown = lines.map((line) => line.replaceAll(url, '[redacted]'));
    if (code !== 0) throw failure('STACK_LOCAL_ADOPT', [`database ${name} could not be adopted; nothing of it was changed and migrate did not run:`, ...shown.slice(0, 40).map((line) => `  ${line}`), `read its report with: starci app db adopt --database ${name} --env ${local.env}`].join(EOL));
    const adopted = shown.find((line) => /^adopted:/u.test(line));
    done.push(`${name} ${adopted === undefined ? (shown.find((line) => /nothing to adopt|already recorded|nothing to do/iu.test(line)) ?? 'nothing to adopt') : adopted}`);
  }
  return `adopt: ${done.join('; ')}`;
}

/**
 * Applies the seed levels (seeds.mts, contexts/project/data/seed-levels.yaml) on the environment's database under its owner role, the role the migrations ran as: the
 * receipts in the database keep a rerun from applying anything that did not change. A document entry's app command runs from the app root in
 * the environment the app's api process gets (the first declared process: its env with the ports expanded, its custody files, the app
 * role's database URL; runEnvironment owns that), the documents on its stdin.
 */
async function seedLevels(ctx: StackContext, local: LocalConfig, custody: Custody): Promise<string[]> {
  const database = local.database;
  const url = databaseUrl(local, custody);
  if (!database || url === null) return [];
  const container = firstLine((await compose(ctx, local, ['ps', '-q', database.service])).stdout);
  const target = dbTarget({ ...ctx, env: { ...ctx.env, DATABASE_URL: url, STARCI_DB_CONTAINER: container } }, 'DATABASE_URL');
  const [api] = local.processes;
  const env = runEnvironment(ctx, local, api ?? { name: 'seed', argv: [], cwd: '.', heavy: 'none', skipIfExists: null, env: {}, files: [], after: 'migrate' }, custody, 'app');
  const command = (argv: readonly string[], input: string): RunResult => {
    const [program, args] = launch(ctx.platform, argv[0] ?? '', argv.slice(1));
    return ctx.spawn(program, args, { cwd: local.repoRoot, env, input });
  };
  return (await seedStep({ ctx, repoRoot: local.repoRoot, env: local.env, target, execute: true, command })).lines;
}

/**
 * The identity of the data a seed command wrote into: the names and creation times of the compose project's volumes. A receipt holds it,
 * so a seed command runs again on volumes created after its receipt (a wiped or new stack) instead of answering "already done" from a
 * state file that outlived the data.
 */
export function volumesIdentity(ctx: StackContext, local: LocalConfig): string {
  const lines = (text: unknown): string[] => String(text ?? '').split(/\r?\n/u).map((line) => line.trim()).filter(Boolean).sort();
  const names = lines(ctx.spawn('docker', ['volume', 'ls', '--filter', `label=com.docker.compose.project=${local.project}`, '--format', '{{.Name}}']).stdout);
  if (names.length === 0) return 'none';
  const inspected = ctx.spawn('docker', ['volume', 'inspect', '--format', '{{.Name}} {{.CreatedAt}}', ...names]);
  return crypto.createHash('sha256').update(lines(inspected.stdout).join('\n')).digest('hex').slice(0, 16);
}

/**
 * Runs the seed commands: a `once` command once per volume set (a receipt keyed by the command's digest and the volumes' identity), the seed
 * owning its idempotence beyond that; an `always` command (a migration runner such as TypeORM's, idempotent by its own ledger) on every up,
 * so a new migration reaches an existing stack. `up` runs the `always` commands of `after: migrate` right after `db migrate`, before the
 * seed levels and the loader of the pinned seed-standards (whose doors write into the tables those runners create), and the `once` commands
 * after them.
 */
async function seed(ctx: StackContext, local: LocalConfig, custody: Custody, after: 'migrate' | 'ready', mode: 'once' | 'always' | 'any' = 'any'): Promise<string[]> {
  const dir = stateOf(ctx, local);
  const record = readRecord(dir);
  const out: string[] = [];
  const volumes = volumesIdentity(ctx, local);
  for (const run of local.seed.filter((item) => item.after === after && (mode === 'any' || (item.mode ?? 'once') === mode))) {
    const held = record.receipts.seed[run.name];
    if (run.mode !== 'always' && held?.digest === commandDigest(run) && held.volumes === volumes) { out.push(`seed ${run.name}: already done`); continue; }
    await runCommand(ctx, local, run, runEnvironment(ctx, local, run, custody, 'migrator'));
    record.receipts.seed[run.name] = { at: new Date(ctx.now()).toISOString(), digest: commandDigest(run), volumes };
    writeRecord(dir, record);
    out.push(`seed ${run.name}: done${run.mode === 'always' ? ' (always)' : ''}`);
  }
  return out;
}

/**
 * Runs the build of one process in `mode` into `slot` (serve mode, when it declares a build): the process's own non-secret env (a Next build inlines
 * its NEXT_PUBLIC_* values) plus SERVE_SLOT_ENV, and no custody file. The ports are the declared ones: a web behind its edge gets its backend port
 * only at its start. False when there is nothing to build.
 */
export async function buildProcess(ctx: StackContext, local: LocalConfig, run: LocalProcess, custody: Custody, mode: ProcessMode, slot: ServeSlot): Promise<boolean> {
  const build = buildCommand(run, mode, slot);
  if (build === null) return false;
  await runCommand(ctx, local, build, runEnvironment(ctx, local, build, custody, null));
  return true;
}

/**
 * Builds (serve mode, when the process declares a build, unless `built` says the caller already did) and starts one native process, recording its
 * pid, port, command line, mode and build slot (SERVE_SLOT_ENV: the other one than the record's, unless `slot` names it). The caller ends every
 * earlier tree of the same command from this checkout first (local-edge.mts endEarlierTrees). A web the dev tunnel publishes runs behind its edge
 * (local-edge.mts): the edge keeps the declared port and the process gets a free backend port, `${port.<name>}` included.
 */
export async function launchProcess(ctx: StackContext, local: LocalConfig, run: LocalProcess, custody: Custody, mode: ProcessMode, record: ReturnType<typeof readRecord>, deps: LocalDeps = {}, { built = false, slot = nextSlot(record.processes[run.name]) }: { built?: boolean; slot?: ServeSlot } = {}): Promise<string> {
  const lines: string[] = [];
  const actual = modeOf(run, mode);
  if (!built) await buildProcess(ctx, local, run, custody, mode, slot);
  let target = local;
  if (run.port !== null && needsEdge(local, run)) {
    const backend = await (deps.freePort ?? freePort)();
    const edge = await ensureEdge(ctx, local, run, record, backend, deps);
    if (edge.line !== null) lines.push(edge.line);
    if (edge.ok) target = { ...local, ports: { ...local.ports, [run.port]: backend } };
  }
  const launched = launchedCommand(run, mode);
  const env = runEnvironment(ctx, target, run, custody, 'app');
  if (actual === 'serve') env[SERVE_SLOT_ENV] = slot;
  const pid = startProcess(ctx, target, launched, env);
  const port = run.port === null ? null : (target.ports[run.port] ?? null);
  record.processes[run.name] = { pid, startedAt: new Date(ctx.now()).toISOString(), port, command: processCommand(ctx, target, launched), mode: actual, ...(actual === 'serve' ? { slot } : {}) };
  const builtWord = buildCommand(run, mode) === null ? '' : `built (slot ${slot}), `;
  lines.push(`process ${run.name}: ${builtWord}started (pid ${pid}, ${actual === 'serve' ? 'built artifact' : 'watch'}${target === local ? '' : `, behind its edge on backend port ${String(port)}`})`);
  return lines.join('\n');
}

/**
 * Starts each native process that is not already running: built and served by default, its watcher only with `--watch`. One copy of each process
 * runs per environment: a recorded tree that still runs its command with its port silent (a watcher whose server died) is stopped before the fresh
 * start, and a port some other process already listens on refuses STACK_LOCAL_SECOND_COPY, naming that process, instead of starting a second copy
 * beside it (each copy a watcher with its own crons and consumers).
 */
async function startProcesses(ctx: StackContext, local: LocalConfig, custody: Custody, deps: LocalDeps, mode: ProcessMode): Promise<string[]> {
  const dir = stateOf(ctx, local);
  const record = readRecord(dir);
  const out: string[] = [];
  for (const run of local.processes) {
    const known = record.processes[run.name];
    if (known) {
      const owned = await ownedProcess(ctx, known, deps);
      if (owned.ours) {
        out.push(`process ${run.name}: running (pid ${known.pid})`);
        // A web that runs behind its edge gets its edge back when the edge alone is gone (the port would answer nothing).
        if (run.port !== null && known.port !== null && known.port !== local.ports[run.port] && needsEdge(local, run)) {
          const edge = await ensureEdge(ctx, local, run, record, known.port, deps);
          if (edge.line !== null) out.push(edge.line);
        }
        continue;
      }
      if (owned.silent === true) {
        stopProcess(ctx, known.pid, deps);
        out.push(`process ${run.name}: stopped its previous tree (pid ${known.pid}): ${owned.stale ?? 'its port is silent'}; starting fresh`);
      } else if (owned.stale !== null) {
        out.push(`process ${run.name}: discarded a stale record: ${owned.stale}; starting fresh`);
      }
    }
    // An earlier tree of the same command from this checkout (another state base's, or one whose record was lost) is ended, never refused.
    out.push(...endEarlierTrees(ctx, local, run, record, deps));
    const port = run.port === null ? null : (local.ports[run.port] ?? null);
    const holder = port === null ? null : (deps.portHolder ?? ((value: number) => portHolder(ctx, value)))(port);
    // The process's own edge holds its declared port: that is no second copy.
    if (holder !== null && holder.pid !== record.edges?.[run.name]?.pid) {
      throw failure('STACK_LOCAL_SECOND_COPY', `process ${run.name}: port ${port} already listens (pid ${holder.pid}${holder.command === null ? '' : `, ${holder.command.slice(0, 160)}`}), which this environment's record does not hold: a second copy is refused; stop that one (starci app stack down --env ${local.env} from the checkout that started it, or end pid ${holder.pid}) and run up again`);
    }
    out.push(await launchProcess(ctx, local, run, custody, mode, record, deps));
    writeRecord(dir, record);
  }
  record.ports = { ...local.ports };
  writeRecord(dir, record);
  return out;
}

/** The plan lines of one process in `mode`: its build, then the command it runs. */
export const processPlan = (run: LocalProcess, mode: ProcessMode): string[] => {
  const build = buildCommand(run, mode);
  return [...(build === null ? [] : [`plan build ${run.name}: ${build.argv.join(' ')}`]), `plan process ${run.name} (${modeOf(run, mode)}): ${launchedCommand(run, mode).argv.join(' ')}`];
};

/** True when one of the environment's compose files defines `service`. */
function hasComposeService(local: LocalConfig, service: string): boolean {
  for (const file of local.composeFiles) {
    try {
      const doc = parseYaml(fs.readFileSync(file, 'utf8')) as { services?: Record<string, unknown> } | null;
      if (doc !== null && typeof doc === 'object' && doc.services !== null && typeof doc.services === 'object' && Object.hasOwn(doc.services, service)) return true;
    } catch { /* reported by compose */ }
  }
  return false;
}

/** Runs the one-shot `storage-init` compose job once `storage` is healthy; skips when `statics/` is absent and scrubs every secret on failure. */
async function runStorageInit(ctx: StackContext, local: LocalConfig, custody: Custody, values: Record<string, string>): Promise<string> {
  if (!fs.existsSync(path.join(local.repoRoot, 'statics'))) return 'service storage-init: skipped (no statics/ directory)';
  const result = await compose(ctx, local, ['run', '--rm', '--no-deps', 'storage-init'], { values, label: 'storage-init' });
  if (result.status !== 0) {
    const secrets = [...custody.values.values()].filter((value) => value !== '');
    const raw = (result.stderr.trim() || result.stdout.trim()).split(/\r?\n/u)[0] ?? '';
    const clean = secrets.reduce((text, secret) => text.replaceAll(secret, '[redacted]'), raw).slice(0, 200);
    throw failure('STACK_LOCAL_STORAGE_INIT', `storage-init failed${clean === '' ? '' : `: ${clean}`}`);
  }
  return 'service storage-init: statics provisioned';
}

/** The plan a dry run prints. */
function plan(local: LocalConfig, missing: string[], mode: ProcessMode): string[] {
  return [
    `plan custody: ${missing.length ? `missing ${missing.join(', ')}: ${missingStep(local, missing)}` : 'open the sealed dev values into host-local files'}`,
    ...local.setup.map((run) => `plan setup ${run.name}: ${run.argv.join(' ')}`),
    `plan services: compose up -d --no-build ${local.services.filter((service) => service.after !== 'migrate').map((service) => `${service.name} (wait ${service.wait})`).join(', ')} (a changed build input rebuilds, cached otherwise)`,
    ...(local.database ? [`plan database: ${local.database.name} holding ${local.database.holds === null ? 'every declared database' : local.database.holds.join(', ')}, with the four roles of each (owner, migrator, app, readonly; no login is a superuser), then starci app db adopt --if-pending and starci app db migrate of each`, ...local.databases.map((database) => `plan database (connection ${database.connection}): own role ${database.role}, database ${database.name}`)] : []),
    ...local.services.filter((service) => service.after === 'migrate').map((service) => `plan service after migrate: compose up -d --no-build ${service.name} (wait ${service.wait})`),
    ...(local.database ? [`plan seed levels: .starcistacks/seeds, then .starcistacks/${local.env}/seeds, each entry once per content hash (receipts in ${SEED_RECEIPTS})`] : []),
    ...local.seed.map((run) => `plan seed ${run.name}: ${run.argv.join(' ')}`),
    ...local.processes.flatMap((run) => processPlan(run, mode)),
    ...local.ready.map((row) => `plan ready ${row.name}: ${row.url}`),
    ...planTunnel(local),
  ];
}

/** The refusal of `stack up` on a dev environment whose hundred another project of the machine owns (contexts/project/dev-stack/project-hundreds.yaml). */
export const BASE_PORT_TAKEN = 'STACK_LOCAL_BASE_PORT_TAKEN';

/**
 * Refuses, dry run and --execute alike, before anything starts, an environment whose base port range overlaps another registered project's: both
 * stacks would bind the same ports and the second up fails half way, or worse, serves the other project's process on a probe. Names the other
 * project and the next free base. An environment that declares no base is not judged here (`stacks-base-port-undeclared` asks it for one).
 */
function refuseTakenRange(ctx: StackContext, local: LocalConfig, deps: LocalDeps): void {
  if (local.basePort === null) return;
  const overlap = baseOverlap(local.basePort, peersOf(ctx, local, deps.peers));
  if (overlap.clashes.length === 0) return;
  throw refusal(BASE_PORT_TAKEN, `${local.env}: ${overlapLine(overlap)}; nothing was started: ${overlap.fix as string} (starci app stack doctor --env ${local.env} shows the same row)`);
}

/**
 * Waits for each readiness row. The first failing row of the api, the web or a service stops `up` with STACK_LOCAL_READY; a failing gallery row (isAdvisoryRow)
 * is listed in `advisory` and the wait goes on, so the rest of the stack is reported and stays running while `up` still exits non-zero.
 * The window is `timeoutSeconds` from this call, made once the processes are started: the time `up` spent before (a heavy-slot queue for
 * compose, the migrate, the seeds) never shortens it, as in local-restart.
 */
export async function waitReady(ctx: StackContext, local: LocalConfig, timeoutSeconds: number, advisory: string[]): Promise<string[]> {
  const deadline = ctx.now() + timeoutSeconds * 1000;
  const lines: string[] = [];
  for (const row of local.ready) {
    const result = await waitFor(ctx, deadline, () => probe(ctx, local, row));
    lines.push(`${result.ok ? 'ok    ' : 'FAIL  '}ready ${result.detail}`);
    if (!result.ok && isAdvisoryRow(row.name)) { advisory.push(row.name); continue; }
    if (!result.ok) throw failure('STACK_LOCAL_READY', `${row.name} is not ready: ${result.detail}; read a process log with: starci app stack logs --env ${local.env} --service ${local.processes.map((run) => run.name).join('|')}`);
  }
  return lines;
}

/** `up` for a dev environment. */
/**
 * The environment `up` starts: every process but the on-demand ones (`onDemand`, the gallery) not named in `--with`, and no readiness row of a
 * gallery left out. The owner: one web and one backend server per app run on the dev stack; a gallery or a landing runs only when asked for.
 */
export const withOnDemand = (local: LocalConfig, names: readonly string[]): LocalConfig => {
  const wanted = new Set(names);
  const runs = local.processes.filter((run) => run.onDemand !== true || wanted.has(run.name));
  const galleries = runs.some((run) => isAdvisoryRow(run.name));
  return { ...local, processes: runs, ready: local.ready.filter((row) => galleries || !isAdvisoryRow(row.name)) };
};

export async function upLocal(ctx: StackContext, declared: LocalConfig, { execute = false, timeoutSeconds = DEFAULT_TIMEOUT_SECONDS, only, watch = false, with: withNames }: { execute?: boolean; timeoutSeconds?: number; only?: string | undefined; watch?: boolean; with?: string | undefined } = {}, deps: LocalDeps = {}): Promise<ActionResult> {
  const named = (withNames ?? '').split(',').map((name) => name.trim()).filter((name) => name !== '');
  const unknown = named.filter((name) => !declared.processes.some((run) => run.name === name && run.onDemand === true));
  if (unknown.length > 0) throw refusal('STACK_USAGE', `--with names an on-demand process (${declared.processes.filter((run) => run.onDemand === true).map((run) => run.name).join(', ') || 'none declared'}), not ${unknown.join(', ')}`);
  const local = withOnDemand(declared, named);
  const images = devImages(local, only === undefined ? local.services.map((service) => service.name) : [only]);
  const mode: ProcessMode = watch ? 'watch' : 'serve';
  refuseTakenRange(ctx, local, deps);
  const host = await preflight(ctx, local, deps);
  if (!host.ok) return hostRefusal(host.lines);
  const missing = missingKeys(local);
  if (!execute) return { ok: missing.length === 0, lines: [...host.lines, ...Object.values(images).map((image) => `local build and push: ${image}`), ...plan(local, missing, mode), 'dry run: nothing was started; arm it with --execute'], data: { rows: host.rows } };
  if (only !== undefined && !local.services.some((service) => service.name === only)) throw refusal('STACK_USAGE', `--only names no service of ${local.env} (${local.services.map((service) => service.name).join(', ')})`);
  const lines = [...host.lines];
  const custody = openCustody(ctx, local);
  lines.push(`custody: ${custody.values.size} key file(s) in the host-local directory`);
  const advisory: string[] = [];
  lines.push(...await runSetup(ctx, local, custody, advisory));
  makeDataDirectories(ctx, local);
  const values = composeValues(local, custody);
  // Each wait gets its own --timeout window, opened once what it waits for has started (as local-restart does): the heavy-slot queue of a
  // compose up never eats a service's window, nor the migrate and the seeds the processes' readiness window (waitReady opens its own).
  const bring = async (names: string[]): Promise<void> => {
    if (names.length === 0) return;
    const selected = devImages(local, names);
    await withDevImages(ctx, local, selected, values, async (configured) => {
      const started = await compose(ctx, configured, ['up', '-d', '--no-build', ...names], { values, heavy: true, label: 'compose up' });
      if (started.status !== 0) throw failure('STACK_LOCAL_COMPOSE', `docker compose up failed: ${firstLine(started.stderr).slice(0, 200)}`);
    });
    lines.push(...Object.values(selected).map((image) => `published ${image}`));
    const deadline = ctx.now() + timeoutSeconds * 1000;
    for (const name of names) {
      const ready = await serviceReady(ctx, local, name, deadline, deps);
      lines.push(`service ${ready.detail}`);
      if (!ready.ok) throw failure('STACK_LOCAL_SERVICE', `${name} did not become ready in ${timeoutSeconds}s (${ready.detail}); read it with: starci app stack logs --env ${local.env} --service ${name}`);
      if (name === 'storage' && hasComposeService(local, 'storage-init')) lines.push(await runStorageInit(ctx, local, custody, values));
    }
  };
  const dbService = local.database?.service;
  if (only !== undefined) {
    // `--only <service>`: that service alone, ready; the database service also gets its own role and database, so it can be inspected. Nothing is adopted or migrated.
    await bring([only]);
    if (only === dbService) lines.push(await provisionDatabase(ctx, local, custody));
    lines.push(`only ${only}: started; nothing else ran (no adopt, no migrate, no process)`);
    return { ok: true, lines, data: { only } };
  }
  // A service declared `after: migrate` reads an object the migrations create (a change-data-capture reader and its publication): it cannot become
  // ready on an empty database, so it starts once the migrations and the `always` runners ran, and before the seed levels, so it sees their rows.
  const early = local.services.filter((service) => service.after !== 'migrate').map((service) => service.name);
  const late = local.services.filter((service) => service.after === 'migrate').map((service) => service.name);
  let provisioned = false;
  if (dbService !== undefined && early.includes(dbService)) {
    // The database service first, alone: a database restored from elsewhere is adopted before anything else starts, so no service and no migrate meets an unadopted schema.
    await bring([dbService]);
    lines.push(await provisionDatabase(ctx, local, custody), await adopt(ctx, local, custody, deps));
    provisioned = true;
    await bring(early.filter((name) => name !== dbService));
  } else await bring(early);
  lines.push(...(provisioned ? [] : [await provisionDatabase(ctx, local, custody)]), await migrate(ctx, local, custody, deps), ...await grantBetween(ctx, local, custody), ...await seed(ctx, local, custody, 'migrate', 'always'));
  await bring(late);
  lines.push(...await seedLevels(ctx, local, custody), ...await seed(ctx, local, custody, 'migrate', 'once'), ...await clearMovedRoutes(ctx, local, deps), ...await startProcesses(ctx, local, custody, deps, mode));
  lines.push(...await waitReady(ctx, local, timeoutSeconds, advisory));
  lines.push(...await seed(ctx, local, custody, 'ready'));
  lines.push(...await routeTunnel(ctx, local));
  lines.push(...(local.tunnel?.routes ?? []).map((route) => `origin ${route.name} (public): https://${route.host}`));
  lines.push(...local.origins.map((origin) => `origin ${origin.name}: ${origin.url.replaceAll(/\$\{port\.([a-z][a-z0-9-]*)\}/gu, (_whole, name: string) => String(local.ports[name]))}`));
  if (advisory.length > 0) {
    lines.push(`FAIL  ${advisory.join(', ')}: the gallery did not come up; the api, the web and the other services are running (read it with: starci app stack logs --env ${local.env} --service gallery)`);
    return { ok: false, lines, data: { origins: local.origins, failed: advisory } };
  }
  return { ok: true, lines, data: { origins: local.origins } };
}
