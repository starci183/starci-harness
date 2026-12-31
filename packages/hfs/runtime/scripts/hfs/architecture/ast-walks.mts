// ast-walks.mts - AST walks the architecture checkers share (moved out of typescript.mts, which keeps the program loading and module resolution).
import type { Declaration, Decorator, Expression, Identifier, Node, PrivateIdentifier, SourceFile, StringLiteralLike, Symbol as TsSymbol, TypeChecker } from 'typescript';
import type { ArchitectureConfig, TypeScriptApi } from './config.mjs';
import type { ArchitectureViolation } from './hfs-graph.mjs';
import { hasAnyFlag, sourceLocation } from '../../lib/ts-ast.mjs';
import { UNPROVEN_FRAMEWORK, relativePath, unwrapExpression } from './typescript.mjs';

/** One finding row: rule id, root-relative path, node position and message, plus rule extras. */
export type Violation = ArchitectureViolation;

/** What `tracedFrameworkKinds` hands a `directOf` callback for one selected node. */
interface DirectOfInput {
  symbol: TsSymbol;
  selected: Node;
  targets: Map<TsSymbol, string>;
}

/** Maps a selected node's symbol to a framework kind, or null. */
type DirectOf = (ts: TypeScriptApi, checker: TypeChecker, input: DirectOfInput) => string | null | undefined;

/** Maps a shorthand-property's value symbol to a framework kind, or null. */
type ShorthandOf = (ts: TypeScriptApi, checker: TypeChecker, target: TsSymbol | null | undefined, targets: Map<TsSymbol, string>) => string | null | undefined;

/** The options `tracedFrameworkKinds` takes (`seen` and `depth` are its own recursion state). */
interface TraceOptions {
  seen?: Set<TsSymbol>;
  depth?: number;
  directOf?: DirectOf | null;
  shorthandOf?: ShorthandOf | null;
  newExpression?: boolean;
}

/** `value` with every TS alias hop resolved (a re-exported import reads as its target symbol). */
function normalizedSymbolValue(ts: TypeScriptApi, checker: TypeChecker, value: TsSymbol | null | undefined = null): TsSymbol | null | undefined {
  let symbol = value;
  const seen = new Set<TsSymbol>();
  while (symbol && hasAnyFlag(symbol.flags, ts.SymbolFlags.Alias) && !seen.has(symbol)) {
    seen.add(symbol);
    const target = checker.getAliasedSymbol(symbol);
    if (!target || target === symbol) break;
    symbol = target;
  }
  return symbol;
}

/** The symbol `node` names, aliases resolved. */
function normalizedSymbol(ts: TypeScriptApi, checker: TypeChecker, node: Node): TsSymbol | null | undefined {
  return normalizedSymbolValue(ts, checker, checker?.getSymbolAtLocation(node) ?? null);
}

/** The identifier or member-name node an expression selects through unwrapExpression, or null. */
function selectedNode(ts: TypeScriptApi, expression: Node): Identifier | PrivateIdentifier | StringLiteralLike | null {
  const unwrapped: Node = unwrapExpression(ts, expression);
  if (ts.isIdentifier(unwrapped)) return unwrapped;
  if (ts.isPropertyAccessExpression(unwrapped)) return unwrapped.name;
  if (ts.isElementAccessExpression(unwrapped) && ts.isStringLiteralLike(unwrapped.argumentExpression)) return unwrapped.argumentExpression;
  return null;
}

/**
 * The expressions `declaration` returns: its body when it is an expression-bodied arrow/function, else every
 * `return`'s argument without descending into nested functions. `functionLike` overrides which node kinds bound
 * that descent (default the four callable declaration kinds; pass `ts.isFunctionLike` for the wider set).
 */
export function returnedExpressions(ts: TypeScriptApi, declaration: Node,
  { functionLike = null }: { functionLike?: ((node: Node) => boolean) | null } = {}): Expression[] {
  const boundary = functionLike ?? ((node: Node) => ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)
    || ts.isArrowFunction(node) || ts.isFunctionExpression(node));
  if ((ts.isArrowFunction(declaration) || ts.isFunctionExpression(declaration)) && !ts.isBlock(declaration.body)) return [declaration.body];
  // A node the boundary predicate accepts is a function-like, which carries a `body`.
  const body = boundary(declaration) ? (declaration as Node & { body?: Node }).body : null;
  if (!body || !ts.isBlock(body)) return [];
  const returned: Expression[] = [];
  const visit = (node: Node): void => {
    if (node !== body && boundary(node)) return;
    if (ts.isReturnStatement(node) && node.expression) returned.push(node.expression);
    else ts.forEachChild(node, visit);
  };
  visit(body);
  return returned;
}

