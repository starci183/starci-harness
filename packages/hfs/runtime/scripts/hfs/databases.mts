// databases.mts - the databases an app declares BY NAME (contexts/code/be/persistence.md BE-PERSISTENCE-27, R454): hfs.json `databases` holds
//   "databases": { "core": { "schema": "public", "apps": ["api", "mcp"] }, "licensing": { "schema": "licensing", "apps": ["license"] } }
// one entry per database: its name (kebab-case), the schema it lives in and the be apps that connect to it. Nothing is hard-coded: no database is
// called `primary`, and an app with a back end that has a database declares them all here. Per database `<N>` (the name in UPPER_SNAKE) the
// environment holds `<N>_DB_URL`, `<N>_DB_SCHEMA`, `<N>_DB_POOL_MAX` and `<N>_DB_ACQUIRE_TIMEOUT`; its migrations are `db/migrations/<name>/`,
// its archive `db/migrations/<name>/archive/`, its held-back contract migrations `db/pending/<name>/`, and its ledger a table of its own.
// Pure and dependency-free: the declaration shape and the derived names that the tree rule (rules/databases.mts), the slot resolver (slots.mts),
// the migration rules (rules/database-constants.mts) and the migrate runner (db/migrate.mts) all read.
import { isPlainObject } from '../../engine/plain-object.mjs';
import { DEFAULT_ROLE_PATTERN, rolePatternProblem, rolesCollisionProblems, rolesOverrideProblems, rolesWith } from './db-roles.mjs';
import type { DatabaseRoles, RoleOverrides } from './db-roles.mjs';
import { cdcRoleOf } from './db-roles.mjs';

