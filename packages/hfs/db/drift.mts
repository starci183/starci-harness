// drift.mts - `starci app db drift`: the TypeORM entities of an app against the schema its SQL migrations build.
// The migrations (db/migrations/*.sql, after db/bootstrap.sql when present) are the only DDL and `synchronize` is false, so an entity only
// maps tables that already exist and can drift from them. The verb builds TypeORM's metadata from the app's entity list
// (be/src/modules/platform/database/entities.ts, compiled in-process with the app's own typescript and loaded with the app's own typeorm) through a
// DataSource that never connects, prepares a scratch database (a throwaway container of the pinned StarCi PostgreSQL image,
// or the empty database named by --db-url-env, reached as a superuser) exactly as `app db bootstrap` prepares a
// deployed one (roles, schemas, extensions, shared objects), applies the migrations to it as `db migrate` does (as the database's owner), reads that schema from
// information_schema.columns and pg_catalog, and reports every entity column whose table or column is missing, whose type differs (both
// normalised to PostgreSQL's format_type names) or whose nullability differs, under BE_ENTITY_SCHEMA_DRIFT. Database columns no entity maps
// are fine. Exit 0 is green, 1 is drift (or a migration that does not apply to an empty database), 2 is a refusal: no verdict, which is
// also what a host without Docker gets ("needs a database"), never a green.
// An app that declares engine-owned objects (hfs.json sides.be.engineOwned: base tables, the partitions of one, views by prefix) also has them
// compared with the entity manifest its engine generates (the declaration's `manifest`, app-root relative): the base tables through the
// engine's TypeORM EntitySchemas in the entity list as above, and the partitions, views, CHECK constraints and indexes of the partitions
// against the manifest, both ways (a partition or view the manifest lacks, and one the manifest names that no migration built).
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { runVerb } from '../release/index.mjs';
import type { FlagSpec, SpawnResult, VerbContext, VerbIo, VerbResult } from '../release/index.mjs';
import { failure, refusal } from '../stack/errors.mjs';
import { firstLine, tool } from '../stack/context.mjs';
import { ENTITY_LIST, hasEntityList } from './entity-list.mjs';
import { DB_BASE_IMAGE } from './image.mjs';
import { BOOTSTRAP_FILE } from '../runtime/scripts/hfs/rules/database/database-constants.mjs';
import { bootstrapScript } from './bootstrap.mjs';
import { asOwner } from './migrate.mjs';
import { cdcGrantsSql } from './roles-sql.mjs';
import { chooseDatabase, databasesOf, type DatabaseScope } from '../runtime/scripts/hfs/database/databases.mjs';
import { replaySql } from './role-replay.mjs';
import type { EngineOwned } from '../runtime/scripts/hfs/database/engine-owned.mjs';
import { engineOwnedOk } from '../runtime/scripts/hfs/database/engine-owned.mjs';
import { slash } from '../runtime/scripts/lib/path-key.mjs';

/** The schemas PostgreSQL itself provides: their relations exist in every database, made by no migration. */
const SYSTEM_SCHEMAS: ReadonlySet<string> = new Set(['pg_catalog', 'information_schema']);

export { BOOTSTRAP_FILE };

export const DRIFT_CODE = 'BE_ENTITY_SCHEMA_DRIFT';
const NEEDS_DATABASE = 'DB_DRIFT_NEEDS_DATABASE';
const KEY = /^[A-Z][A-Z0-9_]*$/u;
const MIGRATION = /^\d{14}_[a-z0-9][a-z0-9_-]*\.sql$/u;
const READY_TIMEOUT_MS = 120_000;
const READY_POLL_MS = 500;

// reason: typescript, typeorm and pg are the app's own, loaded by createRequire from its be/ install; their surfaces are not this package's dependencies
type AppModule = any;

/**
 * One entity column as the comparison reads it. `schema` is the one the entity names, else public; `schemaDeclared` says whether the entity named it
 * (an undeclared one resolves as PostgreSQL resolves an unqualified name: pg_catalog first).
 */
export interface EntityColumn { entity: string; schema: string; schemaDeclared: boolean; table: string; column: string; type: string; enumName: string | null; nullable: boolean; view: boolean }
/** One column of the migrated schema, as SCHEMA_SQL answers it. */
export interface SchemaColumn { schema: string; table: string; column: string; type: string; enumName: string | null; nullable: boolean; view: boolean }
/** One drift finding. */
export interface DriftFinding { code: string; level: 'error'; kind: string; entity: string; schema: string; table: string; column: string; message: string; expected?: unknown; actual?: unknown }
/** A connection of the scratch database, with how to stop it. */
interface Scratch { connection: Record<string, unknown>; stop: () => void; how: string }

