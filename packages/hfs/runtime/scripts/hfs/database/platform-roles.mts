// platform-roles.mts - the roles the harness itself defines for every app database: the browser-side roles of the standard `db/bootstrap.sql`
// (templates/app/db-bootstrap/db/bootstrap.sql). This is the one declaration: the rules never judge them as role literals, the roles bootstrap
// (db/roles-sql.mts) creates them (a migrator cannot), and a spec holds this list equal to the roles that bootstrap.sql creates.
/** One platform role and its attributes. */
export interface PlatformRole { readonly role: string; readonly attributes: string }
export const PLATFORM_ROLES: readonly PlatformRole[] = Object.freeze([
  { role: 'anon', attributes: 'NOLOGIN NOINHERIT' },
  { role: 'authenticated', attributes: 'NOLOGIN NOINHERIT' },
  { role: 'service_role', attributes: 'NOLOGIN NOINHERIT BYPASSRLS' },
]);
/** The names alone. */
export const PLATFORM_ROLE_NAMES: readonly string[] = Object.freeze(PLATFORM_ROLES.map((entry) => entry.role));
