// module-names.mts - which names a file takes from a module, and by which names a module passes on what others declare (contexts/lane/cache/edit-reach.yaml).
//
// Read from the syntax tree alone. What it cannot follow by name it says to be taken whole, so a reader of these answers may count too much and never too little.
import type TypeScript from 'typescript';

type Ts = typeof TypeScript;
/** Stands for every name of a module. */
export const EVERY_NAME = '*';
/** Between a module and the name taken from it, where the two stand in one word. */
export const NAME = ' ';

/** An import by a plain template literal: the one form the compiler's preprocessor passes over (it finds every other call and import type, and none that stands in a comment). */
const BY_TEMPLATE = /\b(?:import|require)\s*\(\s*`([^`$\n]+)`/gu;
/** The modules a text takes whole in that form; one named in a comment counts too. */
export const calledModules = (text: string): string[] => [...text.matchAll(BY_TEMPLATE)].map((match) => match[1] as string);

/** A name another module is asked for, and what the statement that asks says of it: whether only as a type, and a doc comment with a tag, which rules read. */
export interface Asked { readonly specifier: string; readonly name: string; readonly said: string }
/** How the names of one module come about. */
export interface ModuleShape {
  /** What the file declares itself, exported or not: these names stand with the whole file. */
  readonly own: ReadonlySet<string>;
  /** The names it passes on from another module. */
  readonly passed: ReadonlyMap<string, Asked>;
  /** The modules it passes on without naming anything. */
  readonly stars: readonly string[];
  /** The module is itself one thing (`export =`), or no module: its names cannot be told apart. */
  readonly unsure: boolean;
}

const specifierOf = (ts: Ts, node: TypeScript.Expression | undefined): string | null => (node !== undefined && ts.isStringLiteralLike(node) ? node.text : null);
const sayingOf = (source: TypeScript.SourceFile, typeOnly: boolean, ...nodes: readonly TypeScript.Node[]): string => {
  const tags = nodes.map((node) => source.text.slice(node.getFullStart(), node.getStart(source))).filter((lead) => lead.includes('@')).join('');
  return `${typeOnly ? 'type' : ''}${tags}`;
};

/** The names a statement asks another module for, by the name each has here; null when it asks for the whole module. */
function askedBy(ts: Ts, source: TypeScript.SourceFile, statement: TypeScript.ImportDeclaration | TypeScript.ExportDeclaration, specifier: string): [here: string, asked: Asked][] | null {
  if (ts.isImportDeclaration(statement)) {
    const clause = statement.importClause, bindings = clause?.namedBindings;
    if (clause === undefined || (bindings !== undefined && ts.isNamespaceImport(bindings))) return null;
    const typeOnly = clause.isTypeOnly;
    return [
      ...(clause.name === undefined ? [] : [[clause.name.text, { specifier, name: 'default', said: sayingOf(source, typeOnly, statement) }] as [string, Asked]]),
      ...(bindings?.elements ?? []).map((element): [string, Asked] => [element.name.text, { specifier, name: (element.propertyName ?? element.name).text, said: sayingOf(source, typeOnly || element.isTypeOnly, statement, element) }]),
    ];
  }
  if (statement.exportClause === undefined || !ts.isNamedExports(statement.exportClause)) return null;
  return statement.exportClause.elements.map((element): [string, Asked] => [element.name.text, { specifier, name: (element.propertyName ?? element.name).text, said: sayingOf(source, statement.isTypeOnly || element.isTypeOnly, statement, element) }]);
}

/** The names a `declare module 'x'` block adds or adds to; null when it holds anything but plain declarations, or nothing. */
function addedNames(ts: Ts, block: TypeScript.ModuleDeclaration): string[] | null {
  const statements = block.body !== undefined && ts.isModuleBlock(block.body) ? [...block.body.statements] : [], names: string[] = [];
  for (const statement of statements) {
    if ((ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isFunctionDeclaration(statement) || ts.isEnumDeclaration(statement)) && statement.name !== undefined) names.push(statement.name.text);
    else if (ts.isVariableStatement(statement)) names.push(...statement.declarationList.declarations.flatMap((declaration) => boundNames(ts, declaration.name)));
    else return null;
  }
  return names.length === 0 ? null : names;
}

/**
 * The names `source` takes from each module it names, EVERY_NAME for a module taken whole: by a namespace, a star, a side effect, `require`, a dynamic import or an import type.
 * A block that adds to a module takes the names it adds to. `named` is every place the compiler's preprocessor finds a module name at, by its position; one that no statement with names accounts for takes the module whole.
 */
export function takenNames(ts: Ts, source: TypeScript.SourceFile, named: readonly { readonly fileName: string; readonly pos: number }[]): Map<string, Set<string>> {
  const taken = new Map<string, Set<string>>(), accounted = new Set<number>();
  const take = (specifier: string, name: string): void => { const names = taken.get(specifier) ?? new Set<string>(); names.add(name); taken.set(specifier, names); };
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
    const specifier = specifierOf(ts, statement.moduleSpecifier);
    if (specifier === null) continue;
    const asked = askedBy(ts, source, statement, specifier);
    // `import {} from 'x'` runs the module and takes nothing: it stands whole
    if (asked === null || asked.length === 0) continue;
    accounted.add((statement.moduleSpecifier as TypeScript.Expression).getStart(source));
    for (const [, { name }] of asked) take(specifier, name);
  }
  // `declare module 'x' { interface Y {} }` rests on the names it adds to, and the bare import that has to stand beside it asks for no more
  const added = new Map<string, string[] | null>();
  for (const statement of source.statements) if (ts.isModuleDeclaration(statement) && ts.isStringLiteral(statement.name)) {
    const names = addedNames(ts, statement), before = added.get(statement.name.text);
    added.set(statement.name.text, names === null || before === null ? null : [...(before ?? []), ...names]);
  }
  for (const statement of source.statements) {
    const place = ts.isModuleDeclaration(statement) ? statement.name : ts.isImportDeclaration(statement) && statement.importClause === undefined ? statement.moduleSpecifier : undefined;
    const names = place !== undefined && ts.isStringLiteral(place) ? added.get(place.text) : undefined;
    if (place === undefined || names === undefined || names === null) continue;
    accounted.add(place.getStart(source));
    for (const name of names) take((place as TypeScript.StringLiteral).text, name);
  }
  for (const { fileName, pos } of named) if (!accounted.has(pos)) take(fileName, EVERY_NAME);
  for (const specifier of calledModules(source.text)) take(specifier, EVERY_NAME);
  return taken;
}

function boundNames(ts: Ts, name: TypeScript.BindingName): string[] {
  return ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((element) => (ts.isOmittedExpression(element) ? [] : boundNames(ts, element.name)));
}

/** How the names of the module `source` come about. */
export function shapeOf(ts: Ts, source: TypeScript.SourceFile): ModuleShape {
  const own = new Set<string>(), passed = new Map<string, Asked>(), stars: string[] = [], bindings = new Map<string, Asked>(), exported: [here: string, local: string, said: string][] = [];
  let unsure = false, isModule = false;
  const modified = (statement: TypeScript.Statement, kind: TypeScript.SyntaxKind): boolean => ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((modifier) => modifier.kind === kind) === true;
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      isModule = true;
      const specifier = specifierOf(ts, statement.moduleSpecifier);
      if (specifier === null) { unsure = true; continue; }
      const clause = statement.importClause, whole = clause?.namedBindings !== undefined && ts.isNamespaceImport(clause.namedBindings) ? clause.namedBindings.name.text : undefined;
      if (whole !== undefined) bindings.set(whole, { specifier, name: EVERY_NAME, said: '' });
      if (clause?.name !== undefined) bindings.set(clause.name.text, { specifier, name: 'default', said: '' });
      for (const [here, asked] of askedBy(ts, source, statement, specifier) ?? []) bindings.set(here, asked);
    } else if (ts.isExportDeclaration(statement)) {
      isModule = true;
      const specifier = specifierOf(ts, statement.moduleSpecifier), clause = statement.exportClause;
      if (specifier === null) {
        if (clause === undefined || !ts.isNamedExports(clause)) { unsure = true; continue; }
        for (const element of clause.elements) exported.push([element.name.text, (element.propertyName ?? element.name).text, sayingOf(source, statement.isTypeOnly || element.isTypeOnly, statement, element)]);
      } else if (clause === undefined) stars.push(specifier);
      else if (ts.isNamespaceExport(clause)) passed.set(clause.name.text, { specifier, name: EVERY_NAME, said: sayingOf(source, statement.isTypeOnly, statement) });
      else for (const [here, asked] of askedBy(ts, source, statement, specifier) ?? []) passed.set(here, asked);
    } else if (ts.isExportAssignment(statement)) {
      isModule = true;
      if (statement.isExportEquals === true) unsure = true;
      else if (ts.isIdentifier(statement.expression)) exported.push(['default', statement.expression.text, sayingOf(source, false, statement)]);
      else own.add('default');
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) for (const name of boundNames(ts, declaration.name)) own.add(name);
      if (modified(statement, ts.SyntaxKind.ExportKeyword)) isModule = true;
    } else if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement) || ts.isImportEqualsDeclaration(statement)) {
      if (statement.name !== undefined) own.add(statement.name.text);
      if (modified(statement, ts.SyntaxKind.DefaultKeyword)) own.add('default');
      if (modified(statement, ts.SyntaxKind.ExportKeyword) || (ts.isImportEqualsDeclaration(statement) && ts.isExternalModuleReference(statement.moduleReference))) isModule = true;
    }
  }
  for (const [here, local, said] of exported) {
    const from = own.has(local) ? undefined : bindings.get(local);
    if (from === undefined) own.add(here);
    else passed.set(here, { ...from, said: `${from.said}${said}` });
  }
  return { own, passed, stars, unsure: unsure || !isModule };
}
