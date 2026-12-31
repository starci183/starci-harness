// roles-sql.mts - the bootstrap of the four standard roles of one database (db-roles.mts), as the SQL a SUPERUSER runs, connected to the
// database, before the first migration and again at every deploy (idempotent):
//   - creates the roles when absent: <db>_owner NOLOGIN, <db>_migrator LOGIN member of the owner, <db>_app and <db>_readonly LOGIN NOINHERIT, none with
//     SUPERUSER, CREATEDB, CREATEROLE, REPLICATION or BYPASSRLS; a login role that did not exist gets a password generated on the server (gen_random_uuid),
//     which nothing reads back, so a role the owner never gave a password to is closed to the network until the owner seals one;
//   - sets the password of a login role the caller passes (custody, sealed secrets): the value goes into the statement, never into a log line;
//   - gives the database's schema to the owner (created when absent, the objects already in it moved to the owner) and REVOKEs CREATE on schema
//     public from PUBLIC; the ledger schema starci_migrations is writable by the owner, so a migration records itself under SET ROLE <db>_owner;
//   - grants CONNECT to the three login roles, USAGE on the schema to the app and the readonly role, SELECT to the readonly role (now and by default
//     privilege of the owner), and sequence use to the app role by default privilege. Table DML of the app role stays what the migrations grant it
//     explicitly: this file never widens it.
// The superuser is for this bootstrap and for the backup, nothing else. Pure: a string in, a string out.
import { PLATFORM_ROLES } from '../runtime/scripts/hfs/database/platform-roles.mjs';
import { LEDGER_SCHEMA } from '../runtime/scripts/hfs/database/databases.mjs';
import { ROLE_KINDS } from '../runtime/scripts/hfs/database/db-roles.mjs';
import type { DatabaseRoles, RoleKind } from '../runtime/scripts/hfs/database/db-roles.mjs';

/** A password the bootstrap may carry into a statement: letters, digits, dash and underscore, at least 8 (the generated password kind). */
export const SAFE_ROLE_PASSWORD = /^[A-Za-z0-9_-]{8,}$/u;
const ATTRIBUTES: Readonly<Record<RoleKind, string>> = Object.freeze({
  // The owner cannot log in and only SECURITY DEFINER functions and migrations under SET ROLE use it, so BYPASSRLS is safe: under FORCE ROW LEVEL SECURITY a definer function would otherwise see no row (contexts/code/data.md).
  owner: 'NOLOGIN INHERIT BYPASSRLS',
  migrator: 'LOGIN INHERIT',
  app: 'LOGIN NOINHERIT',
  readonly: 'LOGIN NOINHERIT',
});
const NEVER = 'NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/u;

const q = (name: string): string => { if (!IDENT.test(name)) throw new Error(`${JSON.stringify(name)} is not a plain SQL identifier`); return `"${name}"`; };
const lit = (value: string): string => `'${value.replaceAll("'", "''")}'`;

/** What the bootstrap of one database is given. */
export interface RolesBootstrap {
  /** The database's own schema (hfs.json `databases.<name>.schema`). */
  schema: string;
  roles: DatabaseRoles;
  /** Passwords of login roles to (re)set; a login role without one keeps its password, or gets a server-generated one when it is new. */
  passwords?: Partial<Record<'migrator' | 'app' | 'readonly' | 'cdc', string>>;
  /** More roles to ensure, NOLOGIN NOINHERIT NOBYPASSRLS: the declared scope roles (hfs.json db.scopeRoles). */
  extraRoles?: readonly string[];
  /** The change-data-capture reader of the database (`databases.<name>.cdc`): LOGIN, REPLICATION, SELECT on the declared tables that exist; absent when the database declares none. */
  cdc?: { readonly role: string; readonly tables: readonly string[] } | null;
  /** Ensure the platform roles (runtime/scripts/hfs/database/platform-roles.mts; an app whose db/bootstrap.sql grants to them). */
  platformRoles?: boolean;
}

/**
 * SELECT, and nothing else, for the cdc role on each table the database declares for change data capture, as the statements an owner or the superuser runs (idempotent).
 * A table that does not exist yet is skipped: the bootstrap runs before the first migration, and `db migrate` runs this again as the owner after it applied one.
 */
export function cdcGrantsSql(cdc: { readonly role: string; readonly tables: readonly string[] }): string {
  const grants = cdc.tables.map((table) => {
    const name = table.split('.').map(q).join('.');
    return `IF to_regclass(${lit(name)}) IS NOT NULL THEN EXECUTE 'GRANT SELECT ON ' || ${lit(name)} || ' TO ${q(cdc.role)}'; END IF;`;
  });
  return `DO $do$ BEGIN ${grants.join(' ')} END $do$`;
}

