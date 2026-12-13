// db-roles.mts - the four standard roles of every app database (owner decision 2026-12-13), derived from the database name and pure:
//   <db>_owner     NOLOGIN. Owns the schemas and every object in them; nothing logs in as it.
//   <db>_migrator  LOGIN, a member of <db>_owner. Does DDL at deploy: a migration runs under `SET ROLE <db>_owner`, so every object belongs to the owner.
//   <db>_app       LOGIN, DML only. The role the running app connects as.
//   <db>_readonly  LOGIN, SELECT only (reports, support, a read replica's reader).
// `<db>` is the hfs.json database name with dashes as underscores (`licensing`, `core`, `my-db` gives `my_db`): roles are per DATABASE, not per
// server, so two databases of one cluster never share a role and a grant on one never reaches the other. The superuser is for the bootstrap and the
// backup only. `databases.<name>.roles` overrides one or more names (`{ "app": "legacy_app" }`): the documented path for an app that already runs under
// its own names until it renames, never a silent fallback (every name is still checked: valid, distinct, unique across the app's databases).
// Pure and dependency-free: the declaration shape, the migrate runner (db/migrate.mts), the bootstrap SQL (db/roles-sql.mts), the local stack and
// the deploy phases read it.
import { isPlainObject } from '../../engine/plain-object.mjs';
import { PLATFORM_ROLE_NAMES } from './platform-roles.mjs';

/** The four kinds of role of one database, in the order a bootstrap creates them. */
export const ROLE_KINDS = Object.freeze(['owner', 'migrator', 'app', 'readonly'] as const);
export type RoleKind = (typeof ROLE_KINDS)[number];
/** The optional fifth kind: `<db>_cdc` (LOGIN, REPLICATION, SELECT on the tables the database declares for change data capture), created only when `databases.<name>.cdc` is declared. */
export const CDC_KIND = 'cdc';
/** The four role names of one database. */
export type DatabaseRoles = Readonly<Record<RoleKind, string>>;
/** The names a `roles` override carries (any subset). */
export type RoleOverrides = Readonly<Partial<Record<RoleKind | typeof CDC_KIND, string>>>;

/** A role name an app may declare: lower-case, a letter first, at most the 63 bytes of a PostgreSQL identifier. */
export const ROLE_NAME = /^[a-z][a-z0-9_]{0,62}$/u;
/** The roles the cluster owns: never a role of an app database. */
export const RESERVED_ROLES: readonly string[] = Object.freeze(['postgres', 'public', ...PLATFORM_ROLE_NAMES]);

/** The pattern the role names derive from unless the app sets `db.rolePattern` in hfs.json: `{db}` is the database name (dashes as underscores), `{kind}` one of the four kinds. */
export const DEFAULT_ROLE_PATTERN = '{db}_{kind}';

/** Why a `db.rolePattern` is no pattern, or null: it holds `{db}` and `{kind}` once each and the rest is lower-case letters, digits and underscores. */
export function rolePatternProblem(pattern: unknown): string | null {
  if (typeof pattern !== 'string') return 'db.rolePattern must be a string holding {db} and {kind}';
  if ((pattern.match(/\{db\}/gu) ?? []).length !== 1 || (pattern.match(/\{kind\}/gu) ?? []).length !== 1) return 'db.rolePattern must hold {db} and {kind} once each';
  return /^[a-z0-9_{}]+$/u.test(pattern) ? null : 'db.rolePattern may hold only lower-case letters, digits, underscores, {db} and {kind}';
}

/** The role names of database `name` under `pattern` (default `<name>_<kind>`, dashes of the name as underscores). */
export function defaultRoles(name: string, pattern: string = DEFAULT_ROLE_PATTERN): DatabaseRoles {
  const base = name.replaceAll('-', '_');
  const of = (kind: RoleKind): string => pattern.replace('{db}', base).replace('{kind}', kind);
  return Object.freeze({ owner: of('owner'), migrator: of('migrator'), app: of('app'), readonly: of('readonly') });
}

/** The cdc role of database `name`: the override, else the pattern's `<db>_cdc`. */
export const cdcRoleOf = (name: string, overrides: RoleOverrides = {}, pattern: string = DEFAULT_ROLE_PATTERN): string => overrides[CDC_KIND] ?? pattern.replace('{db}', name.replaceAll('-', '_')).replace('{kind}', CDC_KIND);

/** The roles of database `name` with the declared `overrides` applied over the pattern's names. */
export function rolesWith(name: string, overrides: RoleOverrides = {}, pattern: string = DEFAULT_ROLE_PATTERN): DatabaseRoles {
  const base = defaultRoles(name, pattern);
  return Object.freeze(Object.fromEntries(ROLE_KINDS.map((kind) => [kind, overrides[kind] ?? base[kind]])) as Record<RoleKind, string>);
}

/** Why one role name is no role of an app database, or null. */
export function roleNameProblem(role: string): string | null {
  if (!ROLE_NAME.test(role)) return `${JSON.stringify(role)} is not a role name (lower-case letters, digits and underscores, a letter first, at most 63 characters)`;
  if (RESERVED_ROLES.includes(role) || role.startsWith('pg_')) return `${role} is a role of the cluster, never a role of an app database`;
  return null;
}

/** The shape problems of one `roles` override block, in the words of modules/schemas/hfs-repo.schema.yaml. */
export function rolesOverrideProblems(at: string, value: unknown): string[] {
  if (value === undefined) return [];
  if (!isPlainObject(value)) return [`${at} must be an object of role names, any of ${[...ROLE_KINDS, CDC_KIND].join(', ')}`];
  const bad: string[] = [];
  for (const [kind, name] of Object.entries(value as Record<string, unknown>)) {
    if (![...ROLE_KINDS, CDC_KIND].includes(kind as RoleKind)) { bad.push(`${at}.${kind} is not a role kind (${[...ROLE_KINDS, CDC_KIND].join(', ')})`); continue; }
    if (typeof name !== 'string') { bad.push(`${at}.${kind} must be a role name`); continue; }
    const problem = roleNameProblem(name);
    if (problem !== null) bad.push(`${at}.${kind}: ${problem}`);
  }
  return bad;
}

/** The distinctness problems of the effective roles of every database: the names of one database differ, and no role serves two databases (roles belong to the cluster). */
export function rolesCollisionProblems(databases: ReadonlyArray<{ readonly name: string; readonly roles: DatabaseRoles; readonly cdc?: { readonly role: string } | null }>): string[] {
  const bad: string[] = [];
  const owners = new Map<string, string>();
  for (const database of databases) {
    const seen = new Map<string, string>();
    for (const kind of [...ROLE_KINDS, ...(database.cdc ? [CDC_KIND] : [])] as Array<RoleKind | typeof CDC_KIND>) {
      const role = kind === CDC_KIND ? (database.cdc as { role: string }).role : database.roles[kind];
      const twin = seen.get(role);
      if (twin !== undefined) bad.push(`databases.${database.name}.roles: ${kind} and ${twin} are both ${role}; the roles of a database are different roles`);
      seen.set(role, kind);
      const held = owners.get(role);
      if (held !== undefined && held !== database.name) bad.push(`databases.${database.name}.roles.${kind} is ${role}, which database ${held} already uses: a role belongs to one database`);
      owners.set(role, database.name);
    }
  }
  return bad;
}

/** True when `login` is the role a migration of `roles` may connect as: the migrator, never the owner (no login) and never the superuser. */
export const isMigratorLogin = (login: string, roles: DatabaseRoles): boolean => login === roles.migrator;