/** The top-level key of hfs.json that declares the databases, and the name of the declared list the slots under `db/migrations/` read (`declaredBy`). */
export const DATABASES_KEY = 'databases';
/** A database name: kebab-case, the folder name of its migrations and the source of its environment prefix. */
export const DATABASE_NAME = /^(?!archive$)[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
/** A schema name of PostgreSQL as an app declares it. */
export const DATABASE_SCHEMA = /^[a-z_][a-z0-9_]*$/u;
/** The four environment keys of a database, as the suffixes after `<N>_DB_`. */
export const DATABASE_KEY_SUFFIXES = Object.freeze(['URL', 'SCHEMA', 'POOL_MAX', 'ACQUIRE_TIMEOUT'] as const);
/** The folder every database's migrations live under. */
export const DATABASES_MIGRATIONS = 'db/migrations';
/** The folder every database's held-back contract migrations live under. */
export const DATABASES_PENDING = 'db/pending';
/** The schema that holds every ledger of the migrate runner: one table per database. */
export const LEDGER_SCHEMA = 'starci_migrations';

/** One database as hfs.json declares it. */
export interface DeclaredDatabase { readonly name: string; readonly schema: string; readonly apps: readonly string[]; /** The `roles` override of the entry (db-roles.mts), when it declares one. */ readonly roles?: RoleOverrides; /** Extensions only a superuser may create (hfs.json `extensions`), created by the bootstrap in schema `extensions`. */ readonly extensions?: readonly string[]; /** Tables read by change data capture (hfs.json `cdc.tables`): the database then has a fifth role, `<db>_cdc`. */ readonly cdcTables?: readonly string[] }

/** One database with every name derived from it. */
export interface DatabaseScope extends DeclaredDatabase {
  /** Reviewed legacy role statement, bound to one unchanged migration of this database. */
  readonly bootstrapRoleReplay?: { readonly file: string; readonly sha256: string };
  /** The upper-snake name: `licensing` gives `LICENSING`. */
  readonly prefix: string;
  /** The environment keys: `LICENSING_DB_URL` and the three beside it. */
  readonly keys: Readonly<{ url: string; schema: string; poolMax: string; acquireTimeout: string }>;
  /** `db/migrations/<name>`. */
  readonly migrationsDir: string;
  /** `db/migrations/<name>/archive`. */
  readonly archiveDir: string;
  /** `db/pending/<name>`. */
  readonly pendingDir: string;
  /** The ledger table that records the applied migrations of this database: `starci_migrations.<name>`, quoted as SQL. */
  readonly ledger: string;
  /** The four roles of this database (db-roles.mts): `<name>_owner`, `_migrator`, `_app`, `_readonly`, with the entry's `roles` override applied. */
  readonly roles: DatabaseRoles;
  /** The extensions the superuser bootstrap creates in schema `extensions` (a migration never creates a non-trusted one). */
  readonly extensions: readonly string[];
  /** The change-data-capture reader of this database (`databases.<name>.cdc`): its role and the tables, schema-qualified, it may SELECT; null when the database declares none. */
  readonly cdc: { readonly role: string; readonly tables: readonly string[] } | null;
}

/** The upper-snake prefix of a database name. */
export const databasePrefix = (name: string): string => name.toUpperCase().replaceAll('-', '_');

/** Every name derived from one declared database. */
export function databaseScope(database: DeclaredDatabase, rolePattern: string = DEFAULT_ROLE_PATTERN): DatabaseScope {
  const prefix = databasePrefix(database.name);
  return Object.freeze({
    ...database,
    prefix,
    keys: Object.freeze({ url: `${prefix}_DB_URL`, schema: `${prefix}_DB_SCHEMA`, poolMax: `${prefix}_DB_POOL_MAX`, acquireTimeout: `${prefix}_DB_ACQUIRE_TIMEOUT` }),
    migrationsDir: `${DATABASES_MIGRATIONS}/${database.name}`,
    archiveDir: `${DATABASES_MIGRATIONS}/${database.name}/archive`,
    pendingDir: `${DATABASES_PENDING}/${database.name}`,
    ledger: `${LEDGER_SCHEMA}."${database.name}"`,
    roles: rolesWith(database.name, database.roles, rolePattern),
    extensions: Object.freeze([...(database.extensions ?? [])]),
    cdc: database.cdcTables === undefined ? null : Object.freeze({ role: cdcRoleOf(database.name, database.roles, rolePattern), tables: Object.freeze(database.cdcTables.map((table) => (table.includes('.') ? table : `${database.schema}.${table}`))) }),
  });
}

/** A proof identifies a single ordinary migration basename and its exact original bytes. */
function validReplay(value: unknown): value is NonNullable<DatabaseScope['bootstrapRoleReplay']> {
  if (!isPlainObject(value)) return false;
  const proof = value as Record<string, unknown>;
  return Object.keys(proof).length === 2 && typeof proof.file === 'string' && /^\d{14}_[a-z0-9-]+\.sql$/u.test(proof.file)
    && typeof proof.sha256 === 'string' && /^[a-f0-9]{64}$/u.test(proof.sha256);
}

/** The databases a parsed hfs.json declares, in declaration order, each with its derived names (empty when it declares none or declares them badly). */
export function databasesOf(declaration: unknown): DatabaseScope[] {
  const block = isPlainObject(declaration) ? (declaration as Record<string, unknown>)[DATABASES_KEY] : undefined;
  if (!isPlainObject(block)) return [];
  const declaredPattern = (declaration as { db?: { rolePattern?: unknown } }).db?.rolePattern;
  const pattern = typeof declaredPattern === 'string' && rolePatternProblem(declaredPattern) === null ? declaredPattern : DEFAULT_ROLE_PATTERN;
  return Object.entries(block as Record<string, unknown>)
    .filter(([name, entry]) => DATABASE_NAME.test(name) && isPlainObject(entry))
    .map(([name, entry]) => {
      const { schema, apps, roles, extensions, cdc } = entry as { schema?: unknown; apps?: unknown; roles?: unknown; extensions?: unknown; cdc?: { tables?: unknown } };
      const names = (value: unknown): string[] | undefined => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined);
      const cdcTables = isPlainObject(cdc) ? names(cdc.tables) ?? [] : undefined;
      // A malformed `roles` block is a shape problem (databasesShapeProblems); the scope keeps the valid names so the other rules still read it.
      const overrides = isPlainObject(roles) ? Object.fromEntries(Object.entries(roles as Record<string, unknown>).filter(([, value]) => typeof value === 'string')) as RoleOverrides : undefined;
      const scope = databaseScope({ name, schema: typeof schema === 'string' ? schema : '', apps: Array.isArray(apps) ? apps.filter((app): app is string => typeof app === 'string') : [], ...(overrides === undefined ? {} : { roles: overrides }), ...(names(extensions) === undefined ? {} : { extensions: names(extensions) as string[] }), ...(cdcTables === undefined ? {} : { cdcTables }) }, pattern);
      const proof = (entry as Record<string, unknown>).bootstrapRoleReplay;
      return validReplay(proof) ? Object.freeze({ ...scope, bootstrapRoleReplay: proof }) : scope;
    });
}

/** The four environment keys of a database, in the order the roster lists them. */
export const databaseKeyList = (database: DatabaseScope): string[] => [database.keys.url, database.keys.schema, database.keys.poolMax, database.keys.acquireTimeout];

/** True for a path under `db/migrations/<name>/` of a declared database that is not its archive. */
export const isMigrationOf = (file: string, database: Pick<DatabaseScope, 'migrationsDir' | 'archiveDir'>): boolean => file.startsWith(`${database.migrationsDir}/`) && !file.startsWith(`${database.archiveDir}/`);

/** An extension name: what `create extension` accepts unquoted or quoted (`uuid-ossp`, `vector`). */
export const EXTENSION_NAME = /^[a-z][a-z0-9_-]*$/u;

/** Shape problems of `databases.<name>.extensions`: a unique list of extension names the superuser bootstrap creates. */
export function extensionsProblems(at: string, value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string' && EXTENSION_NAME.test(item)) || new Set(value).size !== value.length) return [`${at} must be a unique list of extension names (such as "vector"): the superuser bootstrap creates each in schema extensions, a migration never creates a non-trusted one`];
  return [];
}