const needsDatabase = (reason: string): Error => refusal(NEEDS_DATABASE, `needs a database: ${reason}`);

/* ---- the entity side */

/** The be/tsconfig.json `paths` as [prefix, absolute target prefix] pairs (only `name/*` -> `dir/*` forms, the canon's). */
function aliases(ts: AppModule, root: string): [string, string][] {
  const file = path.join(root, 'be', 'tsconfig.json');
  if (!fs.existsSync(file)) return [];
  const { config } = ts.readConfigFile(slash(file), ts.sys.readFile);
  const options = config?.compilerOptions ?? {};
  const base = path.resolve(path.dirname(file), options.baseUrl ?? '.');
  return (Object.entries(options.paths ?? {}) as [string, string[] | undefined][]).flatMap(([pattern, targets]): [string, string][] => (pattern.endsWith('/*') && targets?.[0]?.endsWith('/*')
    ? [[pattern.slice(0, -1), path.resolve(base, targets[0].slice(0, -1))]] : []));
}

/** The source file a relative or aliased specifier names (exact, .ts, .js -> .ts, /index.ts), or null for a package. */
function sourceFile(specifier: string, from: string, pairs: readonly [string, string][]): string | null {
  const alias = pairs.find(([prefix]) => specifier.startsWith(prefix));
  const target: string | null = alias ? path.join(alias[1], specifier.slice(alias[0].length))
    : specifier.startsWith('.') ? path.resolve(path.dirname(from), specifier) : null;
  if (!target) return null;
  const candidates = [target, `${target}.ts`, target.replace(/\.js$/u, '.ts'), path.join(target, 'index.ts')];
  return candidates.find((file) => fs.existsSync(file) && fs.statSync(file).isFile()) ?? null;
}

/** The slice of Node's CommonJS loader internals the `.ts` hook touches: the extension table and a module's `_compile`. */
interface CjsLoader {
  _extensions: Record<string, ((module: { _compile(code: string, filename: string): void }, filename: string) => void) | undefined>;
}

/**
 * Requires the entity list with a `.ts` loader that transpiles each source file with the app's typescript (CommonJS, legacy decorators and
 * their design metadata, as Nest compiles them) and points every relative or aliased require at its source file. The previous loader is
 * restored afterwards.
 */
function requireEntityList(ts: AppModule, appRequire: NodeJS.Require, root: string): unknown {
  const pairs = aliases(ts, root);
  // reason: Module._extensions and Module#_compile are Node internals the loader hook needs; they are not in @types/node, so the table is
  // read by name and its shape stated by the declaration.
  const extensions: CjsLoader['_extensions'] = Reflect.get(Module, '_extensions');
  const previous = extensions['.ts'];
  extensions['.ts'] = (module, filename) => {
    const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true, emitDecoratorMetadata: true,
      esModuleInterop: true, useDefineForClassFields: false } });
    const code = outputText.replace(/require\("([^"]+)"\)/gu, (call: string, specifier: string) => {
      const file = sourceFile(specifier, filename, pairs);
      return file ? `require(${JSON.stringify(file)})` : call;
    });
    module._compile(code, filename);
  };
  try { return appRequire(path.join(root, ENTITY_LIST)); }
  finally {
    if (previous) extensions['.ts'] = previous;
    else delete extensions['.ts'];
  }
}

/** The entity classes an entity-list module exports: every class, directly or inside an exported array, once. */
// A TypeORM `EntitySchema` instance (the engine's base tables are declared as schemas, not classes) is an entity source like a class.
const isEntitySource = (value: unknown): value is Function => typeof value === 'function' || (typeof value === 'object' && value !== null && value.constructor?.name === 'EntitySchema');
const entityClasses = (exports: unknown): Function[] => [...new Set((Object.values((exports ?? {}) as object) as unknown[]).flat(Infinity).filter(isEntitySource))];

/** PostgreSQL spellings TypeORM's normalizeType passes through unchanged, mapped to the name format_type answers. */
const PG_ALIASES = new Map([['serial', 'integer'], ['serial4', 'integer'], ['bigserial', 'bigint'], ['serial8', 'bigint'], ['smallserial', 'smallint'],
  ['serial2', 'smallint'], ['bool', 'boolean'], ['int', 'integer'], ['float', 'double precision'], ['dec', 'numeric']]);