/** The statements that ensure one role (create when absent, then pin its attributes); a new login role gets a server-generated password. */
function ensureRole(role: string, attributes: string, generated: boolean): string[] {
  // Every NO<attribute> the role does not hold stays; one the role is given (BYPASSRLS of the owner, REPLICATION of the cdc role) is left out.
  const never = NEVER.split(' ').filter((no) => !new RegExp(`(?:^| )${no.slice(2)}(?: |$)`, 'u').test(attributes)).join(' ');
  const full = `${attributes} ${never}`;
  return [
    `DO $do$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = ${lit(role)}) THEN CREATE ROLE ${q(role)} ${full};${generated ? ` EXECUTE format('ALTER ROLE %I PASSWORD %L', ${lit(role)}, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));` : ''} END IF; END $do$`,
    `ALTER ROLE ${q(role)} ${full}`,
  ];
}

/** The ownership fix of the objects already in schema `schema`: tables, views, sequences (not the ones a column owns) and functions move to `owner`. */
export function ownershipSql(schema: string, owner: string): string {
  return [
    'DO $do$ DECLARE r record; BEGIN',
    `  FOR r IN SELECT c.oid::regclass::text AS rel, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ${lit(schema)} AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f') AND pg_get_userbyid(c.relowner) <> ${lit(owner)} AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.classid = 'pg_class'::regclass AND d.deptype IN ('a', 'e', 'i')) LOOP`,
    `    EXECUTE format('ALTER %s %s OWNER TO %I', CASE r.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'S' THEN 'SEQUENCE' WHEN 'f' THEN 'FOREIGN TABLE' ELSE 'TABLE' END, r.rel, ${lit(owner)});`,
    '  END LOOP;',
    `  FOR r IN SELECT p.oid::regprocedure::text AS fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = ${lit(schema)} AND p.prokind IN ('f', 'p') AND pg_get_userbyid(p.proowner) <> ${lit(owner)} AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.classid = 'pg_proc'::regclass AND d.deptype = 'e') LOOP`,
    `    EXECUTE format('ALTER ROUTINE %s OWNER TO %I', r.fn, ${lit(owner)});`,
    '  END LOOP;',
    'END $do$',
  ].join('\n');
}

/**
 * The readonly login reads the tables that stand before the first bootstrap; later tables come through the default privilege. That privilege is the mark
 * that the first bootstrap ran: a table a migration has since taken from the login is not given back.
 */
function firstReadSql(schema: string, roles: DatabaseRoles): string {
  return [
    'DO $do$ BEGIN',
    `  IF NOT EXISTS (SELECT 1 FROM pg_default_acl d JOIN pg_namespace n ON n.oid = d.defaclnamespace, aclexplode(d.defaclacl) a WHERE n.nspname = ${lit(schema)} AND d.defaclobjtype = 'r' AND pg_get_userbyid(d.defaclrole) = ${lit(roles.owner)} AND pg_get_userbyid(a.grantee) = ${lit(roles.readonly)}) THEN`,
    `    GRANT SELECT ON ALL TABLES IN SCHEMA ${q(schema)} TO ${q(roles.readonly)};`,
    '  END IF;',
    'END $do$',
  ].join('\n');
}

