import path from 'node:path';
import type { Expression, CompilerOptions, Declaration, Decorator, Node, Program, PropertyName, SourceFile, Symbol as TsSymbol, Type, TypeChecker, CallExpression, Statement } from 'typescript';
import { canonical } from './config.mjs';
import type { ArchitectureConfig, TypeScriptApi } from './config.mjs';
import { relativePath } from './typescript.mjs';
import type { TypeContext } from './type-context.mjs';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import { allowsFile } from '../allows.mjs';
import { moldOptions, moldSources, originsOfType, packageMoldSources, resolved, type Origin, packageOfDeclaration } from './mold-sources.mjs';
import { hasAnyFlag, sourceLocation } from '../../lib/ts-ast.mjs';

/**
 * The runner of the molds that moved here from the back-end canon. Every mold is a visitor over one walk of each file, so a file
 * is read once however many molds judge it, and the findings of a run are kept by mold. The files of the root workspace packages
 * are judged too (packageMoldSources: the back-end lint covers them): they are tier `package`, with no owner. The checker and the program of a
 * file are asked for only when a mold reads them.
 */
export interface MoldFile {
  /** Side-relative posix path (`../packages/...` for a root package file). */
  rel: string;
  base: string;
  sourceFile: SourceFile;
  checker: TypeChecker;
  program: Program;
  ts: TypeScriptApi;
  context: TypeContext;
  config: ArchitectureConfig;
  hfs: MoldView;
  report: (node: Node | null, message: string, code?: string) => void;
}

/** What one mold does with a file: a visitor of every node, and a step after the walk. */
export interface MoldVisitor {
  node?: (node: Node) => void;
  end?: () => void;
}

/** One mold: the canon rule it replaces, the finding code it emits and its judgement of a file. */
export interface Mold {
  id: string;
  code: string;
  /** Further codes a finding of it can carry. */
  also?: readonly string[];
  judge: (file: MoldFile) => MoldVisitor | null;
  /** False for a rule the back-end canon leaves out of the root packages (`PACKAGE_EXCLUDED`). */
  packages?: false;
}

/** The slot questions the molds ask, over the side's opened manifest. */
export interface MoldView {
  classify: (rel: string) => { slot?: string | undefined; bindings?: Record<string, string> | undefined };
  slotOf: (rel: string) => string | null;
  tierOf: (rel: string) => string | null;
  ownerOf: (rel: string) => string | null;
  /** The app-slot entry a file matches (`main.ts`, `app.module.ts`, `compose/<area>.ts`, ...), else null. */
  appRole: (rel: string) => { slot: string; entry: string } | null;
  slot: (id: string) => { budget?: Record<string, number>; role?: string; importedBy?: readonly string[] } | undefined;
  params: Record<string, unknown>;
  connections: readonly { name: string; envPrefix: string }[];
}

const PACKAGE = 'package';

export function moldView(config: ArchitectureConfig, inPackage = false): MoldView {
  // A file of a root package is judged as the back-end lint judges it there: tier `package`, and no file has an owner or a slot of the side.
  // every mold asks the same of the same paths, and a declaration is matched against each slot: once per path
  const once = <T,>(read: (rel: string) => T): ((rel: string) => T) => {
    const known = new Map<string, T>();
    return (rel) => {
      if (!known.has(rel)) known.set(rel, read(rel));
      return known.get(rel) as T;
    };
  };
  const classify = once((rel): { slot?: string | undefined; bindings?: Record<string, string> | undefined } =>
    (rel.startsWith('../') ? { slot: 'app.packages' } : config.hfs.classifyPath(rel) as { slot?: string; bindings?: Record<string, string> }));
  const slotOf = (rel: string): string | null => classify(rel).slot ?? null;
  return {
    classify,
    slotOf,
    tierOf: once((rel) => (rel.startsWith('../') ? PACKAGE : inPackage ? null : config.hfs.tierOf(rel) ?? null)),
    ownerOf: once((rel) => (inPackage || rel.startsWith('../') ? null : config.hfs.ownerOf(rel)?.root ?? null)),
    appRole: once((rel) => {
      const slot = slotOf(rel) ?? '';
      if (inPackage || !slot.startsWith('be.app.')) return null;
      const verdict = allowsFile(config.hfs, rel);
      return verdict?.allowed && verdict.entry ? { slot, entry: verdict.entry } : null;
    }),
    slot: (id) => (config.hfs.slot(id) ?? undefined) as ReturnType<MoldView['slot']>,
    params: config.hfs.ruleParams() as unknown as Record<string, unknown>,
    connections: (config.hfs.repo as { connections?: readonly { name: string; envPrefix: string }[] }).connections ?? [],
  };
}