/** Shape problems of `databases.<name>.cdc`: `{ "tables": ["<table>" | "<schema>.<table>"] }`, a non-empty unique list. */
export function cdcProblems(at: string, value: unknown): string[] {
  if (value === undefined) return [];
  if (!isPlainObject(value) || Object.keys(value as object).some((key) => key !== 'tables')) return [`${at} must be { "tables": ["<table>"] } and nothing else`];
  const tables = (value as { tables?: unknown }).tables;
  if (!Array.isArray(tables) || tables.length === 0 || !tables.every((item) => typeof item === 'string' && /^[a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?$/u.test(item)) || new Set(tables).size !== tables.length) return [`${at}.tables must be a non-empty unique list of the tables change data capture reads (a table of the database's schema, or <schema>.<table>)`];
  return [];
}

/**
 * Shape problems of hfs.json `databases`, in the words of modules/schemas/hfs-repo.schema.yaml. `beApps` are the names of the apps the be side declares:
 * a database lists only those. `declared` is whether the be side exists; the key belongs to a project that has one.
 */
export function databasesShapeProblems(block: unknown, beApps: ReadonlySet<string>, beDeclared: boolean, declaration: unknown = {}): string[] {
  if (block === undefined) return [];
  if (!beDeclared) return ['databases belongs to a project that declares the be side: a database is connected to by be apps'];
  if (!isPlainObject(block) || Object.keys(block as object).length === 0) return ['databases must be a non-empty object of { "<name>": { "schema": "<schema>", "apps": ["<be app>"] } }'];
  const bad: string[] = [];
  const entries = Object.entries(block as Record<string, unknown>);
  for (const [name, entry] of entries) {
    const at = `databases.${name}`;
    if (!DATABASE_NAME.test(name)) { bad.push(`${at}: the name must be kebab-case (it is the folder db/migrations/<name>/ and, in UPPER_SNAKE, the prefix of <NAME>_DB_URL)`); continue; }
    if (!isPlainObject(entry) || Object.keys(entry as object).some((key) => !['schema', 'apps', 'roles', 'extensions', 'cdc', 'bootstrapRoleReplay'].includes(key))) { bad.push(`${at} must be { schema, apps, roles?, extensions?, cdc?, bootstrapRoleReplay? } and nothing else`); continue; }
    const proof = (entry as Record<string, unknown>).bootstrapRoleReplay;
    if (proof !== undefined && !validReplay(proof)) bad.push(`${at}.bootstrapRoleReplay needs the original migration file and sha256`);
    const { schema, apps, roles, extensions, cdc } = entry as { schema?: unknown; apps?: unknown; roles?: unknown; extensions?: unknown; cdc?: unknown };
    bad.push(...extensionsProblems(`${at}.extensions`, extensions), ...cdcProblems(`${at}.cdc`, cdc));
    bad.push(...rolesOverrideProblems(`${at}.roles`, roles));
    if (typeof schema !== 'string' || !DATABASE_SCHEMA.test(schema)) bad.push(`${at}.schema must be a lower-case schema name such as public or ${name.replaceAll('-', '_')}`);
    if (!Array.isArray(apps) || apps.length === 0 || !apps.every((app) => typeof app === 'string') || new Set(apps).size !== apps.length) bad.push(`${at}.apps must be a non-empty unique list of the be apps that connect to ${name}`);
    else for (const app of apps as string[]) if (!beApps.has(app)) bad.push(`${at}.apps names ${app}, which is not an app of sides.be.apps`);
  }
  const prefixes = new Map<string, string>();
  for (const [name] of entries) {
    const prefix = databasePrefix(name);
    const other = prefixes.get(prefix);
    if (other !== undefined) bad.push(`databases ${other} and ${name} share the environment prefix ${prefix}_DB_`);
    prefixes.set(prefix, name);
  }
  if (bad.length === 0) bad.push(...rolesCollisionProblems(databasesOf({ ...(isPlainObject(declaration) ? declaration : {}), [DATABASES_KEY]: block })));
  return bad;
}

/** A database named by a verb or a generator, or the refusal that says what to fix. */
export type DatabaseChoice = { database: DatabaseScope; problem?: undefined } | { database?: undefined; problem: { code: string; message: string } };

/**
 * The database a verb works on: the one `requested` names, or the only one the app declares when none is named. An app that declares none gets
 * DB_DATABASES_UNDECLARED with the shape to add (there is no default database); a name the app does not declare, or none among several, get their own codes.
 */
export function chooseDatabase(declared: readonly DatabaseScope[], requested?: string): DatabaseChoice {
  if (declared.length === 0) return { problem: { code: 'DB_DATABASES_UNDECLARED', message: 'hfs.json declares no `databases`: an app names every database it connects to, there is no default one; add "databases": { "core": { "schema": "public", "apps": ["api"] } } and keep its migrations in db/migrations/core/' } };
  if (requested === undefined) return declared.length === 1 ? { database: declared[0] as DatabaseScope } : { problem: { code: 'DB_DATABASE_REQUIRED', message: `the app declares ${declared.length} databases (${declared.map((database) => database.name).join(', ')}): name one with --database <name>` } };
  const match = declared.find((database) => database.name === requested);
  return match === undefined ? { problem: { code: 'DB_DATABASE_UNKNOWN', message: `hfs.json \`databases\` has no database called ${requested} (declared: ${declared.map((database) => database.name).join(', ')})` } } : { database: match };
}
