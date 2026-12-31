// declaration-surface.mts — the one classifier of a TypeScript file's exported type surface: the isolated declaration emit
// (`ts.transpileDeclaration`, TypeScript 5.5 and later, which reads the file alone) and the exports it cannot write without inference.
//
// The `explicit-export-surface` rule of both lint canons (scripts/hfs/explicit-surface-rule.mts) reports each problem with what to annotate. A component that returns only JSX has the type the JSX namespace gives it, whatever its body reads, so it
// is not a problem, and a destructured export of a module-definition helper of @starci/nest-kit has the type that helper's declaration writes. `ts` is the caller's compiler (the app's own install); nothing here resolves a package.
import type { Diagnostic, Expression, FunctionLikeDeclaration, Node, SourceFile } from 'typescript';
import type { TypeScript } from './ts-ast.mjs';

/** What the declaration emit cannot write without reading other files, and where: one export (or one part of it) the author must annotate. */
export interface SurfaceProblem {
  /** The TypeScript diagnostic code (9007: function without a return type, 9010: variable without a type, ...). */
  code: number;
  /** The offset and length of the offending span in the file's text. */
  start: number;
  length: number;
  /** The name of the export (or member) the span sits in, or `default export`. */
  name: string;
  /** What to annotate: `return type`, `variable type`, `parameter type`, `property type`, `accessor type`, `destructured export` or `exported value`. */
  annotate: string;
  /** TypeScript's own reason, one sentence. */
  reason: string;
}

/** The declaration emit of one file: its text (the digest of the type surface) and the exports it could not write explicitly. */
export interface DeclarationSurface {
  outputText: string;
  /** Whether an export has the type a helper's declaration gives it for the options type of its call: explicit to a reader, though the emit says nothing of that type. */
  stated: boolean;
  problems: SurfaceProblem[];
}

/** A script file (`.js`, `.mjs`, `.cjs`, `.jsx`): it has no declaration emit and stands for its content. */
export const SCRIPT = /\.(?:[cm]?jsx?)$/;
/** A declaration file: it is its own surface. */
export const DECLARATION = /\.d\.[cm]?ts$/;
/** A TypeScript source file whose surface the declaration emit writes. */
export const TYPESCRIPT = /\.(?:[cm]?tsx?)$/;

/** Whether `file` is a TypeScript source (not a declaration file) the declaration emit reads. */
export const isEmittableSource = (file: string): boolean => TYPESCRIPT.test(file) && !DECLARATION.test(file);

/** Whether `expression` is a JSX element, fragment, `null` or `undefined`, or a conditional of those: its type does not depend on any other file. */
function isJsxValue(ts: TypeScript, expression: Expression | undefined): boolean {
  if (expression === undefined) return false;
  let node: Expression = expression;
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node) || node.kind === ts.SyntaxKind.NullKeyword) return true;
  if (ts.isIdentifier(node)) return node.text === 'undefined';
  return ts.isConditionalExpression(node) && isJsxValue(ts, node.whenTrue) && isJsxValue(ts, node.whenFalse);
}

/**
 * Whether the function (or method) the declaration diagnostic at `start` points at has the type `JSX.Element | null | undefined` whatever its body
 * reads: not async, not a generator, and every `return` of its own (and its concise body) a JSX value. A React component written without a return
 * type is the common case; its inferred type is one the JSX namespace of the installed packages gives, which a lockfile change dirties as a whole.
 */
function returnsOnlyJsx(ts: TypeScript, source: SourceFile, start: number): boolean {
  let found: FunctionLikeDeclaration | undefined;
  const find = (node: Node): void => {
    if (found !== undefined || start < node.getFullStart() || start >= node.end) return;
    const named = (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.name !== undefined && node.name.getStart(source) === start;
    if (named || ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && node.getStart(source) === start)) { found = node as FunctionLikeDeclaration; return; }
    ts.forEachChild(node, find);
  };
  find(source);
  const fn = found as FunctionLikeDeclaration | undefined;
  if (fn === undefined || fn.type !== undefined || fn.body === undefined) return false;
  if (fn.asteriskToken !== undefined || (ts.getCombinedModifierFlags(fn) & ts.ModifierFlags.Async) !== 0) return false;
  if (!ts.isBlock(fn.body)) return isJsxValue(ts, fn.body);
  let only = true;
  const visit = (node: Node): void => {
    if (!only || ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression !== undefined && !isJsxValue(ts, node.expression)) only = false;
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn.body, visit);
  return only;
}

/** The package whose module-definition helpers return a type they state in their own declaration (`explicit-export-surface` accepts a destructured export of their call). */
export const STATED_SURFACE_PACKAGE = '@starci/nest-kit';
/** The helpers of that package: each is called with the options type as a type argument and returns the explicitly typed definition. */
export const STATED_SURFACE_HELPERS: ReadonlySet<string> = new Set(['defineConfigurableModule', 'defineCapabilityModule']);

/** The local names under which `source` imports a stated-surface helper from its package (`import { defineConfigurableModule as define }` gives `define`). */
function statedHelperNames(ts: TypeScript, source: SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== STATED_SURFACE_PACKAGE) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) if (STATED_SURFACE_HELPERS.has((element.propertyName ?? element.name).text)) names.add(element.name.text);
  }
  return names;
}

/**
 * Whether the destructured export the diagnostic at `start` points at is `export const { A, B } = helper<Options>()` for a stated-surface helper:
 * each name has the type the helper's declaration gives it, written there, so the file states its surface by naming the helper and the options
 * type, exactly as `export const A: Host["A"] = built.A` states it through `Host`.
 */