/** The whole bootstrap of one database as one transaction; throws for a name or password the statement may not carry. */
export function rolesBootstrapSql(input: RolesBootstrap): string {
  const { roles, schema } = input;
  const passwords = input.passwords ?? {};
  for (const [kind, value] of Object.entries(passwords)) if (value !== undefined && !SAFE_ROLE_PASSWORD.test(value)) throw new Error(`the ${kind} password must be at least 8 characters of letters, digits, dash and underscore`);
  const statements: string[] = [];
  for (const kind of ROLE_KINDS) statements.push(...ensureRole(roles[kind], ATTRIBUTES[kind], kind !== 'owner'));
  statements.push(`GRANT ${q(roles.owner)} TO ${q(roles.migrator)}`);
  for (const kind of ['migrator', 'app', 'readonly'] as const) {
    const password = passwords[kind];
    if (password !== undefined) statements.push(`ALTER ROLE ${q(roles[kind])} PASSWORD ${lit(password)}`);
  }
  if (input.cdc) {
    statements.push(...ensureRole(input.cdc.role, 'LOGIN NOINHERIT REPLICATION', true));
    if (passwords.cdc !== undefined) statements.push(`ALTER ROLE ${q(input.cdc.role)} PASSWORD ${lit(passwords.cdc)}`);
  }
  for (const extra of input.extraRoles ?? []) statements.push(...ensureRole(extra, 'NOLOGIN NOINHERIT', false));
  if (input.platformRoles === true) for (const platform of PLATFORM_ROLES) statements.push(...ensureRole(platform.role, platform.attributes, false));
  statements.push(
    `DO $do$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO ${q(roles.migrator)}, ${q(roles.app)}, ${q(roles.readonly)}', current_database()); EXECUTE format('GRANT CREATE ON DATABASE %I TO ${q(roles.owner)}', current_database()); END $do$`,
    `CREATE SCHEMA IF NOT EXISTS ${q(LEDGER_SCHEMA)}`,
    `GRANT USAGE, CREATE ON SCHEMA ${q(LEDGER_SCHEMA)} TO ${q(roles.owner)}`,
  );
  if (schema === 'public') statements.push(`ALTER SCHEMA public OWNER TO ${q(roles.owner)}`);
  else statements.push(`CREATE SCHEMA IF NOT EXISTS ${q(schema)} AUTHORIZATION ${q(roles.owner)}`, `ALTER SCHEMA ${q(schema)} OWNER TO ${q(roles.owner)}`);
  // Nobody but the owner creates objects in public, wherever the database's own schema lives.
  statements.push('REVOKE CREATE ON SCHEMA public FROM PUBLIC', ownershipSql(schema, roles.owner));
  const s = q(schema);
  statements.push(
    `GRANT USAGE ON SCHEMA ${s} TO ${q(roles.app)}, ${q(roles.readonly)}`,
    ...(input.cdc ? [`GRANT USAGE ON SCHEMA ${s} TO ${q(input.cdc.role)}`, `DO $do$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO ${q(input.cdc.role)}', current_database()); END $do$`, cdcGrantsSql(input.cdc)] : []),
    firstReadSql(schema, roles),
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${q(roles.owner)} IN SCHEMA ${s} GRANT SELECT ON TABLES TO ${q(roles.readonly)}`,
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${q(roles.owner)} IN SCHEMA ${s} GRANT USAGE, SELECT ON SEQUENCES TO ${q(roles.app)}`,
  );
  return ['BEGIN;', ...statements.map((statement) => `${statement};`), 'COMMIT;', ''].join('\n');
}

/** The role that owns the schemas and objects of `db/bootstrap.sql` (auth, storage, extensions): every declared owner is a member, so each database's migrations act as their owner. */
export const SHARED_OWNER = 'starci_shared';
/** The schemas of the shared bootstrap: shared by every database of one PostgreSQL database, owned by SHARED_OWNER. */
export const SHARED_SCHEMAS: readonly string[] = Object.freeze(['auth', 'storage', 'extensions']);

/** What the shared bootstrap is given. */
export interface SharedBootstrap {
  /** The text of the app's `db/bootstrap.sql` (the Supabase stub), or null when the app ships none. */
  bootstrapSql: string | null;
  /** The extensions only a superuser may create (hfs.json `databases.<name>.extensions`, the union over the databases of this PostgreSQL database), created in schema `extensions`. */
  extensions?: readonly string[];
  /** The owner role of every database that lives in this PostgreSQL database; each becomes a member of SHARED_OWNER. */
  owners: readonly string[];
}

/**
 * The database-level half of the bootstrap, as the SQL a SUPERUSER runs ONCE per physical database, after the roles bootstrap of every database in it (idempotent):
 * ensures SHARED_OWNER, runs `db/bootstrap.sql` (auth, storage, extensions, the platform roles' grants), moves every object it made to SHARED_OWNER and makes each
 * declared owner a member of it. These objects belong to no module database, so no module owner may create them: a second database in the same PostgreSQL
 * database would fail on `alter table auth.users` as a non-owner. Pure: a string in, a string out.
 */
export function sharedBootstrapSql(input: SharedBootstrap): string {
  const before = [
    ...ensureRole(SHARED_OWNER, 'NOLOGIN NOINHERIT', false),
    ...(input.bootstrapSql === null ? [] : PLATFORM_ROLES.flatMap((platform) => ensureRole(platform.role, platform.attributes, false))),
    `CREATE SCHEMA IF NOT EXISTS ${q('extensions')}`,
    `GRANT USAGE ON SCHEMA ${q('extensions')} TO PUBLIC`,
    ...(input.extensions ?? []).map((extension) => `CREATE EXTENSION IF NOT EXISTS ${q(extension)} SCHEMA ${q('extensions')}`),
  ];
  const schemas = input.bootstrapSql === null ? ['extensions'] : SHARED_SCHEMAS;
  const after = [
    ...input.owners.map((owner) => `GRANT ${q(SHARED_OWNER)} TO ${q(owner)}`),
    ...schemas.flatMap((schema) => [`ALTER SCHEMA ${q(schema)} OWNER TO ${q(SHARED_OWNER)}`, ownershipSql(schema, SHARED_OWNER)]),
  ];
  // The app's file keeps its own statements (it ends each with a semicolon); a trailing comment must not swallow the next statement.
  return ['BEGIN;', ...before.map((statement) => `${statement};`), ...(input.bootstrapSql === null ? [] : [input.bootstrapSql.trim(), '']), ...after.map((statement) => `${statement};`), 'COMMIT;', ''].join('\n');
}
