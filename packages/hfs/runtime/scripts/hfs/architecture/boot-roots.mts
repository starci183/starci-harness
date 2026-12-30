import type { Declaration, Expression, FunctionLikeDeclaration, Identifier, Node, ReturnStatement } from 'typescript';
import type { GraphFile, HfsGraph } from './hfs-graph.mjs';
import type { MachineKit } from './machine-ast.mjs';

/**
 * The compositions an app may boot, read from its one boot. `NestFactory.create(AppModule.start(chosen))` loads exactly one
 * root module; where the expression that builds it branches (`if (chosen.role === 'worker') return {...}`), each branch is the
 * whole module graph of a process of its own, and no process ever loads two of them. What a module list says "once" about is
 * one such composition (`be-module-shape` `register-once`).
 *
 * The reading claims a second composition only where the code proves it, else there is one, the whole root:
 *   - the app calls `NestFactory.create*` at one place that runs once: in no loop, and in no function that is handed on or
 *     called from two places (two boots in one process are two instances of everything both list);
 *   - every branch ends at the literal of a dynamic module, or at a module class, through functions and consts of the app;
 *   - a branch owns all it reaches: the lists it spreads, the helpers it calls, and what else its functions do on the way.
 */
export type Composition = ReadonlySet<Node>;

/** One branch of the booted expression: the module it ends at, the functions it came through, and what it never evaluates. */
interface Branch {
  module: Node;
  bodies: readonly Node[];
  skipped: readonly Node[];
}

type Trail = Omit<Branch, 'module'>;

/** What the reading of one app holds. */
interface Reading {
  kit: MachineKit;
  prefix: string;
  files: readonly GraphFile[];
}

const inApp = (reading: Reading, declaration: Declaration): boolean => Boolean(reading.kit.graphPath(declaration)?.startsWith(reading.prefix));

const declarationsAt = (reading: Reading, node: Node): Declaration[] => reading.kit.declarationsOf(reading.kit.checkerOf(node.getSourceFile()), node);

/** The one declaration of the app a name stands for, else null. */
function soleDeclaration(reading: Reading, name: Node): Declaration | null {
  const [declaration, ...others] = declarationsAt(reading, name);
  return declaration && others.length === 0 && inApp(reading, declaration) ? declaration : null;
}

/** The expression under parentheses, `await` and type assertions. */
function bare({ kit: { ts } }: Reading, node: Expression): Expression {
  let current = node;
  while (ts.isParenthesizedExpression(current) || ts.isAwaitExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isNonNullExpression(current)) current = current.expression;
  return current;
}

/** The initializer of a `const`; a variable that may be written again proves nothing about its value. */
function constValue({ kit: { ts } }: Reading, declaration: Declaration): Expression | null {
  return ts.isVariableDeclaration(declaration) && ts.isIdentifier(declaration.name) && declaration.initializer && ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const ? declaration.initializer : null;
}

/** The function a declaration is, written as one or bound to a const. */
function functionOf(reading: Reading, declaration: Declaration): FunctionLikeDeclaration | null {
  const { ts } = reading.kit;
  if (ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration)) return declaration;
  const value = constValue(reading, declaration);
  return value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) ? value : null;
}

/** The return statements of a function body itself, not of the functions in it. */
function returnsOf({ kit: { ts, walk } }: Reading, body: Node): ReturnStatement[] {
  const found: ReturnStatement[] = [];
  walk(body, node => {
    if (ts.isReturnStatement(node)) found.push(node);
    return !ts.isFunctionLike(node);
  });
  return found;
}

/** Every branch of one of several expressions that exclude each other, or null when one of them cannot be read. */
function branchesOfEach(reading: Reading, choices: readonly { value: Expression | undefined; skipped: readonly Node[] }[], trail: Trail): Branch[] | null {
  const found: Branch[] = [];
  for (const { value, skipped } of choices) {
    const branches = value ? branchesOf(reading, value, { ...trail, skipped: [...trail.skipped, ...skipped] }) : null;
    if (!branches) return null;
    found.push(...branches);
  }
  return found.length ? found : null;
}

/** The branches a call of a function of the app may answer. */
function branchesOfCall(reading: Reading, callee: Expression, trail: Trail): Branch[] | null {
  const { ts } = reading.kit;
  const declaration = soleDeclaration(reading, ts.isPropertyAccessExpression(callee) ? callee.name : callee);
  const body = declaration && functionOf(reading, declaration)?.body;
  if (!body || trail.bodies.includes(body)) return null;
  const inside: Trail = { bodies: [...trail.bodies, body], skipped: [...trail.skipped, callee] };
  if (!ts.isBlock(body)) return branchesOf(reading, body, inside);
  const returns = returnsOf(reading, body);
  return branchesOfEach(reading, returns.map(item => ({ value: item.expression, skipped: returns.filter(other => other !== item) })), inside);
}