export const isDeclarationPath = (rel: string): boolean => /\.d\.[cm]?ts$/.test(rel);

const memo = new WeakMap<object, Map<string, ArchitectureViolation[]>>();

/** Every finding of every mold of the registry, by mold id, from one walk of the side's files. */
export function runMolds(config: ArchitectureConfig, context: TypeContext, molds: readonly Mold[]): Map<string, ArchitectureViolation[]> {
  const known = memo.get(context);
  if (known) return known;
  const found = new Map<string, ArchitectureViolation[]>(molds.map((mold) => [mold.id, []]));
  const hfs = moldView(config);
  const packageView = moldView(config, true);
  const judgeFile = (rel: string, sourceFile: SourceFile, checker: () => TypeChecker, program: () => Program, view: MoldView, active: readonly Mold[]): void => {
    const visitors: MoldVisitor[] = [];
    for (const mold of active) {
      const report = (node: Node | null, message: string, code = mold.code): void => {
        (found.get(mold.id) as ArchitectureViolation[]).push({ ruleId: code, path: rel, ...(node ? sourceLocation(sourceFile, node) : { line: 1, column: 1 }), message });
      };
      const visitor = mold.judge({
        rel, sourceFile, base: path.posix.basename(rel), ts: context.ts, context, config, hfs: view, report,
        get checker() { return checker(); },
        get program() { return program(); },
      });
      if (visitor) visitors.push(visitor);
    }
    const nodeVisitors = visitors.flatMap((visitor) => (visitor.node ? [visitor.node] : []));
    if (nodeVisitors.length) {
      const visit = (node: Node): void => {
        for (const each of nodeVisitors) each(node);
        // a program that has not been type-checked has not bound its parents yet
        context.ts.forEachChild(node, (child) => {
          if (!child.parent) (child as { parent: Node }).parent = node;
          visit(child);
        });
      };
      visit(sourceFile);
    }
    for (const visitor of visitors) visitor.end?.();
  };
  for (const source of moldSources(config, context)) judgeFile(source.rel, source.sourceFile, () => source.checker, () => source.program, hfs, molds);
  const inPackages = molds.filter((mold) => mold.packages !== false);
  for (const source of packageMoldSources(config, context)) judgeFile(source.rel, source.sourceFile, () => source.checker, () => source.program, packageView, inPackages);
  memo.set(context, found);
  return found;
}

/** The machine check of one mold of the registry. */
export function moldCheck(id: string, molds: () => readonly Mold[]) {
  return ({ config, context }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string } } => ({
    violations: runMolds(config, context as TypeContext, molds()).get(id) ?? [],
    coverage: { status: 'checked' },
  });
}

// -- the small reads every mold shares --------------------------------------------------------------

/**
 * A node without the parentheses around it, expression or type. The canon read a tree that has none, so a mold asks the kind
 * of a child through this, and the parent of a node through `wrapped`.
 */
export function bare<T extends Node>(ts: TypeScriptApi, node: T): T {
  let current: Node = node;
  while (ts.isParenthesizedExpression(current) || ts.isParenthesizedTypeNode(current)) current = ts.isParenthesizedExpression(current) ? current.expression : current.type;
  return current as T;
}

/** The outermost of the parentheses around a node, else the node: its parent is the one that uses the node. */
export function wrapped(ts: TypeScriptApi, node: Node): Node {
  let current = node;
  while (current.parent && (ts.isParenthesizedExpression(current.parent) || ts.isParenthesizedTypeNode(current.parent))) current = current.parent;
  return current;
}

