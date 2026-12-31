// targets.mts - which physical databases the `starci app db size|dump|restore` verbs reach, and the one result line they end with.
// An app declares its databases BY NAME (hfs.json `databases`, `db-databases-missing`); each has a URL in its own `<N>_DB_URL`, or every one shares the variable
// `--db-url-env` names (a chart's migrate Job gives them all `DATABASE_URL`). Several declared databases that resolve to one connection are one
// PHYSICAL database: they are dumped, measured and restored once, and the dump records which names it holds. An app that declares none works on the
// one database `--db-url-env` (default DATABASE_URL) names, the way `db dump` always did.
import { StackError, refusal } from '../stack/errors.mjs';
import type { VerbContext } from '../release/index.mjs';
import { chooseDatabase } from '../runtime/scripts/hfs/database/databases.mjs';
import { declaredScopes } from './migrate.mjs';
import { DEFAULT_DB_URL_ENV, dbTarget, queryRows } from './postgres.mjs';
import type { DbTarget } from './postgres.mjs';

/** One physical database and the declared names that live in it (none for an app that declares no databases). */
export interface PhysicalTarget { names: string[]; key: string; target: DbTarget & { kind: 'url'; urlEnv: string } }

/** The physical databases of `database` (one declared name) or of every declared database, each reached through `urlEnv` or its own `<N>_DB_URL`. */
export function selectTargets(ctx: VerbContext, options: { database?: string | undefined; urlEnv?: string | undefined }): PhysicalTarget[] {
  const declared = declaredScopes(ctx.cwd);
  if (declared.length === 0) {
    if (options.database !== undefined) { const none = chooseDatabase(declared, options.database); if (none.problem) throw refusal(none.problem.code, none.problem.message); }
    return [{ names: [], key: '', target: dbTarget(ctx, options.urlEnv ?? DEFAULT_DB_URL_ENV) }];
  }
  let selected = declared;
  if (options.database !== undefined) {
    const one = chooseDatabase(declared, options.database);
    if (one.problem) throw refusal(one.problem.code, one.problem.message);
    selected = [one.database];
  }
  const found = new Map<string, PhysicalTarget>();
  for (const database of selected) {
    const target = dbTarget(ctx, options.urlEnv ?? database.keys.url);
    const place = found.get(target.url);
    if (place) { place.names.push(database.name); place.key = place.names.join(','); } else found.set(target.url, { names: [database.name], key: database.name, target });
  }
  return [...found.values()];
}

/** The name, size in bytes and server version of the database a target reaches. */
export function inspect(ctx: VerbContext, target: DbTarget): { database: string; bytes: number; version: string } {
  const [row] = queryRows(ctx, target, "select current_database() as database, pg_database_size(current_database())::text as bytes, current_setting('server_version') as version", { withhold: true, code: 'DB_QUERY_FAILED' });
  if (!row || typeof row.database !== 'string' || !/^\d+$/u.test(String(row.bytes))) throw refusal('DB_QUERY_UNREADABLE', 'the database did not answer its name and size');
  return { database: row.database, bytes: Number(row.bytes), version: String(row.version) };
}

/** The prefix of the last stdout line of every verb that ends in a machine-readable result. */
export const RESULT_PREFIX = 'starci-db-result ';

/** `result` as the final line of a text run. */
export const resultLine = (result: Record<string, unknown>): string => `${RESULT_PREFIX}${JSON.stringify(result)}`;

/**
 * Runs `body`; a refusal or failure first prints its own result (a `starci-db-result` line, or the json answer under --json) on stdout with its code
 * and exit, then goes on to the CLI's message on stderr and its exit code (1 failed, 2 refused, 3 not armed).
 */
export async function withFailureResult<T>(ctx: VerbContext, verb: string, json: boolean, body: () => T | Promise<T>): Promise<T> {
  try { return await body(); }
  catch (error) {
    if (error instanceof StackError) {
      const result = { verb, ok: false, code: error.code, exit: error.exit };
      ctx.stdout(json ? `${JSON.stringify(result, null, 2)}\n` : `${resultLine(result)}\n`);
    }
    throw error;
  }
}
