// database-functions.mts - DB_FUNCTION_MISSING (`db-migration-path`): a database function the back end calls by name is created by an active migration. A capability copied without its
// migration (an app's own platform/queue calling `public.queue_write`; the functions `@starci/jobs` calls are checked by the package at its start) compiles, passes its unit specs and fails at the first call.
// Read: every string of be/ source that is a function ruleParams.be.dbFunctions or hfs.json `sides.be.dbFunctions` lists, in `public` or a declared schema (an extension's own
// schema is no migration's), and every template string `${schema}.<name>` whose name one of those lists carries: that name must exist in some schema an
// active migration writes (a capability may own a schema beside the database's, such as `core_jobs`).
// It does not say which connection a call runs on: a function that exists in another database's schema of the same name passes here.
import { found, readText } from './read.mjs';
import { databasesOf } from '../databases.mjs';
import { loadSlotManifest } from '../slots.mjs';
import { isActiveMigration } from './database-constants.mjs';
import { byCodeUnit } from '../../../../lint/order.mjs';
import type { Finding, Parsed, Ts } from './rule-types.mjs';

export const DB_FUNCTION_MISSING = 'DB_FUNCTION_MISSING';
const SOURCE = /^be\/(?:src|apps)\/.*\.ts$/u;
const TEST = /(?:\.|-)spec\.ts$|\/tests\//u;
const STATEMENT = /\b(create(?:\s+or\s+replace)?|drop)\s+function\s+(?:if\s+exists\s+)?"?([a-z_][a-z0-9_]*)"?\s*\.\s*"?([a-z_][a-z0-9_]*)"?/giu;

/** The functions the active migrations leave, as `schema.name`; the last create or drop of a name decides. */
function createdFunctions(repoRoot: string, files: readonly string[]): Set<string> {
  const created = new Set<string>();
  for (const file of files.filter(isActiveMigration).sort(byCodeUnit)) {
    const text = (readText(repoRoot, file) ?? '').replace(/--[^\n]*/gu, '');
    for (const [, verb = '', schema = '', name = ''] of text.matchAll(STATEMENT)) {
      const key = `${schema}.${name}`.toLowerCase();
      if (verb.toLowerCase() === 'drop') created.delete(key); else created.add(key);
    }
  }
  return created;
}

export function databaseFunctionFindings({ repoRoot, files, declaration, ts }: { repoRoot: string; files: readonly string[]; declaration: Parsed; ts: Ts | null }): Finding[] {
  const schemas = new Set(databasesOf(declaration).map((scope) => scope.schema));
  if (ts === null || schemas.size === 0) return [];
  schemas.add('public');
  const own = Array.isArray(declaration?.sides?.be?.dbFunctions) ? declaration.sides.be.dbFunctions : [];
  const listed = new Set<string>([...(loadSlotManifest().ruleParams?.be?.dbFunctions ?? []), ...own].map((entry: Parsed) => String(entry?.name)).filter((name) => schemas.has(name.split('.')[0] ?? '') && name.includes('.')));
  const names = new Set([...listed].map((name) => name.split('.')[1]));
  const created = createdFunctions(repoRoot, files);
  const createdNames = new Set([...created].map((name) => name.split('.')[1]));
  const findings: Finding[] = [];
  for (const file of files.filter((name) => SOURCE.test(name) && !TEST.test(name))) {
    const text = readText(repoRoot, file);
    if (text === null || ![...names].some((name) => text.includes(`.${name}`))) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const reported = new Set<string>();
    const report = (node: Parsed, name: string, where: string): void => {
      if (reported.has(name)) return;
      reported.add(name);
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      findings.push(found(DB_FUNCTION_MISSING, file, `${file}:${line} calls ${name}, which no active migration ${where}: add the migration of this capability to the database it runs on`, { line }));
    };
    const visit = (node: Parsed): void => {
      if (ts.isStringLiteralLike(node) && listed.has(node.text) && !created.has(node.text)) report(node, node.text, 'creates');
      if (ts.isTemplateExpression(node) && node.head.text === '' && node.templateSpans.length === 1) {
        const name = /^\.([a-z_][a-z0-9_]*)$/u.exec(node.templateSpans[0]?.literal.text ?? '')?.[1];
        if (name !== undefined && names.has(name) && !createdNames.has(name)) report(node, `<schema>.${name}`, 'creates in any schema');
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return findings;
}