/** One entity column as the comparison reads it: { entity, schema, table, column, type, enumName, nullable, view }. */
function entityColumn(driver: AppModule, metadata: AppModule, column: AppModule): EntityColumn {
  const base = String(driver.normalizeType(column)).toLowerCase();
  const type = `${PG_ALIASES.get(base) ?? base}${column.isArray ? '[]' : ''}`;
  const declared = metadata.schema ?? driver.options.schema;
  return { entity: metadata.name, schema: declared ?? 'public', schemaDeclared: declared !== undefined, table: metadata.tableName, column: column.databaseName,
    type, enumName: column.enumName ?? null, nullable: column.isNullable === true, view: metadata.tableType === 'view' };
}

/**
 * The columns of every entity the app's entity list names, from TypeORM's own metadata: a postgres DataSource with synchronize false is
 * built and its metadata derived (buildMetadatas), never initialized, so no connection is opened. typeorm, its pg driver and typescript are
 * the app's (resolved from be/); an app without them gets no verdict.
 */
export async function loadEntityColumns(appRoot: string): Promise<EntityColumn[]> {
  const root = path.resolve(appRoot);
  const appRequire = createRequire(path.join(root, 'be', 'package.json'));
  const load = (name: string): AppModule => {
    try { return appRequire(name); } catch { throw needsDatabase(`the app's ${name} is not installed (npm ci first)`); }
  };
  const ts = load('typescript');
  load('reflect-metadata');
  const { DataSource } = load('typeorm');
  load('pg');
  const entities = entityClasses(requireEntityList(ts, appRequire, root));
  if (entities.length === 0) return [];
  const source = new DataSource({ type: 'postgres', synchronize: false, migrationsRun: false, entities });
  try { await source.buildMetadatas(); } catch (error) { throw refusal('DB_DRIFT_ENTITIES_INVALID', `TypeORM refuses the entity list: ${firstLine((error as Error).message)}`); }
  return source.entityMetadatas.flatMap((metadata: AppModule) => metadata.columns.filter((column: AppModule) => !column.isVirtual && !column.isVirtualProperty)
    .map((column: AppModule) => entityColumn(source.driver, metadata, column)));
}

/* ---- the schema side */

/** Every column of the scratch schema with its format_type spelling (enums as `enum`, domains as their base type) and nullability. */
export const SCHEMA_SQL = `select c.table_schema as "schema", c.table_name as "table", c.column_name as "column", c.is_nullable = 'YES' as "nullable",
  case when t.typtype = 'e' then 'enum' when e.typtype = 'e' then 'enum[]' when t.typtype = 'd' then pg_catalog.format_type(t.typbasetype, null)
    else pg_catalog.format_type(a.atttypid, null) end as "type",
  case when t.typtype = 'e' then t.typname when e.typtype = 'e' then e.typname end as "enumName",
  cl.relkind in ('v', 'm') as "view"
from information_schema.columns c
join pg_catalog.pg_namespace n on n.nspname = c.table_schema
join pg_catalog.pg_class cl on cl.relnamespace = n.oid and cl.relname = c.table_name
join pg_catalog.pg_attribute a on a.attrelid = cl.oid and a.attname = c.column_name and a.attnum > 0 and not a.attisdropped
join pg_catalog.pg_type t on t.oid = a.atttypid
left join pg_catalog.pg_type e on e.oid = t.typelem and t.typcategory = 'A'
where c.table_schema not in (${[...SYSTEM_SCHEMAS].map((schema) => `'${schema}'`).join(', ')})`;

/** The relations of pg_catalog, which PostgreSQL searches before the search_path for every unqualified name. */
export const SYSTEM_RELATIONS_SQL = `select c.relname as "name" from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'pg_catalog' and c.relkind in ('r', 'p', 'v', 'm', 'f')`;

