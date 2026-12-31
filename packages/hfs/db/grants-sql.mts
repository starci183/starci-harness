// grants-sql.mts - the SQL a SUPERUSER runs for the grants files of an app (slot app.db.grants, runtime/scripts/hfs/database/db-grants.mts): the end of `starci app db bootstrap`, of the
// local stack's and of a deploy's roles bootstrap, and again after their migrations. Idempotent: a grant or a revoke says the state, not a step.
// The bootstrap also runs before the first migration, so an object that is not there yet WAITS (a notice, no failure). Once the ledger of the database that owns
// the object records its newest migration, a missing object can come from nothing any more: the run fails with its name (ACCOUNT_DOORS of the split was this).
// A function is granted only while it is SECURITY DEFINER: an invoker function would need table rights the role must not get.
import fs from 'node:fs';
import path from 'node:path';
import { refusal } from '../stack/errors.mjs';
import { databasesOf } from '../runtime/scripts/hfs/database/databases.mjs';
import { GRANTS_DIR, grantProblem, grantee, isGrantsFile, readGrants } from '../runtime/scripts/hfs/database/db-grants.mjs';
import { byCodeUnit } from '../lint/order.mjs';
import type { DatabaseScope } from '../runtime/scripts/hfs/database/databases.mjs';
import type { DatabaseGrant } from '../runtime/scripts/hfs/database/db-grants.mjs';

const lit = (value: string): string => `'${value.replaceAll("'", "''")}'`;
const WAITS = 'grant waits: ';

/** The objects the last run found absent, from what psql printed on stderr. */
export const waitingGrants = (stderr: string): string[] => stderr.split(/\r?\n/u).filter((line) => line.includes(WAITS)).map((line) => line.slice(line.indexOf(WAITS) + WAITS.length).trim());

const describe = (grant: DatabaseGrant): string => `${grant.verb} ${grant.kind} on ${grant.schema}${grant.name === null ? '' : `.${grant.name}`} ${grant.verb === 'grant' ? 'to' : 'from'} ${grant.role}`;

/** The version of the newest active migration of a database, or null when its folder holds none. */
function newestVersion(root: string, scope: DatabaseScope): string | null {
  let names: string[] = [];
  try { names = fs.readdirSync(path.join(root, ...scope.migrationsDir.split('/'))); } catch { return null; }
  return names.map((name) => /^(\d{14})_[a-z0-9_-]+\.sql$/u.exec(name)?.[1]).filter((version): version is string => version !== undefined).sort(byCodeUnit).at(-1) ?? null;
}

/** One statement as a DO block: it waits for a role or an object that is not there, and fails when the owning database is fully migrated without it. */
function grantSql(grant: DatabaseGrant, home: DatabaseScope | undefined, newest: string | null): string {
  const verb = grant.verb.toUpperCase();
  const side = grant.verb === 'grant' ? 'TO' : 'FROM';
  const label = describe(grant);
  const wait = (what: string): string => `RAISE NOTICE '%', ${lit(`${WAITS}${label} (${what})`)}; RETURN;`;
  const settled = home === undefined || newest === null || grant.verb === 'revoke' ? '' : `IF to_regclass(${lit(home.ledger)}) IS NOT NULL THEN EXECUTE ${lit(`SELECT EXISTS (SELECT FROM ${home.ledger} WHERE version = ${lit(newest)})`)} INTO migrated; IF migrated THEN RAISE EXCEPTION '%', ${lit(`DB_GRANT_SHAPE: ${label}: database ${home.name} is fully migrated and holds no such object`)}; END IF; END IF; `;
  const missing = `${settled}${wait('the object does not exist yet')}`;
  const body = grant.kind === 'execute'
    ? `FOR door IN SELECT p.oid::regprocedure::text AS signature, p.prosecdef AS definer FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = ${lit(grant.schema)} AND p.proname = ${lit(grant.name as string)} AND p.prokind = 'f' LOOP
    found_one := true;
    ${grant.verb === 'grant' ? `IF NOT door.definer THEN RAISE EXCEPTION '%', ${lit(`DB_GRANT_SHAPE: ${label}: the function is not SECURITY DEFINER`)}; END IF;` : ''}
    EXECUTE format('${verb} EXECUTE ON FUNCTION %s ${side} %I', door.signature, ${lit(grant.role)});
  END LOOP;
  IF NOT found_one THEN ${missing} END IF;`
    : `IF ${grant.kind === 'usage' ? `to_regnamespace(${lit(grant.schema)})` : `to_regclass(${lit(`${grant.schema}.${String(grant.name)}`)})`} IS NULL THEN ${missing} END IF;
  EXECUTE format('${verb} ${grant.kind === 'usage' ? 'USAGE ON SCHEMA %I' : 'SELECT ON TABLE %I.%I'} ${side} %I', ${[grant.schema, ...(grant.kind === 'usage' ? [] : [String(grant.name)]), grant.role].map(lit).join(', ')});`;
  return `DO $grant$ DECLARE door record; found_one boolean := false; migrated boolean := false; BEGIN
  IF to_regrole(${lit(grant.role)}) IS NULL THEN ${wait('the role does not exist yet')} END IF;
  ${body}
END $grant$;`;
}

/**
 * The grants of the app at `root` whose role belongs to one of `scopes` (the databases this run bootstraps), as one transaction; null when there is none.
 * A statement outside the three forms, or one the declaration does not allow, is refused before any SQL runs. `quiet` keeps the waiting notices off stderr, for a
 * caller that reports only the first line psql prints.
 */
export function grantsScript(root: string, scopes: readonly DatabaseScope[], { quiet = false }: { quiet?: boolean } = {}): string | null {
  let names: string[] = [];
  try { names = fs.readdirSync(path.join(root, ...GRANTS_DIR.split('/'))).filter((name) => name.endsWith('.sql')).sort(byCodeUnit); } catch { return null; }
  if (names.length === 0) return null;
  const declared = databasesOf(JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')));
  const statements = names.flatMap((name) => {
    const file = `${GRANTS_DIR}/${name}`;
    if (!isGrantsFile(file)) throw refusal('DB_GRANT_SHAPE', `${file} is no kebab-case file name`);
    const { grants, problems } = readGrants(fs.readFileSync(path.join(root, ...file.split('/')), 'utf8'));
    const refused = [...problems, ...grants.flatMap((grant) => { const message = grantProblem(grant, declared); return message === null ? [] : [{ line: grant.line, message }]; })][0];
    if (refused !== undefined) throw refusal('DB_GRANT_SHAPE', `${file}:${refused.line} ${refused.message}; nothing was granted`);
    return grants.filter((grant) => scopes.some((scope) => scope.name === grantee(grant.role, declared)?.scope.name)).map((grant) => {
      const home = declared.find((scope) => scope.schema === grant.schema);
      return grantSql(grant, home, home === undefined ? null : newestVersion(root, home));
    });
  });
  return statements.length === 0 ? null : ['BEGIN;', ...(quiet ? ['SET LOCAL client_min_messages = warning;'] : []), ...statements, 'COMMIT;', ''].join('\n');
}