function statesSurfaceThroughHelper(ts: TypeScript, source: SourceFile, start: number): string | null {
  const helpers = statedHelperNames(ts, source);
  if (helpers.size === 0) return null;
  let innermost: Node = source;
  const descend = (node: Node): void => {
    if (start < node.getFullStart() || start >= node.end) return;
    innermost = node;
    ts.forEachChild(node, descend);
  };
  ts.forEachChild(source, descend);
  for (let node: Node | undefined = innermost; node !== undefined && node !== source; node = node.parent) {
    if (!ts.isVariableDeclaration(node)) continue;
    const call = node.initializer;
    const stated = ts.isObjectBindingPattern(node.name) && call !== undefined && ts.isCallExpression(call) && ts.isIdentifier(call.expression) && helpers.has(call.expression.text)
      && (call.typeArguments?.length ?? 0) > 0 && node.name.elements.every((element) => ts.isIdentifier(element.name) && element.dotDotDotToken === undefined);
    return stated && call !== undefined ? call.getText(source) : null;
  }
  return null;
}

/** What to annotate for each isolated-declaration diagnostic code; any other code asks for the exported value's type. */
const ANNOTATE = new Map<number, string>([
  [9007, 'return type'], [9008, 'return type'], [9009, 'accessor type'], [9010, 'variable type'], [9011, 'parameter type'], [9012, 'property type'],
  [9019, 'destructured export'], [9025, 'parameter type'],
]);

/** The declaration a diagnostic sits in: a variable, a function, a member of a class, or the default export. */
function declarationAt(ts: TypeScript, source: SourceFile, start: number): Node {
  let innermost: Node = source;
  const descend = (node: Node): void => {
    if (start < node.getFullStart() || start >= node.end) return;
    innermost = node;
    ts.forEachChild(node, descend);
  };
  ts.forEachChild(source, descend);
  let found = innermost;
  for (let node: Node = innermost; node !== source; node = node.parent) {
    if (ts.isClassElement(node) || ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isExportAssignment(node)) found = node;
    if (ts.isClassElement(node) && ts.isClassDeclaration(node.parent)) break;
  }
  return found;
}

/** The name of a declaration, as a finding says it. */
function nameOf(ts: TypeScript, declaration: Node): string {
  const name = (declaration as { name?: Node }).name;
  if (name === undefined) return 'default export';
  return ts.isIdentifier(name) || ts.isPrivateIdentifier(name) || ts.isStringLiteral(name) ? name.text : name.getText();
}

/** Whether a declaration is, or stands in, a class that extends the result of a call (`class X extends Step({ ... })`): the call types its members, and nobody can write those types. */
function isTypedByCall(ts: TypeScript, declaration: Node): boolean {
  const owner = ts.isClassDeclaration(declaration) ? declaration : declaration.parent;
  return owner !== undefined && ts.isClassDeclaration(owner) && (owner.heritageClauses ?? []).some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword && clause.types.some((type) => ts.isCallExpression(type.expression)));
}

/**
 * The declaration emit of one TypeScript source and the exports it could not write explicitly (a type inferred from bodies and other files), or null
 * when the compiler has no `transpileDeclaration` (before TypeScript 5.5). A declaration whose only diagnostics are components returning JSX has the
 * surface its emit shows. `module` is the side's `module` compiler option, which the emit reads. A throw from the compiler propagates: the caller
 * decides what an unreadable file means.
 */
export function declarationSurface(ts: TypeScript, file: string, text: string, module?: number): DeclarationSurface | null {
  const emit = (ts as { transpileDeclaration?: (input: string, options: { compilerOptions?: object; fileName?: string; reportDiagnostics?: boolean }) => { outputText: string; diagnostics?: readonly unknown[] } }).transpileDeclaration;
  if (emit === undefined) return null;
  const declared = emit.call(ts, text, { compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.Latest, ...(module === undefined ? {} : { module }) }, fileName: file, reportDiagnostics: true });
  const diagnostics = (declared.diagnostics ?? []) as readonly Diagnostic[];
  if (diagnostics.length === 0) return { outputText: declared.outputText, stated: false, problems: [] };
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const problems: SurfaceProblem[] = [];
  // One declaration is one finding: a type written at its head answers every part of it.
  const reported = new Set<Node>();
  // The emit writes `any` for a destructured export; the call that states its type joins the digest, and `stated` tells the cache to follow every import of the file, the options type among them.
  const stated = new Set<string>();
  for (const diagnostic of diagnostics) {
    const call = diagnostic.code === 9019 && diagnostic.start !== undefined ? statesSurfaceThroughHelper(ts, source, diagnostic.start) : null;
    if (call !== null) { stated.add(call); continue; }
    const exempt = (diagnostic.code === 9007 || diagnostic.code === 9008) && diagnostic.start !== undefined && returnsOnlyJsx(ts, source, diagnostic.start);
    if (exempt) continue;
    const start = diagnostic.start ?? 0;
    const declaration = declarationAt(ts, source, start);
    if (reported.has(declaration) || isTypedByCall(ts, declaration)) continue;
    reported.add(declaration);
    problems.push({
      code: diagnostic.code, start, length: diagnostic.length ?? 0, name: nameOf(ts, declaration), annotate: ANNOTATE.get(diagnostic.code) ?? 'exported value',
      reason: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n').split('\n')[0] ?? '',
    });
  }
  const outputText = stated.size === 0 ? declared.outputText : `${declared.outputText}${[...stated].sort().map((call) => `// stated by ${call}\n`).join('')}`;
  return { outputText, stated: stated.size > 0, problems };
}
