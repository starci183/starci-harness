// local-roles.mts - the four roles of a dev environment's database (db-roles.mts), their logins and their dev-only passwords.
// The environment's one PostgreSQL database holds every database hfs.json `databases` declares, each in its own schema and ledger, each with its own four
// roles: `<db>_owner` (NOLOGIN, owns the objects), `<db>_migrator` (migrations, SET ROLE owner), `<db>_app` (the running app, DML only) and `<db>_readonly`.
// The superuser (`database.adminUser`) only bootstraps the roles (db/roles-sql.mts) and backs up or restores. No login role is a superuser.
// Dev passwords come from one root the environment's custody holds (`database.password`): each login's password is an HMAC of its role name under that
// root, so a dev stack needs no extra custody key per role, no two roles share a password and nothing here is ever printed. The app role of the database
// the environment's URL key serves takes `database.appPassword` when the manifest declares one (a custody key the owner may rotate on its own).
import { createHmac } from 'node:crypto';
import { declaredScopes } from '../db/migrate.mjs';
import type { DatabaseScope } from '../runtime/scripts/hfs/databases.mjs';
import { refusal } from './errors.mjs';
import type { Custody } from './local-custody.mjs';
import type { LocalConfig } from './local-config.mjs';

/** The login a connection is made as: the migrator, the app, the readonly role, or the superuser (bootstrap and backup only). */
export type LocalLogin = 'migrator' | 'app' | 'readonly' | 'admin';

/** Every database hfs.json declares, which the environment's PostgreSQL database holds. */
export const localDatabases = (local: Pick<LocalConfig, 'repoRoot'>): DatabaseScope[] => declaredScopes(local.repoRoot);

/**
 * The declared database the environment's URL key serves: the one whose `<NAME>_DB_URL` is `database.urlEnv`, else the only declared database.
 * Several declared and none matching is a refusal that names what to align.
 */
export function appDatabase(local: Pick<LocalConfig, 'repoRoot' | 'database'>): DatabaseScope {
  const declared = localDatabases(local);
  const urlEnv = local.database?.urlEnv ?? '';
  const match = declared.find((scope) => scope.keys.url === urlEnv) ?? (declared.length === 1 ? declared[0] : undefined);
  if (match === undefined) throw refusal('STACK_LOCAL_DB_ROLES', declared.length === 0 ? 'hfs.json declares no `databases`: the roles of a database are derived from its name' : `database.urlEnv ${urlEnv} is the URL key of none of the declared databases (${declared.map((scope) => `${scope.name}: ${scope.keys.url}`).join(', ')}): name the key of the database the environment's processes connect to`);
  return match;
}

/** The dev password of role `role`: 32 hex characters of HMAC-SHA256 under the environment's database password. */
export const devPassword = (root: string, role: string): string => createHmac('sha256', root).update(`starci-dev-role:${role}`).digest('hex').slice(0, 32);

/** The login role name and password of `login` for `scope`, or null when custody holds no database password yet. */
export function loginOf(local: Pick<LocalConfig, 'repoRoot' | 'database'>, custody: Custody, scope: DatabaseScope, login: LocalLogin): { user: string; password: string } | null {
  const database = local.database;
  if (!database) return null;
  if (login === 'admin') {
    const password = custody.values.get(database.adminPassword.key);
    return password ? { user: database.adminUser, password } : null;
  }
  const root = custody.values.get(database.password.key);
  if (!root) return null;
  const user = scope.roles[login];
  const own = login === 'app' && database.appPassword !== null && scope.name === appDatabase(local).name ? custody.values.get(database.appPassword.key) : undefined;
  return { user, password: own || devPassword(root, user) };
}