/** Whether an object or array literal is the target of a destructuring assignment: it reads values, it declares none. */
export function isAssignmentPattern(ts: TypeScriptApi, literal: Node): boolean {
  const current = wrapped(ts, literal);
  const parent = current.parent;
  if (ts.isBinaryExpression(parent)) return parent.left === current && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
  if (ts.isForOfStatement(parent) || ts.isForInStatement(parent)) return parent.initializer === current;
  if (ts.isPropertyAssignment(parent)) return isAssignmentPattern(ts, parent.parent);
  if (ts.isSpreadElement(parent) || ts.isSpreadAssignment(parent)) return isAssignmentPattern(ts, parent.parent);
  return ts.isArrayLiteralExpression(parent) && isAssignmentPattern(ts, parent);
}

/** The text of a property name: an identifier, a private name, or a string literal (also computed); null otherwise. */
export function keyText(ts: TypeScriptApi, name: PropertyName | Node | undefined): string | null {
  if (!name) return null;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isPrivateIdentifier(name)) return name.text;
  if (!ts.isComputedPropertyName(name)) return null;
  const computed = bare(ts, name.expression);
  if (ts.isStringLiteral(computed)) return computed.text;
  return null;
}

/** The text of a string literal or a template without substitutions, else null. */
export const textOfLiteral = (ts: TypeScriptApi, node: Node | undefined): string | null => {
  const value = node && bare(ts, node);
  return value && (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) ? value.text : null;
};

export const decoratorsOf = (ts: TypeScriptApi, node: Node): readonly Decorator[] => (ts.canHaveDecorators(node) ? ts.getDecorators(node) ?? [] : []);

/** `Name` of `@Name` or `@Name(...)` written with a plain identifier, else null. */
export function decoratorName(ts: TypeScriptApi, decorator: Decorator): string | null {
  const { callee } = decoratorCall(ts, decorator);
  return ts.isIdentifier(callee) ? callee.text : null;
}

/** A decorator read as its call, else null, and the name it is written under: `@Name` and `@Name(...)`. */
export function decoratorCall(ts: TypeScriptApi, decorator: Decorator): { call: CallExpression | null; callee: Expression } {
  const expression = bare(ts, decorator.expression);
  const call = ts.isCallExpression(expression) ? expression : null;
  return { call, callee: bare(ts, call ? call.expression : expression) };
}

/** Every statement that declares something of a file: its top level and the bodies of its namespaces. */
export function statementsOf(ts: TypeScriptApi, sourceFile: SourceFile): Statement[] {
  const found: Statement[] = [];
  const add = (statement: Statement): void => {
    found.push(statement);
    if (!ts.isModuleDeclaration(statement)) return;
    let body = statement.body;
    while (body && ts.isModuleDeclaration(body)) body = body.body;
    if (body && ts.isModuleBlock(body)) body.statements.forEach(add);
  };
  sourceFile.statements.forEach(add);
  return found;
}

export const hasDecorator = (ts: TypeScriptApi, node: Node, name: string): boolean => decoratorsOf(ts, node).some((decorator) => decoratorName(ts, decorator) === name);

/** Local name to imported name (`*` for a namespace, `default`) of the imports whose source matches. */
export function importsFrom(ts: TypeScriptApi, sourceFile: SourceFile, matches: (source: string) => boolean): Map<string, string> {
  const names = new Map<string, string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !matches(statement.moduleSpecifier.text)) continue;
    const clause = statement.importClause;
    if (clause?.name) names.set(clause.name.text, 'default');
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) names.set(bindings.name.text, '*');
    else if (bindings) for (const element of bindings.elements) names.set(element.name.text, (element.propertyName ?? element.name).text);
  }
  return names;
}

/** Whether an expression is the identifier of one name. */
export const isName = (ts: TypeScriptApi, node: Node, name: string): boolean => {
  const value = bare(ts, node);
  return ts.isIdentifier(value) && value.text === name;
};

/** Every literal module specifier of a node: import, re-export, `import()`, `require()` and `import x = require()`. */
export function specifierOf(ts: TypeScriptApi, node: Node): { node: Node; value: string } | null {
  let target: Node | undefined;
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) target = node.moduleSpecifier;
  else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) target = node.moduleReference.expression;
  else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || isName(ts, node.expression, 'require'))) target = node.arguments[0];
  const value = textOfLiteral(ts, target);
  return target && value !== null ? { node: target, value } : null;
}