/** The partitions, views, CHECK constraints local to their table (a partition inherits its parent's CHECKs: conislocal is false there) and non-inherited indexes of schema public, for the engine-owned comparison. */
export const CATALOG_SQL = {
  partitions: `select c.relname as "name", p.relname as "parent" from pg_catalog.pg_inherits i join pg_catalog.pg_class c on c.oid = i.inhrelid
    join pg_catalog.pg_class p on p.oid = i.inhparent join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p')`,
  views: `select c.relname as "name" from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('v', 'm')`,
  checks: `select cl.relname as "relation", con.conname as "name" from pg_catalog.pg_constraint con join pg_catalog.pg_class cl on cl.oid = con.conrelid
    join pg_catalog.pg_namespace n on n.oid = cl.relnamespace where n.nspname = 'public' and con.contype = 'c' and con.conislocal`,
  indexes: `select t.relname as "relation", i.relname as "name" from pg_catalog.pg_index x join pg_catalog.pg_class i on i.oid = x.indexrelid join pg_catalog.pg_class t on t.oid = x.indrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace left join pg_catalog.pg_inherits h on h.inhrelid = i.oid where n.nspname = 'public' and not x.indisprimary and h.inhrelid is null`,
};

/** What the migrated schema holds that the engine manifest describes. */
export interface EngineCatalog {
  partitions: { name: string; parent: string }[];
  views: { name: string }[];
  checks: { relation: string; name: string }[];
  indexes: { relation: string; name: string }[];
}

/** What `migratedSchema` reads: the columns, the SQL files applied, how the database was reached, the engine catalog and the pg_catalog relation names. */
export interface MigratedSchema { columns: SchemaColumn[]; files?: string[]; how?: string; catalog?: EngineCatalog; systemRelations?: string[] }

const PUBLIC_RELATIONS_SQL = `select count(*)::int as "count" from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')`;

