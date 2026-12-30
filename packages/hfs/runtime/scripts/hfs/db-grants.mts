// db-grants.mts - the grants between databases (slot app.db.grants, `db/grants/<name>.sql`, contexts/code/be/database/roles.yaml): what no migration
// may write, because a migration names only the roles and the objects of its own database (`db-app-role`, `db-cross-schema-reference`), and what the managed db/bootstrap.sql does not hold.
// A file is a list of one-line statements in three forms, each `grant ... to` or `revoke ... from` one role, and nothing else:
//   grant execute on function <schema>.<function> to <app role>;     a SECURITY DEFINER door of another declared database (every signature of that name)
//   grant usage on schema <schema> to <app or migrator role>;        the schema such a door or table lives in
//   grant select on table <schema>.<table> to <migrator role>;       a table of a schema NO declared database owns (the ledger of an older tool)
// The superuser applies them at the end of `starci app db bootstrap` (db/grants-sql.mts). A statement is read here, never passed through, so no other SQL runs.
// Pure: the reader the tree rule (rules/database-grants.mts) and the runner share.
import { LEDGER_SCHEMA } from './databases.mjs';
import type { DatabaseScope } from './databases.mjs';

/** The folder of the grants files. */
export const GRANTS_DIR = 'db/grants';
/** True for a grants file of slot app.db.grants. */
export const isGrantsFile = (file: string): boolean => /^db\/grants\/[a-z0-9]+(?:-[a-z0-9]+)*\.sql$/u.test(file);

/** One statement of a grants file. */
export interface DatabaseGrant { readonly line: number; readonly verb: 'grant' | 'revoke'; readonly kind: 'execute' | 'usage' | 'select'; readonly schema: string; /** The function or table; null for a schema. */ readonly name: string | null; readonly role: string }
/** A statement that is none of the three forms, or a grant the declaration does not allow. */
export interface GrantProblem { readonly line: number; readonly message: string }

const IDENT = '[a-z_][a-z0-9_]{0,62}';
const FORM = new RegExp(`^(grant|revoke) (?:(execute) on function (${IDENT})\\.(${IDENT})|(usage) on schema (${IDENT})|(select) on (?:table )?(${IDENT})\\.(${IDENT})) (to|from) (${IDENT})$`, 'u');
const FORMS = 'a grants file holds only `grant execute on function <schema>.<function> to <role>;`, `grant usage on schema <schema> to <role>;` and `grant select on table <schema>.<table> to <role>;` (or `revoke ... from <role>;`), lower case, one role each';
/** Schemas no grants file reaches: the shared objects, the ledgers and the catalogs. */
const CLOSED_SCHEMAS = new Set(['auth', 'storage', 'extensions', 'information_schema', LEDGER_SCHEMA]);

/** The statements of a grants file, and one problem per statement of another form. */
export function readGrants(text: string): { grants: DatabaseGrant[]; problems: GrantProblem[] } {
  const grants: DatabaseGrant[] = [];
  const problems: GrantProblem[] = [];
  const bare = text.replace(/\r\n/gu, '\n').replace(/--[^\n]*/gu, '');
  let line = 1;
  const parts = bare.split(';');
  parts.forEach((part, index) => {
    const at = line + (/^\s*/u.exec(part)?.[0].split('\n').length ?? 1) - 1;
    line += part.split('\n').length - 1;
    const statement = part.trim().replace(/\s+/gu, ' ');
    if (statement === '') return;
    const form = index === parts.length - 1 ? null : FORM.exec(statement);
    const verb = form?.[1] as DatabaseGrant['verb'] | undefined;
    if (!form || verb === undefined || form[10] !== (verb === 'grant' ? 'to' : 'from')) {
      problems.push({ line: at, message: `\`${statement.slice(0, 80)}\` is no statement of a grants file; ${FORMS}` });
      return;
    }
    const kind = (form[2] ?? form[5] ?? form[7]) as DatabaseGrant['kind'];
    grants.push({ line: at, verb, kind, schema: (form[3] ?? form[6] ?? form[8]) as string, name: form[4] ?? form[9] ?? null, role: form[11] as string });
  });
  if (grants.length === 0 && problems.length === 0) problems.push({ line: 1, message: `the file holds no statement; ${FORMS}` });
  return { grants, problems };
}

/** The declared database whose app or migrator role `role` is, with that kind; null for any other role. */
export function grantee(role: string, scopes: readonly DatabaseScope[]): { scope: DatabaseScope; kind: 'app' | 'migrator' } | null {
  for (const scope of scopes) for (const kind of ['app', 'migrator'] as const) if (scope.roles[kind] === role) return { scope, kind };
  return null;
}

/** Why the declaration (hfs.json `databases`) does not allow a grant, or null: who may receive it and whose object it is. */
export function grantProblem(grant: DatabaseGrant, scopes: readonly DatabaseScope[]): string | null {
  const to = grantee(grant.role, scopes);
  if (to === null) return `${grant.role} is neither the app role nor the migrator role of a declared database (${scopes.flatMap((scope) => [scope.roles.app, scope.roles.migrator]).join(', ')})`;
  if (CLOSED_SCHEMAS.has(grant.schema) || grant.schema.startsWith('pg_')) return `schema ${grant.schema} is shared or the system's: no grants file opens it`;
  const home = scopes.find((scope) => scope.schema === grant.schema);
  if (home !== undefined && home.name === to.scope.name) return `${grant.schema} is the schema of database ${home.name} itself: its own migrations grant to ${grant.role}`;
  if (grant.kind === 'select' && (home !== undefined || to.kind !== 'migrator')) return `select is granted to a migrator role alone, on a table of a schema no declared database owns; another database is asked through its API or a SECURITY DEFINER function (contexts/code/be/database/grants.yaml)`;
  if (grant.kind === 'execute' && (home === undefined || to.kind !== 'app')) return 'execute is granted to an app role alone, on a function of another declared database';
  if (grant.kind === 'usage' && (home === undefined) !== (to.kind === 'migrator')) return 'usage is granted to an app role on the schema of another declared database, or to a migrator role on a schema no declared database owns';
  return null;
}
