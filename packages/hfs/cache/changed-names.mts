// changed-names.mts - the files that take a changed name: which files of a side import, by name, an export whose declared type the lane changed
// (contexts/lane/check/fast-level.yaml). The fast level lints them beside the changed files, because a type-aware rule reads the types of what a file
// imports, so a signature can break a file nobody touched while its types stay green.
//
// It is narrower than the dirty set of the full lint (import-graph.mts `dirtySetOf`), which also follows a type through every signature that names it and,
// for one new export of a widely imported file, reaches thousands of files: a name that was added breaks nobody, and a file is judged for the names it takes
// itself, directly or through re-exports. What a changed type does through the signature of another file is the full level's to find.
// Everything is pure over its inputs (the compiler, a file reader), so a spec drives it with fixtures.
import path from 'node:path';
import type TypeScript from 'typescript';
import { compilerOptionsOf, localTarget, type GraphHost } from './import-graph.mjs';
import { declarationSurface, isEmittableSource } from '../runtime/scripts/lib/declaration-surface.mjs';

type Ts = typeof TypeScript;

/** The two texts of a changed file: at the base of the lane and now; null where it does not exist. */
export interface ChangedText { readonly before: string | null; readonly after: string | null }

/** What the takers are read from: the graph host without its hashes. */
export type NamesHost = Omit<GraphHost, 'hashOf'>;

/** Any name of a module: a namespace, a dynamic import, `export *`. */
const ANY = '*';

/** A name a file takes from a module: itself (`as` undefined), or to hand it on under the name `as`. */
interface Taken { readonly from: string; readonly name: string; readonly as?: string }

/** The declared surface of one file by name: the text of each declaration with the identifiers it mentions, what each export stands for, and the names whose type is inferred. */
interface Surface {
  readonly declared: Map<string, { text: string; mentions: Set<string> }>;
  readonly exports: Map<string, string>;
  readonly inferred: ReadonlySet<string>;
}

const hasModifier = (ts: Ts, node: TypeScript.Node, kind: TypeScript.SyntaxKind): boolean => ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind);

/** The names one top-level statement of a declaration file declares. */
function declaredBy(ts: Ts, statement: TypeScript.Statement): string[] {
  if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.map((declaration) => declaration.name).filter(ts.isIdentifier).map((name) => name.text);
  if (ts.isExportAssignment(statement)) return ['default'];
  const named = statement as TypeScript.Statement & { name?: TypeScript.Node };
  if (named.name !== undefined && ts.isIdentifier(named.name)) return [named.name.text];
  return hasModifier(ts, statement, ts.SyntaxKind.DefaultKeyword) ? ['default'] : [];
}

/** The surface of a TypeScript source, from its isolated declaration emit; null when it has none (not TypeScript, or the compiler cannot read it). */
function surfaceOf(ts: Ts, options: TypeScript.CompilerOptions, file: string, text: string): Surface | null {
  if (!isEmittableSource(file)) return null;
  let emitted: ReturnType<typeof declarationSurface>;
  try { emitted = declarationSurface(ts, file, text, options.module); } catch { return null; }
  if (emitted === null) return null;
  const source = ts.createSourceFile('surface.d.ts', emitted.outputText, ts.ScriptTarget.Latest, false);
  const declared: Surface['declared'] = new Map();
  const exports: Surface['exports'] = new Map();
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      if (statement.moduleSpecifier === undefined && clause !== undefined && ts.isNamedExports(clause)) for (const element of clause.elements) exports.set(element.name.text, (element.propertyName ?? element.name).text);
      continue;
    }
    if (ts.isImportDeclaration(statement)) continue;
    const mentions = new Set<string>();
    const visit = (node: TypeScript.Node): void => { if (ts.isIdentifier(node)) mentions.add(node.text); ts.forEachChild(node, visit); };
    visit(statement);
    for (const name of declaredBy(ts, statement)) {
      const known = declared.get(name);
      // an overload, or an interface merged with another declaration of its name
      declared.set(name, { text: `${known?.text ?? ''}${emitted.outputText.slice(statement.pos, statement.end)}`, mentions: new Set([...known?.mentions ?? [], ...mentions]) });
      if (hasModifier(ts, statement, ts.SyntaxKind.DefaultKeyword) || ts.isExportAssignment(statement)) exports.set('default', name);
      else if (hasModifier(ts, statement, ts.SyntaxKind.ExportKeyword)) exports.set(name, name);
    }
  }
  // the name of a problem is that of the export or of a member of it: a member of something is any of them
  const problems = emitted.problems.map((problem) => (problem.name === 'default export' ? 'default' : problem.name));
  return { declared, exports, inferred: new Set(problems.every((name) => declared.has(name)) ? problems : declared.keys()) };
}

/**
 * The exports `file` had at the base whose type is another now: the text of the declaration changed, it mentions a declaration of the file that did, or its type is
 * inferred and the file changed. An export that was added is not one (nobody took it before), nor one that is gone (the type check names whoever still takes it).
 */
export function changedExports(ts: Ts, options: TypeScript.CompilerOptions, file: string, { before, after }: ChangedText): Set<string> {
  if (before === null || after === null || before === after) return new Set();
  const old = surfaceOf(ts, options, file, before), now = surfaceOf(ts, options, file, after);
  if (old === null || now === null) return new Set();
  const changed = new Set([...now.declared].filter(([name, declaration]) => now.inferred.has(name) || old.declared.get(name)?.text !== declaration.text).map(([name]) => name));
  for (let grew = true; grew;) {
    grew = false;
    for (const [name, { mentions }] of now.declared) if (!changed.has(name) && [...mentions].some((mention) => changed.has(mention))) { changed.add(name); grew = true; }
  }
  return new Set([...now.exports].filter(([name, declaration]) => old.exports.has(name) && (changed.has(declaration) || old.exports.get(name) !== declaration)).map(([name]) => name));
}

