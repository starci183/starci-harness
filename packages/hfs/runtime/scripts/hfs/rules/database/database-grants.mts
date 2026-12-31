// database-grants.mts - DB_GRANT_SHAPE (`db-app-role`), over the grants files (slot app.db.grants, ../db-grants.mts): each statement is one of the three forms, its role
// and object are ones hfs.json `databases` allows, and a granted function is created SECURITY DEFINER by an active migration of the database that owns its schema.
import { found, readText } from '../read.mjs';
import { migrationDatabase } from './database-constants.mjs';
import { grantProblem, isGrantsFile, readGrants } from '../../database/db-grants.mjs';
import type { DatabaseScope } from '../../database/databases.mjs';
import type { DatabaseGrant } from '../../database/db-grants.mjs';
import type { Finding, Parsed } from '../rule-types.mjs';

export const DB_GRANT_SHAPE = 'DB_GRANT_SHAPE';

/** Whether the last `create function` of `schema.name` in the migrations of `database` is SECURITY DEFINER; null when none creates it. */
function definerIn(analyses: readonly Parsed[], database: string, schema: string, name: string): boolean | null {
  let answer: boolean | null = null;
  for (const { file, facts } of analyses) {
    if (migrationDatabase(file) !== database) continue;
    for (const statement of facts?.statements ?? []) {
      if (statement.type !== 'CreateFunctionStmt') continue;
      const parts = (statement.node.funcname ?? []).map((part: Parsed) => part?.String?.sval);
      if (parts.at(-1) !== name || (parts.length > 1 && parts.at(-2) !== schema)) continue;
      answer = (statement.node.options ?? []).some((option: Parsed) => option?.DefElem?.defname === 'security' && (option.DefElem.arg?.Boolean?.boolval === true || option.DefElem.arg?.Integer?.ival === 1));
    }
  }
  return answer;
}

/** Why a grant of a declared function cannot hold, read from the migrations; null when it can. */
function functionProblem(grant: DatabaseGrant, scopes: readonly DatabaseScope[], analyses: readonly Parsed[]): string | null {
  const home = scopes.find((scope) => scope.schema === grant.schema);
  if (grant.kind !== 'execute' || grant.verb === 'revoke' || home === undefined) return null;
  const definer = definerIn(analyses, home.name, grant.schema, grant.name as string);
  if (definer === null) return `no active migration of database ${home.name} creates ${grant.schema}.${grant.name}`;
  return definer ? null : `${grant.schema}.${grant.name} is not SECURITY DEFINER: the role would need rights on the tables it reads`;
}

/** The findings of every grants file of the tree. */
export function grantsFindings({ repoRoot, files, scopes, analyses }: { repoRoot: string; files: readonly string[]; scopes: readonly DatabaseScope[]; analyses: readonly Parsed[] }): Finding[] {
  return files.filter(isGrantsFile).flatMap((file) => {
    const at = (line: number, message: string): Finding => found(DB_GRANT_SHAPE, file, `${file}:${line} ${message}`, { line });
    const text = readText(repoRoot, file);
    if (text === null) return [at(1, 'is not a readable SQL file')];
    const { grants, problems } = readGrants(text);
    return [...problems.map((problem) => at(problem.line, problem.message)), ...grants.flatMap((grant) => {
      const message = grantProblem(grant, scopes) ?? functionProblem(grant, scopes, analyses);
      return message === null ? [] : [at(grant.line, message)];
    })];
  });
}
