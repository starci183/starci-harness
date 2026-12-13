// database-cross-schema.mts - R459 DB_CROSS_SCHEMA_REFERENCE and R460 BE_CROSS_DATABASE_SQL: every database an app declares in hfs.json `databases` owns ONE
// schema and stays splittable into its own service later ("database per service", owner 2026-12-13). A migration of database A never names an object of the
// schema of another declared database B (no foreign key, view, function, trigger or insert across the line), and a back-end module of A never writes B's tables
// in its SQL. Modules talk through APIs or queue events; splitting one out is then a pg_dump of its schema plus a new URL.
import { found, readText } from './read.mjs';
import { migrationDatabase } from './database-constants.mjs';
import { databasesOf } from '../databases.mjs';
import type { Finding, Parsed } from './rule-types.mjs';

export const DB_CROSS_SCHEMA_REFERENCE = 'DB_CROSS_SCHEMA_REFERENCE';
export const BE_CROSS_DATABASE_SQL = 'BE_CROSS_DATABASE_SQL';

/** The shared infrastructure schemas no database owns: shared helpers (`private.set_updated_at`), extensions and the catalogs. An app adds more as hfs.json `db.sharedSchemas`. */
export const SHARED_SCHEMAS = Object.freeze(['private', 'extensions', 'pg_catalog', 'information_schema']);

/** The schemas an app declares shared, on top of the built-in ones. */
function sharedSchemasOf(declaration: Parsed): Set<string> {
  const declared = declaration?.db?.sharedSchemas;
  return new Set([...SHARED_SCHEMAS, ...(Array.isArray(declared) ? declared.filter((name: unknown): name is string => typeof name === 'string') : [])]);
}

/** Schema -> the database that owns it, for every declared database whose schema is not shared. A schema two databases declare belongs to neither (nothing to split on). */
function schemaOwners(declaration: Parsed): Map<string, string> {
  const shared = sharedSchemasOf(declaration);
  const owners = new Map<string, string | null>();
  for (const database of databasesOf(declaration)) {
    if (database.schema === '' || shared.has(database.schema)) continue;
    owners.set(database.schema, owners.has(database.schema) ? null : database.name);
  }
  return new Map([...owners].filter((entry): entry is [string, string] => entry[1] !== null));
}