/** A node's decorators across TS versions (ts.getDecorators, else the legacy `decorators` property). */
export function nodeDecorators(ts: TypeScriptApi, node: Node): readonly Decorator[] {
  return ts.canHaveDecorators(node) ? ts.getDecorators(node) ?? [] : (node as Node & { decorators?: readonly Decorator[] }).decorators ?? [];
}

/** One finding row: rule id, root-relative path, node position and message, plus rule extras. */
export function violation(config: ArchitectureConfig, sourceFile: SourceFile, node: Node, ruleId: string, message: string,
  extra: Record<string, unknown> = {}): Violation {
  return { ruleId, path: relativePath(config.root, sourceFile.fileName), ...sourceLocation(sourceFile, node), message, ...extra };
}

/**
 * The framework kinds `expression` can produce: `directOf(ts, checker, {symbol, selected, targets})` maps a
 * selected node's symbols to a kind (default `targets.get(symbol)`); `shorthandOf` (when set) also resolves
 * shorthand-property declarations and descends property assignments; `newExpression` descends `new X()` callees.
 */
const addKinds = (target: Set<string>, source: Iterable<string>): void => { for (const kind of source) target.add(kind); };

const kindsFromReturns = (ts: TypeScriptApi, checker: TypeChecker, declaration: Node, targets: Map<TsSymbol, string>, options: TraceOptions): Set<string> => {
  const kinds = new Set<string>();
  for (const returned of returnedExpressions(ts, declaration)) addKinds(kinds, tracedFrameworkKinds(ts, checker, returned, targets, options));
  return kinds;
};

const kindsFromDeclaration = (ts: TypeScriptApi, checker: TypeChecker, declaration: Declaration, targets: Map<TsSymbol, string>,
  options: TraceOptions, shorthandOf: ShorthandOf | null | undefined): Set<string> => {
  const kinds = new Set<string>();
  if (ts.isVariableDeclaration(declaration) && declaration.initializer)
    addKinds(kinds, tracedFrameworkKinds(ts, checker, declaration.initializer, targets, options));
  if (shorthandOf && ts.isShorthandPropertyAssignment(declaration)) {
    const target = normalizedSymbolValue(ts, checker, checker.getShorthandAssignmentValueSymbol?.(declaration));
    const kind = shorthandOf(ts, checker, target, targets);
    if (kind) kinds.add(kind);
  }
  if (shorthandOf && ts.isPropertyAssignment(declaration))
    addKinds(kinds, tracedFrameworkKinds(ts, checker, declaration.initializer, targets, options));
  addKinds(kinds, kindsFromReturns(ts, checker, declaration, targets, options));
  return kinds;
};

const kindsFromSymbol = (ts: TypeScriptApi, checker: TypeChecker, symbol: TsSymbol, targets: Map<TsSymbol, string>, seen: Set<TsSymbol>,
  options: TraceOptions): Set<string> => {
  const nextSeen = new Set(seen).add(symbol);
  const declarationOptions = { ...options, seen: nextSeen };
  const kinds = new Set<string>();
  for (const declaration of symbol.getDeclarations?.() ?? [])
    addKinds(kinds, kindsFromDeclaration(ts, checker, declaration, targets, declarationOptions, options.shorthandOf));
  return kinds;
};

const defaultDirectOf: DirectOf = (_ts, _checker, { symbol, targets }) => targets.get(symbol) ?? null;

function tracedFrameworkKinds(ts: TypeScriptApi, checker: TypeChecker, expression: Node | null | undefined, targets: Map<TsSymbol, string>,
  { seen = new Set(), depth = 0, directOf = null, shorthandOf = null, newExpression = false }: TraceOptions = {}): Set<string> {
  if (!expression) return new Set();
  if (depth > 10) return new Set([UNPROVEN_FRAMEWORK]);
  const unwrapped: Node = unwrapExpression(ts, expression);
  const selected = selectedNode(ts, unwrapped);
  const symbol = selected ? normalizedSymbol(ts, checker, selected) : null;
  const direct = symbol && selected ? (directOf ?? defaultDirectOf)(ts, checker, { symbol, selected, targets }) : null;
  if (direct) return new Set([direct]);
  const options = { depth: depth + 1, directOf, shorthandOf, newExpression };
  if (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped)) return kindsFromReturns(ts, checker, unwrapped, targets, { ...options, seen });
  if (ts.isCallExpression(unwrapped)) {
    const kinds = tracedFrameworkKinds(ts, checker, unwrapped.expression, targets, { ...options, seen });
    if (kinds.size) return kinds;
  }
  if (newExpression && ts.isNewExpression(unwrapped))
    return tracedFrameworkKinds(ts, checker, unwrapped.expression, targets, { ...options, seen });
  if (!symbol || seen.has(symbol)) return new Set();
  return kindsFromSymbol(ts, checker, symbol, targets, seen, options);
}
