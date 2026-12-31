import path from 'node:path';
import type { AsExpression, CallExpression, Declaration, Expression, Identifier, Node, NonNullExpression, ObjectLiteralExpression, ParenthesizedExpression, PropertyAccessExpression, SatisfiesExpression, TypeChecker } from 'typescript';
import type { TypeScriptApi } from './config.mjs';
import type { ArchitectureViolation, HfsGraph } from './hfs-graph.mjs';
import type { MachineKit } from './machine-ast.mjs';

/** The TypeScript reading kit `machineKit` builds for the machine checks. */
export type { MachineKit };

/** What a check returns: its findings and how much of the program it could judge. */
export interface CheckResult {
  violations: ArchitectureViolation[];
  coverage: { status: string; [detail: string]: unknown };
}

/** The persistence location of a be.persistence file: the persistence root, its capability, the folder below it and the path below the root. */
interface PersistenceInfo {
  root: string;
  capability: string;
  folder: string;
  below: string[];
}

/** The property-assignment sources of one name over the program. */
interface PropertySource {
  declaration: Declaration | null;
  initializer: Expression;
  checker: TypeChecker;
}

interface NamingContext {
  kit: MachineKit;
  graph: HfsGraph;
  persistenceOf: (rel: string) => PersistenceInfo | null;
  propertySources: Map<string, PropertySource[]>;
}

type ExpressionWrapper = ParenthesizedExpression | AsExpression | NonNullExpression;
type RegistrationWrapper = ExpressionWrapper | SatisfiesExpression;

function unparenWhile<W extends Node & { expression: Node }>(node: Node, isWrapper: (node: Node) => node is W): Node;
function unparenWhile<W extends Node & { expression: Node }>(node: Node | undefined, isWrapper: (node: Node) => node is W): Node | undefined;
function unparenWhile<W extends Node & { expression: Node }>(node: Node | undefined, isWrapper: (node: Node) => node is W): Node | undefined {
  let current: Node | undefined = node;
  while (current && isWrapper(current)) current = current.expression;
  return current;
}

const isExpressionWrapper = (ts: TypeScriptApi, node: Node): node is ExpressionWrapper => ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node);

const isRegistrationWrapper = (ts: TypeScriptApi, node: Node): node is RegistrationWrapper => isExpressionWrapper(ts, node) || Boolean(ts.isSatisfiesExpression?.(node));

const unparenRegistration = (ts: TypeScriptApi, node: Node): Node => unparenWhile(node, (current: Node): current is RegistrationWrapper => isRegistrationWrapper(ts, current));

const returnedExpression = (ts: TypeScriptApi, declaration: Node): Node | null => {
  const fn = ts.isVariableDeclaration(declaration) && declaration.initializer ? unparenRegistration(ts, declaration.initializer) : declaration;
  if (!(ts.isArrowFunction(fn) || ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn) || ts.isMethodDeclaration(fn)) || !fn.body) return null;
  if (!ts.isBlock(fn.body)) return fn.body;
  const statements = fn.body.statements.filter(ts.isReturnStatement);
  return statements.length === 1 ? statements[0]?.expression ?? null : null;
};

/** Every `name:` property assignment of an object literal over the program: [{declaration, initializer, checker}], memoised per name. */
const assignmentsOf = (ctx: NamingContext, name: string): PropertySource[] => {
  const cached = ctx.propertySources.get(name);
  if (cached) return cached;
  const { kit } = ctx;
  const { ts } = kit;
  const list: PropertySource[] = [];
  for (const file of ctx.graph.files.values()) {
    if (!file.sourceFile.text.includes(name)) continue;
    const checker: TypeChecker = kit.checkerOf(file.sourceFile);
    kit.walk(file.sourceFile, (node: Node) => {
      if (ts.isPropertyAssignment(node) && kit.propertyNameText(node.name) === name && ts.isObjectLiteralExpression(node.parent)) {
        // the property of the type the literal is checked against, so a typed const and a typed return meet the same declaration
        const contextual = checker.getContextualType(node.parent)?.getProperty(name);
        const symbol = contextual ?? checker.getSymbolAtLocation(node.name);
        list.push({ declaration: symbol?.declarations?.[0] ?? null, initializer: node.initializer, checker });
      }
      return true;
    });
  }
  ctx.propertySources.set(name, list);
  return list;
};

const nameOfLiteral = (ctx: NamingContext, checker: TypeChecker, literal: ObjectLiteralExpression, depth: number): string | null => {
  const { kit } = ctx;
  const own = kit.propertyOf(literal, 'name');
  if (own) return kit.stringValue(checker, kit.valueOfProperty(own));
  for (const property of literal.properties) {
    if (!kit.ts.isSpreadAssignment(property)) continue;
    const value = nameOfExpression(ctx, checker, property.expression, depth + 1);
    if (value) return value;
  }
  return null;
};

const nameFromCall = (ctx: NamingContext, checker: TypeChecker, node: CallExpression, depth: number): string | null => {
  const { kit } = ctx;
  const declarations: Declaration[] = kit.declarationsOf(checker, node.expression);
  for (const declaration of declarations) {
    const body = returnedExpression(kit.ts, declaration);
    const value = body ? nameOfExpression(ctx, kit.checkerOf(declaration.getSourceFile()), body, depth + 1) : null;
    if (value) return value;
  }
  return null;
};

const nameFromIdentifier = (ctx: NamingContext, checker: TypeChecker, node: Identifier, depth: number): string | null => {
  const { kit } = ctx;
  const declaration: Declaration | undefined = kit.declarationsOf(checker, node)[0];
  return declaration && kit.ts.isVariableDeclaration(declaration) && declaration.initializer
    ? nameOfExpression(ctx, kit.checkerOf(declaration.getSourceFile()), declaration.initializer, depth + 1) : null;
};

/** True when `declaration` is a property of the `<app>.env.ts` reader's own interface that sits beside the options file declaring `target`: the reader feeds the options value, so its property is the same slot. */
const feedsOptions = (declaration: Declaration | null | undefined, target: Declaration): boolean => {
  const home = declaration?.getSourceFile().fileName ?? '';
  return home.endsWith('.env.ts') && path.posix.dirname(home) === path.posix.dirname(target.getSourceFile().fileName);
};

const nameFromProperty = (ctx: NamingContext, checker: TypeChecker, node: PropertyAccessExpression, depth: number): string | null => {
  const target: Declaration | undefined = ctx.kit.declarationsOf(checker, node.name)[0];
  if (!target) return null;
  const names = new Set(assignmentsOf(ctx, node.name.text).filter(item => item.declaration === target || feedsOptions(item.declaration, target))
    .map(item => nameOfExpression(ctx, item.checker, item.initializer, depth + 1)).filter(Boolean));
  return names.size === 1 ? [...names][0] ?? null : null;
};

function nameOfExpression(ctx: NamingContext, checker: TypeChecker, expression: Node, depth: number): string | null {
  const { ts } = ctx.kit;
  const node = unparenRegistration(ts, expression);
  if (!node || depth > 5) return null;
  if (ts.isObjectLiteralExpression(node)) return nameOfLiteral(ctx, checker, node, depth);
  if (ts.isCallExpression(node)) return nameFromCall(ctx, checker, node, depth);
  if (ts.isIdentifier(node)) return nameFromIdentifier(ctx, checker, node, depth);
  if (ts.isPropertyAccessExpression(node)) return nameFromProperty(ctx, checker, node, depth);
  return null;
}