/** The source text with its `--` and block comments blanked (newlines kept, so a line number still counts); quoted text is kept. */
export function withoutSqlComments(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const c = sql[i]!;
    const next = sql[i + 1];
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < sql.length && sql[j] !== c) j += 1;
      out += sql.slice(i, j + 1);
      i = j + 1;
    } else if (c === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
    } else if (c === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      const stop = end < 0 ? sql.length : end + 2;
      out += sql.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

/** One object of another schema a statement names. */
interface Reference { schema: string; name: string; line: number }

const names = (list: Parsed): string[] => (list ?? []).map((item: Parsed) => item?.String?.sval).filter((part: unknown): part is string => typeof part === 'string');

/** The qualified names a parsed statement carries: every relation (foreign key target, FROM, JOIN, INSERT, trigger table), qualified function call and qualified type. */
function astReferences(value: Parsed, out: Array<{ schema: string; name: string }>): void {
  if (value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) { for (const item of value) astReferences(item, out); return; }
  if (typeof value.relname === 'string' && typeof value.schemaname === 'string' && value.schemaname !== '') out.push({ schema: value.schemaname, name: value.relname });
  const qualified = (list: Parsed) => { const parts = names(list); if (parts.length > 1) out.push({ schema: parts.at(-2)!, name: parts.at(-1)! }); };
  if (Array.isArray(value.funcname)) qualified(value.funcname);
  if (Array.isArray(value.names) && typeof value.typemod === 'number') qualified(value.names);
  for (const child of Object.values(value)) astReferences(child, out);
}

/** A qualified name after a SQL keyword that reads or writes an object (`from b.x`, `join b.x`, `references b.x`, `insert into b.x`, `update b.x`, `execute function b.f(`; no `on`, which an alias condition `on b.id = ...` would match). */
const SQL_REFERENCE = /\b(?:from|join|into|update|references|table|only|function|procedure|view)\s+(?:if\s+exists\s+)?"?([a-z_][a-z0-9_]*)"?\s*\.\s*"?([a-z_][a-z0-9_]*)"?/gi;

/** The body text of a function or DO statement (its `as` option / `$$` argument), which the AST keeps as one string. */
function bodyOf(statement: Parsed): string {
  const options = statement.type === 'CreateFunctionStmt' ? statement.node?.options : statement.type === 'DoStmt' ? statement.node?.args : [];
  return (options ?? []).filter((option: Parsed) => option?.DefElem?.defname === 'as')
    .flatMap((option: Parsed) => (option.DefElem.arg?.List?.items ?? [option.DefElem.arg]).map((item: Parsed) => item?.String?.sval ?? ''))
    .join('\n');
}

/** Every object of a schema other than `own` that a body of SQL names, with the line it sits on (counted from `firstLine`). */
function textReferences(text: string, firstLine: number): Reference[] {
  const clean = withoutSqlComments(text);
  const out: Reference[] = [];
  for (const match of clean.matchAll(SQL_REFERENCE)) {
    out.push({ schema: match[1]!.toLowerCase(), name: match[2]!.toLowerCase(), line: firstLine + clean.slice(0, match.index).split('\n').length - 1 });
  }
  return out;
}

/** The line a reference sits on: the first line from the statement's start (comments blanked) that writes `schema.name`; the statement's own line when the text is not at hand. */
function lineOf(clean: string[] | null, from: number, ref: { schema: string; name: string }): number {
  if (clean === null) return from;
  const pattern = new RegExp(`\\b${ref.schema}\\s*\\.\\s*"?${ref.name}\\b`, 'i');
  const at = clean.findIndex((line, index) => index >= from - 1 && pattern.test(line));
  return at < 0 ? from : at + 1;
}

/**
 * R459 DB_CROSS_SCHEMA_REFERENCE over the active migrations: a migration of database A that names an object in the schema of another declared database B
 * (a foreign key `references b.x`, a join or select of a view or function `from b.x`, a trigger on `b.x`, an `insert into b.x`, a qualified function or type)
 * is a finding naming the file, the line and both databases. The shared infrastructure schemas (`private`, `extensions`, `pg_catalog`, `information_schema`
 * and `db.sharedSchemas`) belong to no database and are always legal; `public` counts only when another declared database lives in it. Comments never count.
 */
export function crossSchemaFindings(analyses: Parsed[], declaration: Parsed, repoRoot?: string): Finding[] {
  const owners = schemaOwners(declaration);
  const schemaOf = new Map(databasesOf(declaration).map((database) => [database.name, database.schema]));
  const findings: Finding[] = [];
  for (const { file, facts } of analyses) {
    const database = migrationDatabase(file);
    if (database === null || !schemaOf.has(database)) continue;
    const text = repoRoot === undefined ? null : readText(repoRoot, file);
    const clean = text === null ? null : withoutSqlComments(text).split('\n');
    const seen = new Set<string>();
    for (const statement of facts?.statements ?? []) {
      const refs: Reference[] = [];
      const fromAst: Array<{ schema: string; name: string }> = [];
      astReferences(statement.node, fromAst);
      for (const ref of fromAst) refs.push({ ...ref, line: lineOf(clean, statement.line, ref) });
      refs.push(...textReferences(bodyOf(statement), statement.line));
      for (const ref of refs) {
        const other = owners.get(ref.schema);
        if (other === undefined || other === database) continue;
        const key = `${ref.line}:${ref.schema}.${ref.name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push(found(DB_CROSS_SCHEMA_REFERENCE, file, `${file}:${ref.line} (database "${database}") names ${ref.schema}.${ref.name}, an object of the schema "${ref.schema}" of database "${other}"; a database owns one schema and never reads or writes another's (no foreign key, view, function, trigger or insert across schemas): talk to "${other}" through its module API or a queue event, and keep any shared helper in schema private`, { line: ref.line, database, otherDatabase: other, object: `${ref.schema}.${ref.name}` }));
      }
    }
  }
  return findings;
}

/** A back-end source file of a module (a spec and the test tree aside). */
const BE_SOURCE = /^be\/(?:src|apps)\/.*\.[cm]?ts$/;
const BE_TEST = /\.(?:spec|test)\.[cm]?ts$|^be\/src\/tests\//;

/** The database a back-end file belongs to: the module folder is named for a declared database (`modules/<layer>/<database>/...` or `features/<kind>/<database>/...`). Null when the file's module is no database's. */
export function moduleDatabase(file: string, databaseNames: ReadonlySet<string>): string | null {
  const [root, src, tree, , name] = file.split('/');
  return root === 'be' && src === 'src' && (tree === 'modules' || tree === 'features') && name !== undefined && databaseNames.has(name) ? name : null;
}

/** Every string literal and template text of a TypeScript source, as `{ text, line }` (a template keeps its literal parts; a `${}` hole is blanked). */
function sourceStrings(ts: typeof import('typescript'), file: string, text: string): Array<{ text: string; line: number }> {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: Array<{ text: string; line: number }> = [];
  const at = (node: Parsed) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const visit = (node: Parsed): void => {
    if (ts.isStringLiteralLike(node)) out.push({ text: node.text, line: at(node) });
    else if (ts.isTemplateExpression(node)) out.push({ text: node.head.text + node.templateSpans.map((span: Parsed) => ` x ${span.literal.text}`).join(''), line: at(node) });
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/**
 * R460 BE_CROSS_DATABASE_SQL: a back-end source file of the module of database A whose raw SQL (any string or template that reads like SQL: a keyword, then
 * `<schema>.<table>`) names a table in the schema of another declared database B. HEURISTIC and limited on purpose: the declaration maps a database to the
 * be APPS that connect to it, never a module to a database, so the module is read from its folder: `be/src/modules/<layer>/<name>/` or
 * `be/src/features/<kind>/<name>/` where `<name>` is a declared database's name (`modules/domain/launch/` belongs to database `launch`). A file whose module
 * carries no database's name is not judged (it has no database to cross from), and only an explicitly qualified name counts: an unqualified table lands in the
 * connection's own schema.
 */
export function crossDatabaseSqlFindings({ repoRoot, files, declaration, ts }: { repoRoot: string; files: string[]; declaration: Parsed; ts: typeof import('typescript') | null }): Finding[] {
  const databases = databasesOf(declaration);
  const owners = schemaOwners(declaration);
  if (ts === null || databases.length < 2 || owners.size === 0) return [];
  const databaseNames = new Set(databases.map((database) => database.name));
  const findings: Finding[] = [];
  for (const file of files) {
    if (!BE_SOURCE.test(file) || BE_TEST.test(file)) continue;
    const database = moduleDatabase(file, databaseNames);
    if (database === null) continue;
    const text = readText(repoRoot, file);
    if (text === null) continue;
    const seen = new Set<string>();
    for (const literal of sourceStrings(ts, file, text)) {
      for (const ref of textReferences(literal.text, literal.line)) {
        const other = owners.get(ref.schema);
        if (other === undefined || other === database) continue;
        const key = `${literal.line}:${ref.schema}.${ref.name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push(found(BE_CROSS_DATABASE_SQL, file, `${file}:${ref.line} (module of database "${database}") names ${ref.schema}.${ref.name} in raw SQL, a table of the schema "${ref.schema}" of database "${other}"; a module never reads another database's tables: call the "${other}" module's API or react to its queue event`, { line: ref.line, database, otherDatabase: other, object: `${ref.schema}.${ref.name}` }));
      }
    }
  }
  return findings;
}