/** The databases hfs.json declares (an app that declares none is refused: there is no default database). */
function declaredIn(root: string): DatabaseScope[] {
  let declaration: unknown = null;
  try { declaration = JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')); } catch { declaration = null; }
  const declared = databasesOf(declaration);
  const problem = chooseDatabase(declared).problem;
  if (declared.length === 0 && problem) throw refusal(problem.code, problem.message);
  return declared;
}

/**
 * The SQL files the scratch database receives, in order: db/bootstrap.sql when present, then the active migrations of each declared database (its own chain
 * by stamp, db/migrations/<name>/, databases in declaration order). Every database's chain is replayed, each in its own schema, so the entities of every one
 * are checked against the schema its migrations build.
 */
export function migrationFiles(root: string): string[] {
  const migrations = declaredIn(root).flatMap((database) => {
    const dir = path.join(root, database.migrationsDir);
    if (!fs.existsSync(dir)) throw refusal('DB_DRIFT_NO_MIGRATIONS', `${database.migrationsDir}/ is missing: the migrations are the schema the entities of ${database.name} are checked against`);
    return fs.readdirSync(dir).filter((name) => MIGRATION.test(name)).sort().map((name) => `${database.migrationsDir}/${name}`);
  });
  return [...(fs.existsSync(path.join(root, BOOTSTRAP_FILE)) ? [BOOTSTRAP_FILE] : []), ...migrations];
}

/** Starts the pinned PostgreSQL image on a loopback port. A Docker failure yields no verdict. */
function startScratch(ctx: VerbContext): Scratch {
  const docker = (args: string[], env?: Record<string, string>): SpawnResult => tool(ctx, 'docker', args, { env: { ...ctx.env, ...env } });
  const probe = docker(['version', '--format', '{{.Server.Version}}']);
  if (probe.error || probe.status !== 0) throw needsDatabase('Docker is not available on this host; start it, or pass --db-url-env naming an empty database');
  const password = randomBytes(18).toString('hex');
  const name = `starci-db-drift-${randomBytes(6).toString('hex')}`;
  const run = docker(['run', '-d', '--rm', '--name', name, '--label', 'starci.db-drift=1', '-e', 'POSTGRES_PASSWORD', '-p', '127.0.0.1::5432', DB_BASE_IMAGE], { POSTGRES_PASSWORD: password });
  const stop = () => { docker(['rm', '-f', '-v', name]); };
  if (run.status !== 0) { stop(); throw needsDatabase(`docker could not start ${DB_BASE_IMAGE}: ${firstLine(run.stderr)}`); }
  const port = docker(['port', name, '5432/tcp']);
  const match = /:(\d+)\s*$/mu.exec(String(port.stdout ?? '').split('\n')[0] as string);
  if (port.status !== 0 || !match) { stop(); throw needsDatabase('docker published no port for the scratch database'); }
  return { connection: { host: '127.0.0.1', port: Number(match[1]), user: 'postgres', password, database: 'postgres' }, stop, how: `scratch container of ${DB_BASE_IMAGE}` };
}

/** Connects with the app's pg, retrying while a fresh container is still initialising; gives up after READY_TIMEOUT_MS. */
async function connect(ctx: VerbContext, Client: new (connection: Record<string, unknown>) => AppModule, connection: Record<string, unknown>, retry: boolean): Promise<AppModule> {
  const started = ctx.now();
  for (;;) {
    const client = new Client(connection);
    client.on('error', () => {});
    try {
      await client.connect();
      await client.query('select 1');
      return client;
    } catch (error) {
      await client.end().catch(() => {});
      if (!retry || ctx.now() - started > READY_TIMEOUT_MS) throw needsDatabase(`the database did not accept a connection (${firstLine((error as Error).message)})`);
      await ctx.sleep(READY_POLL_MS);
    }
  }
}

/**
 * The scratch database is prepared the way a deployed one is: the superuser step of `starci app db bootstrap` (the one `bootstrapScript`, no copy) makes the four
 * roles of every declared database, its schema and grants, the declared extensions and the shared objects of db/bootstrap.sql, once, as the superuser the client
 * is connected as. The migrations then run as `db migrate` runs them (`asOwner`), and the cdc grants follow the last file of a database.
 */
async function bootstrapScratch(client: AppModule, root: string, databases: readonly DatabaseScope[], scrub: (text: unknown) => string): Promise<void> {
  const { sql } = bootstrapScript(root, { scopes: [...databases], server: 'scratch' }, {});
  try { await client.query(sql); }
  catch (error) { throw failure('DB_DRIFT_BOOTSTRAP_FAILED', `the roles and shared objects of the scratch database could not be made (the database must be reached as a superuser, as \`starci app db bootstrap\` needs): ${scrub(firstLine((error as Error).message))}`); }
}

/**
 * The columns of the migrated schema: a scratch database (a container of the app's db image, or the empty database `urlEnv` names, reached as a superuser)
 * is bootstrapped (bootstrapScratch), then receives every active migration as its database's owner, each file in one transaction, then is read with
 * SCHEMA_SQL. A file that does not apply to an empty database is a red result of its own (DB_DRIFT_MIGRATION_FAILED). The container is removed in every case.
 */
export async function migratedSchema(ctx: VerbContext, appRoot: string, { urlEnv }: { urlEnv?: string | undefined } = {}): Promise<MigratedSchema> {
  const root = path.resolve(appRoot);
  const files = migrationFiles(root);
  let Client: new (connection: Record<string, unknown>) => AppModule;
  try { ({ Client } = createRequire(path.join(root, 'be', 'package.json'))('pg')); } catch { throw needsDatabase('the app\'s pg is not installed (npm ci first)'); }
  let scratch: Scratch;
  let secrets: string[] = [];
  if (urlEnv !== undefined) {
    if (!KEY.test(urlEnv)) throw refusal('DB_USAGE', '--db-url-env must name an UPPER_CASE environment variable');
    const value = ctx.env[urlEnv];
    if (typeof value !== 'string' || !/^postgres(?:ql)?:\/\//u.test(value)) throw needsDatabase(`${urlEnv} holds no postgres connection URL`);
    secrets = [value];
    scratch = { connection: { connectionString: value }, stop: () => {}, how: `the database ${urlEnv} names` };
  } else scratch = startScratch(ctx);
  const scrub = (text: unknown): string => secrets.reduce((out, secret) => out.replaceAll(secret, '[value]'), String(text));
  let client: AppModule;
  try {
    client = await connect(ctx, Client, scratch.connection, urlEnv === undefined);
    if (urlEnv !== undefined) {
      const { rows: [{ count }] } = await client.query(PUBLIC_RELATIONS_SQL);
      if (count > 0) throw refusal('DB_DRIFT_TARGET_NOT_EMPTY', `the database ${urlEnv} names already holds ${count} relation(s) in public; drift migrates an empty scratch database itself`);
    }
    const databases = declaredIn(root);
    await bootstrapScratch(client, root, databases, scrub);
    for (const database of databases) {
      const own = files.filter((file) => path.posix.dirname(file) === database.migrationsDir);
      for (const file of own) {
        // A migration is replayed as `db migrate` applies it: one transaction, as the owner, inside the schema of its own database.
        try {
          await client.query('begin');
          await client.query(asOwner(database).sql);
          await client.query(`set local search_path to "${database.schema}", public`);
          await client.query(replaySql(database, path.basename(file), fs.readFileSync(path.join(root, file))));
          if (file === own.at(-1) && database.cdc !== null) await client.query(cdcGrantsSql(database.cdc));
          await client.query('commit');
        } catch (error) {
          await client.query('rollback').catch(() => {});
          throw failure('DB_DRIFT_MIGRATION_FAILED', `${file} does not apply to an empty database: ${scrub(firstLine((error as Error).message))}`);
        }
      }
    }
    const { rows } = await client.query(SCHEMA_SQL);
    const catalog: EngineCatalog = {
      partitions: (await client.query(CATALOG_SQL.partitions)).rows, views: (await client.query(CATALOG_SQL.views)).rows,
      checks: (await client.query(CATALOG_SQL.checks)).rows, indexes: (await client.query(CATALOG_SQL.indexes)).rows,
    };
    const systemRelations = (await client.query(SYSTEM_RELATIONS_SQL)).rows.map((row: { name: string }) => row.name);
    return { columns: rows.map((row: SchemaColumn) => ({ ...row, type: String(row.type).toLowerCase() })), files, how: scratch.how, catalog, systemRelations };
  } finally {
    await client?.end().catch(() => {});
    scratch.stop();
  }
}

/* ---- the comparison */

const key = (...parts: string[]): string => parts.join('\u0000');

/**
 * A type name without the schema format_type qualifies it with when that schema is off the search_path (`extensions.halfvec` -> `halfvec`): an
 * entity names the bare type, which is all TypeORM accepts.
 */
export const bareType = (type: string): string => type.replace(/^(?:"(?:[^"]|"")+"|[a-z_][a-z0-9_$]*)\./u, '');

/**
 * The schema an entity column's table lives in: the one the entity names, else the one PostgreSQL resolves the unqualified name to, pg_catalog
 * when it holds a relation of that name (it is searched before the search_path), else public.
 */
const resolvedSchema = (column: EntityColumn, systemRelations: ReadonlySet<string>): string =>
  (!column.schemaDeclared && systemRelations.has(column.table) ? 'pg_catalog' : column.schema);

/**
 * The drift findings of `entityColumns` against `schemaColumns` ({schema, table, column, type, enumName, nullable, view} each): a missing
 * table once per entity, then per column a missing column, a type mismatch (an enum matches an enum, by name when the entity names one; a
 * schema-qualified type compares bare) and, outside views, a nullability mismatch. Schema columns no entity maps are not findings. A table of
 * a system schema (SYSTEM_SCHEMAS), named by the entity or reached unqualified in pg_catalog (`systemRelations`), is PostgreSQL's own: no
 * migration makes it, so it is not compared.
 */
export function compareSchema(entityColumns: readonly EntityColumn[], schemaColumns: readonly SchemaColumn[], systemRelations: readonly string[] = []): DriftFinding[] {
  const system = new Set(systemRelations);
  const tables = new Set(schemaColumns.map((column) => key(column.schema, column.table)));
  const columns = new Map(schemaColumns.map((column) => [key(column.schema, column.table, column.column), column]));
  const findings: DriftFinding[] = [];
  const missingTables = new Set<string>();
  const found = (column: EntityColumn, kind: string, message: string, extra: Record<string, unknown> = {}): void => { findings.push({ code: DRIFT_CODE, level: 'error', kind, entity: column.entity,
    schema: column.schema, table: column.table, column: column.column, message: `${column.entity} ${column.schema}.${column.table}${kind === 'missing-table' ? '' : `.${column.column}`}: ${message}`, ...extra }); };
  for (const column of entityColumns) {
    if (SYSTEM_SCHEMAS.has(resolvedSchema(column, system))) continue;
    const table = key(column.schema, column.table);
    if (!tables.has(table)) {
      if (!missingTables.has(table)) found(column, 'missing-table', 'the table is missing from the migrated schema');
      missingTables.add(table);
      continue;
    }
    const actual = columns.get(key(column.schema, column.table, column.column));
    if (!actual) { found(column, 'missing-column', 'the column is missing from the migrated schema'); continue; }
    const actualType = bareType(actual.type);
    const sameEnum = column.type === actualType && actualType.startsWith('enum') && (!column.enumName || column.enumName === actual.enumName);
    const typeMatches = actualType.startsWith('enum') ? sameEnum : column.type === actualType;
    if (!typeMatches) {
      const name = (type: string, enumName: string | null): string => (type.startsWith('enum') && enumName ? `${type} ${enumName}` : type);
      found(column, 'type-mismatch', `type mismatch: entity ${name(column.type, column.enumName)}, schema ${name(actualType, actual.enumName)}`,
        { expected: column.type, actual: actualType });
    }
    if (!actual.view && !column.view && column.nullable !== actual.nullable) {
      found(column, 'nullable-mismatch', `nullability mismatch: entity ${column.nullable ? 'nullable' : 'not null'}, schema ${actual.nullable ? 'nullable' : 'not null'}`,
        { expected: column.nullable, actual: actual.nullable });
    }
  }
  return findings;
}

/* ---- the engine-owned comparison */

/** One entity of the engine manifest: its partition, its typed view when it has one, and the names of the CHECK constraints and indexes of its partition. */
export interface ManifestEntity { entity: string; partition: string; view?: string; checks?: string[]; indexes?: string[] }
/** The manifest the engine generates from its entity declarations. */
export interface EntityManifest { version: 1; entities: ManifestEntity[] }

const nameList = (value: unknown): boolean => value === undefined || (Array.isArray(value) && value.every((item) => typeof item === 'string' && /^[a-z_][a-z0-9_]*$/u.test(item)));
const isManifest = (value: unknown): value is EntityManifest => {
  if (typeof value !== 'object' || value === null || (value as { version?: unknown }).version !== 1) return false;
  const entities = (value as { entities?: unknown }).entities;
  return Array.isArray(entities) && entities.every((item) => typeof item === 'object' && item !== null && typeof item.entity === 'string' && typeof item.partition === 'string'
    && (item.view === undefined || typeof item.view === 'string') && nameList(item.checks) && nameList(item.indexes));
};

/** The engine-owned declaration of hfs.json sides.be.engineOwned, or undefined when the app declares none; a malformed one is a refusal. */
export function readEngineOwned(root: string): EngineOwned | undefined {
  const file = path.join(root, 'hfs.json');
  if (!fs.existsSync(file)) return undefined;
  let declared: unknown;
  try { declared = JSON.parse(fs.readFileSync(file, 'utf8'))?.sides?.be?.engineOwned; } catch { return undefined; }
  if (declared === undefined) return undefined;
  if (!engineOwnedOk(declared)) throw refusal('DB_DRIFT_ENGINE_DECLARATION', 'hfs.json sides.be.engineOwned is malformed');
  return declared as EngineOwned;
}

/** The entity manifest the declaration names; a missing or malformed one is no verdict, never a green. */
export function readEntityManifest(root: string, engine: EngineOwned): EntityManifest {
  const file = path.join(root, engine.manifest);
  if (!fs.existsSync(file)) throw refusal('DB_DRIFT_NO_MANIFEST', `${engine.manifest} is missing: generate the entity manifest with the engine's entities command, the declarations the partitions and views are compared with`);
  let manifest: unknown;
  try { manifest = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw refusal('DB_DRIFT_NO_MANIFEST', `${engine.manifest} is not valid JSON`); }
  if (!isManifest(manifest)) throw refusal('DB_DRIFT_NO_MANIFEST', `${engine.manifest} must be { version: 1, entities: [{ entity, partition, view?, checks?, indexes? }] }`);
  return manifest;
}

/**
 * The drift findings of the engine manifest against the migrated catalog, both ways: a partition of the engine's parent table, a view named
 * by the engine's view prefix, a CHECK constraint or an index of a partition that the manifest does not declare, and a declared one the
 * migrations did not build (a declaration with no partition is a finding as much as a partition with no declaration).
 */
export function compareEngineCatalog(engine: EngineOwned, manifest: EntityManifest, catalog: EngineCatalog): DriftFinding[] {
  const findings: DriftFinding[] = [];
  const found = (kind: string, name: string, message: string): void => { findings.push({ code: DRIFT_CODE, level: 'error', kind, entity: engine.partitionsOf, schema: 'public', table: name, column: '', message: `${name}: ${message}` }); };
  const prefix = engine.views.slice(0, -1);
  const partitions = new Set(catalog.partitions.filter((item) => item.parent === engine.partitionsOf).map((item) => item.name));
  const views = new Set(catalog.views.map((item) => item.name).filter((name) => name.startsWith(prefix)));
  const declaredPartitions = new Set(manifest.entities.map((item) => item.partition));
  const declaredViews = new Set(manifest.entities.flatMap((item) => (item.view ? [item.view] : [])));
  for (const name of [...partitions].sort()) if (!declaredPartitions.has(name)) found('partition-undeclared', name, `partition of ${engine.partitionsOf} no entity declares in ${engine.manifest}`);
  for (const name of [...declaredPartitions].sort()) if (!partitions.has(name)) found('partition-missing', name, `declared in ${engine.manifest} but no migration creates this partition of ${engine.partitionsOf}`);
  for (const name of [...views].sort()) if (!declaredViews.has(name)) found('view-undeclared', name, `view no entity declares in ${engine.manifest}`);
  for (const name of [...declaredViews].sort()) if (!views.has(name)) found('view-missing', name, `declared in ${engine.manifest} but no migration creates this view`);
  for (const entity of manifest.entities) {
    if (!partitions.has(entity.partition)) continue;
    for (const [list, rows, noun] of [[entity.checks ?? [], catalog.checks, 'CHECK constraint'], [entity.indexes ?? [], catalog.indexes, 'index']] as const) {
      const actual = new Set(rows.filter((row) => row.relation === entity.partition).map((row) => row.name));
      const kind = noun === 'index' ? 'index' : 'check';
      for (const name of [...actual].sort()) if (!list.includes(name)) found(`${kind}-undeclared`, `${entity.partition}.${name}`, `${noun} the manifest does not declare for entity ${entity.entity}`);
      for (const name of [...list].sort()) if (!actual.has(name)) found(`${kind}-missing`, `${entity.partition}.${name}`, `${noun} declared for entity ${entity.entity} but not built by the migrations`);
    }
  }
  return findings;
}

/**
 * `starci app db drift`. options: { urlEnv, entityColumns(root), schema(ctx, root, { urlEnv }) }, the last two seams for specs. An app with
 * no entity list is green with nothing to compare.
 */
export async function driftCheck(ctx: VerbContext, options: {
  urlEnv?: string | undefined; entityColumns?: (root: string) => Promise<EntityColumn[]> | EntityColumn[];
  schema?: (ctx: VerbContext, root: string, flags: { urlEnv?: string | undefined }) => Promise<MigratedSchema>;
} = {}): Promise<VerbResult> {
  const root = path.resolve(ctx.cwd);
  const engine = readEngineOwned(root);
  const manifest = engine ? readEntityManifest(root, engine) : undefined;
  if (!hasEntityList(root) && !engine) return { ok: true, lines: [`no entity list (${ENTITY_LIST}): nothing to compare`], data: { entities: 0, columns: 0, findings: [] } };
  const entityColumns = hasEntityList(root) ? await (options.entityColumns ?? loadEntityColumns)(root) : [];
  const schema = await (options.schema ?? migratedSchema)(ctx, root, { urlEnv: options.urlEnv });
  const empty: EngineCatalog = { partitions: [], views: [], checks: [], indexes: [] };
  const findings = [...compareSchema(entityColumns, schema.columns, schema.systemRelations), ...(engine && manifest ? compareEngineCatalog(engine, manifest, schema.catalog ?? empty) : [])];
  const entities = new Set(entityColumns.map((column) => column.entity)).size;
  const head = `${entities} entit${entities === 1 ? 'y' : 'ies'}, ${entityColumns.length} column(s) against ${schema.files?.length ?? 0} SQL file(s) applied to ${schema.how ?? 'the schema'}`;
  const lines = [head, ...findings.map((finding) => `${DRIFT_CODE} ${finding.message}`),
    findings.length === 0 ? 'green: every entity column matches the migrated schema' : `red: ${findings.length} drift finding(s)`];
  return { ok: findings.length === 0, lines, data: { entities, columns: entityColumns.length, files: schema.files ?? [], findings } };
}

/** Entry of the verb: `starci app db drift [--db-url-env NAME] [--json] [--cwd <dir>]`. */
/** The flags of `starci app db drift`; the parser refuses every other. */
export const SPEC: FlagSpec = { boolean: ['--json'], value: ['--db-url-env'] };

export function dbDriftMain(argv: string[], io: VerbIo = {}): Promise<number> {
  return runVerb({ label: 'starci app db drift', name: 'db drift', code: 'DB_USAGE', io, argv,
    spec: SPEC,
    run: (ctx, flags, positional) => {
      if (positional.length) throw refusal('DB_USAGE', 'drift takes flags only');
      return driftCheck(ctx, { urlEnv: flags['db-url-env'] as string | undefined });
    } });
}