/** The declarations of the symbol an identifier names, after import and re-export aliases. */
export function declarationsAt(file: MoldFile, node: Node): readonly Declaration[] {
  const symbol = resolved(file.context, file.checker, file.checker.getSymbolAtLocation(node));
  return symbol?.getDeclarations() ?? [];
}

/** The side-relative path of the file that declares a node. */
export const relOfDeclaration = (file: MoldFile, declaration: Node): string => relativePath(file.config.root, canonical(declaration.getSourceFile().fileName));

export const originsAt = (file: MoldFile, written: Node): Origin[] => {
  const { ts } = file;
  const node = bare(ts, written);
  if (!ts.isTypeNode(node)) return originsOfType(file.context, file.checker, file.checker.getTypeAtLocation(node));
  // a written class or interface is declared where its symbol is: its origin needs no type
  const named = ts.isTypeReferenceNode(node) ? resolvedOf(file, file.checker.getSymbolAtLocation(ts.isIdentifier(node.typeName) ? node.typeName : node.typeName.right)) : undefined;
  const nominal = named && hasAnyFlag(named.flags, ts.SymbolFlags.Class | ts.SymbolFlags.Interface) && !hasAnyFlag(named.flags, ts.SymbolFlags.TypeAlias);
  if (!nominal) return originsOfType(file.context, file.checker, file.checker.getTypeFromTypeNode(node));
  return (named.getDeclarations() ?? []).map((declaration) => {
    const name = (declaration as { name?: Node }).name;
    return { name: name && ts.isIdentifier(name) ? name.text : '', file: declaration.getSourceFile().fileName.replaceAll('\\', '/'), module: packageOfDeclaration(file.context, declaration) };
  });
};

export const originsOfTsType = (file: MoldFile, type: Type | undefined): Origin[] => originsOfType(file.context, file.checker, type);

export const resolvedOf = (file: MoldFile, symbol: TsSymbol | undefined): TsSymbol | undefined => resolved(file.context, file.checker, symbol);

/**
 * Whether judging a callee can give one of the wanted names. It says no only where the answer is already fixed by the symbol:
 * every declaration of it is a function or a method written under its own name, so the signature a call resolves to and the
 * type of the callee both carry that name and no other. A constant, a parameter, a property or an expression says yes.
 */
export function mayName(file: MoldFile, written_: Expression, wanted: (name: string) => boolean): boolean {
  const { ts } = file;
  const callee = bare(ts, written_);
  const written = ts.isPropertyAccessExpression(callee) ? callee.name : ts.isIdentifier(callee) ? callee : null;
  if (!written) return true;
  const declarations = resolvedOf(file, file.checker.getSymbolAtLocation(written))?.getDeclarations() ?? [];
  const names = declarations.map((declaration) => (
    (ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration) || ts.isMethodSignature(declaration)) && declaration.name && ts.isIdentifier(declaration.name)
      ? declaration.name.text : null));
  return !names.length || names.some((name) => name === null || wanted(name));
}

/** The side-relative target (without extension) an alias specifier maps to under `compilerOptions.paths`, else null. */
export function aliasTarget(file: MoldFile, specifier: string): string | null {
  const options: CompilerOptions = moldOptions(file.config, file.ts, file.rel);
  const base = options.baseUrl ?? options.pathsBasePath;
  if (!options.paths || typeof base !== 'string') return null;
  for (const [pattern, targets] of Object.entries(options.paths)) {
    if (!pattern.endsWith('/*') || !targets[0]) continue;
    const prefix = pattern.slice(0, -1);
    if (!specifier.startsWith(prefix)) continue;
    const absolute = path.resolve(base, targets[0].replace('*', specifier.slice(prefix.length)));
    return relativePath(file.config.root, path.join(canonical(base), path.relative(base, absolute)));
  }
  return null;
}

export const isRelativeSpecifier = (specifier: string): boolean => specifier === '.' || specifier === '..' || specifier.startsWith('./') || specifier.startsWith('../');

/** The side-relative path a relative specifier names from a file, without touching disk. */
export const resolveRelative = (rel: string, specifier: string): string => path.posix.join(path.posix.dirname(rel), specifier);