/** The branches of an expression that gives a root module, or null when one of them ends at something the app does not write out. */
function branchesOf(reading: Reading, expression: Expression, trail: Trail): Branch[] | null {
  const { ts } = reading.kit;
  const node = bare(reading, expression);
  if (ts.isObjectLiteralExpression(node)) return [{ module: node, ...trail }];
  if (ts.isConditionalExpression(node)) return branchesOfEach(reading, [{ value: node.whenTrue, skipped: [node.whenFalse] }, { value: node.whenFalse, skipped: [node.whenTrue] }], trail);
  if (ts.isCallExpression(node)) return branchesOfCall(reading, bare(reading, node.expression), trail);
  if (!ts.isIdentifier(node)) return null;
  const declaration = soleDeclaration(reading, node);
  if (!declaration) return null;
  if (ts.isClassDeclaration(declaration)) return [{ module: node, ...trail }];
  const value = constValue(reading, declaration);
  return value ? branchesOf(reading, value, { ...trail, skipped: [...trail.skipped, node] }) : null;
}

/** Every node a branch reaches: its module, what its functions evaluate on the way, and each declaration of the app any of it names. */
function compositionOf(reading: Reading, branch: Branch): Composition {
  const { ts, walk, decorators } = reading.kit;
  const reached = new Set<Node>();
  const followed = new Set<Node>();
  const skipped = new Set(branch.skipped);
  const none: ReadonlySet<Node> = new Set();
  const follow = (declaration: Declaration): void => {
    let whole: Node = declaration;
    while (ts.isBindingElement(whole)) whole = whole.parent.parent;
    if (followed.has(whole) || !inApp(reading, declaration)) return;
    followed.add(whole);
    // Naming a class loads its `@Module` metadata, its base's too; what its methods build is reached by naming the method.
    if (ts.isClassDeclaration(whole)) for (const part of [...decorators(whole), ...(whole.heritageClauses ?? [])]) read(part, none);
    else read(whole, none);
  };
  const read = (root: Node, without: ReadonlySet<Node>): void => walk(root, node => {
    if (without.has(node)) return false;
    reached.add(node);
    const names = ts.isIdentifier(node) || (ts.isStringLiteralLike(node) && ts.isElementAccessExpression(node.parent));
    if (names) for (const declaration of declarationsAt(reading, node)) follow(declaration);
    return true;
  });
  read(branch.module, skipped);
  for (const body of branch.bodies) read(body, skipped);
  return reached;
}

/** The places of the app that name a declaration, its own name aside. */
function usesOf(reading: Reading, declaration: Declaration, name: Node): Identifier[] {
  const { ts, walk } = reading.kit;
  const found: Identifier[] = [];
  for (const file of reading.files) {
    walk(file.sourceFile, node => {
      if (ts.isImportDeclaration(node)) return false;
      if (ts.isIdentifier(node) && node !== name && node.text === (name as Identifier).text && declarationsAt(reading, node).includes(declaration)) found.push(node);
      return true;
    });
  }
  return found;
}

/** Whether a node is evaluated at most once in a process: no loop holds it, and each function around it is called from one place. */
function runsOnce(reading: Reading, start: Node, entered: ReadonlySet<Node> = new Set()): boolean {
  const { ts } = reading.kit;
  for (let node = start.parent; node; node = node.parent) {
    if (ts.isIterationStatement(node, false)) return false;
    if (!ts.isFunctionLike(node)) continue;
    const bound = ts.isFunctionDeclaration(node) ? node : node.parent;
    const name = ts.isFunctionDeclaration(bound) || ts.isVariableDeclaration(bound) ? bound.name : undefined;
    if (entered.has(node) || !name || !ts.isIdentifier(name)) return false;
    const [use, ...others] = usesOf(reading, bound as Declaration, name);
    if (!use || others.length || !ts.isCallExpression(use.parent) || use.parent.expression !== use) return false;
    return runsOnce(reading, use, new Set([...entered, node]));
  }
  return true;
}

/** The root module expressions the app hands to `NestFactory.create*`, or null for one that hands none. */
function bootsOf(reading: Reading): (Expression | null)[] {
  const { ts, walk, checkerOf, isImportOf } = reading.kit;
  const found: (Expression | null)[] = [];
  for (const file of reading.files) {
    walk(file.sourceFile, node => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text.startsWith('create')
        && isImportOf(checkerOf(file.sourceFile), node.expression.expression, 'NestFactory', '@nestjs/core')) found.push(node.arguments[0] ?? null);
    });
  }
  return found;
}

/** The compositions of an app that exclude each other, each with every node it reaches; [] when the code proves no more than one. */
export function exclusiveCompositions(kit: MachineKit, graph: HfsGraph, app: string): Composition[] {
  const prefix = `apps/${app}/src/`;
  const reading: Reading = { kit, prefix, files: [...graph.files.values()].filter(file => file.rel.startsWith(prefix)) };
  const [root, ...others] = bootsOf(reading);
  if (!root || others.length || !runsOnce(reading, root)) return [];
  const branches = branchesOf(reading, root, { bodies: [], skipped: [] }) ?? [];
  return branches.length > 1 ? branches.map(branch => compositionOf(reading, branch)) : [];
}