/** The names a file takes from other modules, and the ones it hands on. */
function takenBy(ts: Ts, file: string, text: string): Taken[] {
  const taken: Taken[] = [];
  const imported = new Map<string, { from: string; name: string }>();
  const handedOn: { local: string; as: string }[] = [];
  const literal = (node: TypeScript.Node | undefined): string | null => (node !== undefined && ts.isStringLiteralLike(node) ? node.text : null);
  const importing = (node: TypeScript.ImportDeclaration, from: string): void => {
    const clause = node.importClause, bindings = clause?.namedBindings;
    const add = (local: string, name: string): void => { imported.set(local, { from, name }); taken.push({ from, name }); };
    if (clause?.name !== undefined) add(clause.name.text, 'default');
    if (bindings !== undefined && ts.isNamespaceImport(bindings)) add(bindings.name.text, ANY);
    else if (bindings !== undefined) for (const element of bindings.elements) add(element.name.text, (element.propertyName ?? element.name).text);
  };
  const exporting = (node: TypeScript.ExportDeclaration, from: string | null): void => {
    const clause = node.exportClause;
    if (from !== null && clause === undefined) taken.push({ from, name: ANY, as: ANY });
    else if (from !== null && clause !== undefined && ts.isNamespaceExport(clause)) taken.push({ from, name: ANY, as: clause.name.text });
    else if (clause !== undefined && ts.isNamedExports(clause)) for (const element of clause.elements) {
      const name = (element.propertyName ?? element.name).text;
      if (from === null) handedOn.push({ local: name, as: element.name.text });
      else taken.push({ from, name, as: element.name.text });
    }
  };
  const visit = (node: TypeScript.Node): void => {
    if (ts.isImportDeclaration(node)) { const from = literal(node.moduleSpecifier); if (from !== null) importing(node, from); return; }
    if (ts.isExportDeclaration(node)) { exporting(node, literal(node.moduleSpecifier)); return; }
    const from = ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require')) ? literal(node.arguments[0])
      : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) ? literal(node.argument.literal)
      : ts.isExternalModuleReference(node) ? literal(node.expression) : null;
    if (from !== null) taken.push({ from, name: ANY });
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false));
  return [...taken, ...handedOn.flatMap(({ local, as }) => { const source = imported.get(local); return source === undefined ? [] : [{ ...source, as }]; })];
}

/** Whether `text` holds `name` as a word of its own. */
const says = (text: string, name: string): boolean => {
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) if (!/[\w$]/u.test(text[at - 1] ?? ' ') && !/[\w$]/u.test(text[at + name.length] ?? ' ')) return true;
  return false;
};

/** Whether a text can take one of `names`: it says the name, hands a whole module on, or takes a default under a name of its own. */
function mayTake(text: string, names: ReadonlySet<string>): boolean {
  if (/\bexport\s*\*/u.test(text)) return true;
  if (names.has('default') && /\bimport\s+(?:type\s+)?[\w$]+\s*(?:,|from\b)|\bimport\s*\(|\bdefault\s+as\b/u.test(text)) return true;
  return [...names].some((name) => name !== 'default' && says(text, name));
}

/**
 * The files among `files` (side-relative posix) that take a changed export of one of `changes`, themselves changed or not, sorted. A name is followed through the
 * files that hand it on, and a namespace or a dynamic import takes a name its text says.
 */
export function takersOf(host: NamesHost, files: readonly string[], changes: ReadonlyMap<string, ChangedText>): string[] {
  const { ts } = host;
  const options = compilerOptionsOf(ts, host.sideRoot, host.readText, host.fileExists);
  const queue = [...changes].map(([file, texts]) => ({ file, names: changedExports(ts, options, file, texts) })).filter(({ names }) => names.size > 0);
  const takers = new Set<string>();
  const followed = new Set<string>();
  const texts = new Map<string, string>();
  const taken = new Map<string, Taken[]>();
  const targets = new Map<string, string | null>();
  const textOf = (file: string): string => {
    let text = texts.get(file);
    if (text === undefined) { text = host.readText(path.join(host.sideRoot, file)) ?? ''; texts.set(file, text); }
    return text;
  };
  const targetOf = (file: string, from: string): string | null => {
    const key = `${path.posix.dirname(file)}\0${from}`;
    let target = targets.get(key);
    if (target === undefined) { target = localTarget(host, options, file, from); targets.set(key, target); }
    return target;
  };
  while (queue.length > 0) {
    const { file, names } = queue.pop() as { file: string; names: Set<string> };
    const fresh = new Set([...names].filter((name) => !followed.has(`${file}\0${name}`)));
    for (const name of fresh) followed.add(`${file}\0${name}`);
    if (fresh.size === 0) continue;
    for (const other of files) {
      const text = textOf(other);
      if (other === file || !mayTake(text, fresh)) continue;
      let all = taken.get(other);
      if (all === undefined) { all = takenBy(ts, other, text); taken.set(other, all); }
      const on = new Set<string>();
      for (const { from, name, as } of all) {
        const hit = [...fresh].filter((one) => name === one || (name === ANY && (as === ANY ? one !== 'default' : as !== undefined || says(text, one))));
        if (hit.length === 0 || targetOf(other, from) !== file) continue;
        if (as === undefined) takers.add(other);
        else for (const one of as === ANY ? hit : [as]) on.add(one);
      }
      if (on.size > 0) queue.push({ file: other, names: on });
    }
  }
  return [...takers].sort();
}
