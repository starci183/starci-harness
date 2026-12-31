// database-role-names.mts - DB_ROLE_NAME (`db-app-role`), the standard-roles half (db-roles.mts): the roles of a database are four
// configured names and the bootstrap (db/roles-sql.mts, run as the superuser at deploy and by `stack up`) creates them, so a migration
//   - never names a role literal that is not one of the database's configured role names (`to legacy_app` when the configured app role is shop_app,
//     `current_user = 'legacy_app'` in a policy, `owner to x`): the literal would grant to, or test for, a role the database does not have; and
//   - never runs `create role` (or `create user`/`create group`): the migrator cannot create a role, and roles belong to the bootstrap.
// Platform roles (anon, authenticated, service_role: db/bootstrap.sql), the declared scope roles (hfs.json db.scopeRoles), `public` and the
// cluster's `pg_*` roles are not judged. An app that still runs under its own names declares them (`databases.<name>.roles`) until it renames.
import { found } from '../read.mjs';
import { RESERVED_ROLES } from '../../database/db-roles.mjs';
import type { DatabaseRoles } from '../../database/db-roles.mjs';
import type { Finding, Parsed } from '../rule-types.mjs';

export const DB_ROLE_NAME = 'DB_ROLE_NAME';
/** The SQL value functions a policy compares a role literal with: `current_user = 'x'`. */
const CURRENT_ROLE_FUNCTIONS = new Set(['SVFOP_CURRENT_USER', 'SVFOP_SESSION_USER', 'SVFOP_USER', 'SVFOP_CURRENT_ROLE']);

const stringOf = (node: Parsed): string | null => node?.A_Const?.sval?.sval ?? node?.TypeCast?.arg?.A_Const?.sval?.sval ?? null;

/** Every role literal a statement node names: the roles of a RoleSpec anywhere, and the strings a policy compares current_user with. */
function roleLiterals(node: Parsed, out: string[] = []): string[] {
  if (Array.isArray(node)) { node.forEach((item) => roleLiterals(item, out)); return out; }
  if (!node || typeof node !== 'object') return out;
  const spec = node.RoleSpec;
  if (spec?.roletype === 'ROLESPEC_CSTRING' && typeof spec.rolename === 'string') out.push(spec.rolename);
  const compare = node.A_Expr;
  if (compare && ['AEXPR_OP', 'AEXPR_IN'].includes(compare.kind)) {
    const [left, right] = [compare.lexpr, compare.rexpr];
    const sides: Array<[Parsed, Parsed]> = [[left, right], [right, left]];
    for (const [fn, value] of sides) {
      if (!CURRENT_ROLE_FUNCTIONS.has(fn?.SQLValueFunction?.op)) continue;
      const literal = stringOf(value);
      if (literal !== null) out.push(literal);
      for (const item of value?.List?.items ?? []) { const inner = stringOf(item); if (inner !== null) out.push(inner); }
    }
  }
  for (const child of Object.values(node)) roleLiterals(child, out);
  return out;
}

const isCreateRole = (type: string): boolean => type === 'CreateRoleStmt';

/**
 * The findings over the ordered migrations: `rolesOf(file)` is the configured roles of the database the file belongs to, `scopeRoles` the declared scope
 * roles (never judged as literals, but a `create role` of one is still a finding: the bootstrap creates it).
 */
export function roleNameFindings(analyses: Parsed[], rolesOf: (file: string) => DatabaseRoles | null, scopeRoles: ReadonlySet<string>, unchanged: ReadonlySet<string> = new Set()) {
  const findings: Finding[] = [];
  for (const { file, facts } of analyses) {
    const roles = rolesOf(file);
    if (roles === null) continue;
    const configured = new Set<string>(Object.values(roles));
    const statements: Parsed[] = [...facts.statements, ...[...(facts.doInner?.values?.() ?? [])].flat()];
    const seen = new Set<string>();
    for (const statement of statements) {
      const at = (message: string, key: string) => {
        if (seen.has(`${statement.line}:${key}`)) return;
        seen.add(`${statement.line}:${key}`);
        findings.push(found(DB_ROLE_NAME, file, `${file}:${statement.line} ${message}`, { line: statement.line }));
      };
      const inactive = statement.bootstrapGuard === true && statement.node?.role === roles.app && unchanged.has(file);
      if (isCreateRole(statement.type) && !inactive) {
        const created = typeof statement.node?.role === 'string' ? statement.node.role : 'a role';
        at(`create role ${created} in a migration: roles belong to the bootstrap (the superuser creates ${[...configured].join(', ')} before the first migration, db/roles-sql.mts), never to a migration; the migrator cannot create a role`, `create:${created}`);
      }
      for (const role of roleLiterals(statement.node)) {
        if (configured.has(role) || scopeRoles.has(role) || RESERVED_ROLES.includes(role) || role.startsWith('pg_') || role === 'public') continue;
        at(`names the role ${role}, which is none of the configured roles of this database (${[...configured].join(', ')}); use the configured role, or declare it in hfs.json databases.<name>.roles until the app renames`, `literal:${role}`);
      }
    }
  }
  return findings;
}
