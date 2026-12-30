import type { BinaryExpression, BindingName, Expression, Identifier, Node, ObjectLiteralExpression, SourceFile, Symbol as TsSymbol, TypeChecker } from 'typescript';
import type { TypeScriptApi } from './config.mjs';
import { fileCheck, inSlot, walkNodes } from './mold-fe.mjs';

/**
 * `fe-env-owner` front-end env owner (FE_ENV_OWNER): only `modules/config` reads the environment. What a name holds is followed through
 * its binding, so an alias, a destructuring or a constant computed key reads the environment as `process.env` does.
 */
export const FE_ENV_OWNER_RULE_IDS = ['FE_ENV_OWNER'];

/** What a node holds on the way to the environment. */
type EnvKind = 'global' | 'process' | 'meta' | 'env' | null;

/** One write of a binding: the written value, the property path between it and the name, and where it stands. */
interface Write {
  name: Identifier;
  value: Expression;
  path: Node[];
  init: boolean;
  scope: Node;
}

/** The pattern of a destructuring and the value it takes apart. */
interface Destructure {
  node: Node;
  pattern: BindingName | ObjectLiteralExpression;
  value: Expression;
}

const unwrapped = (ts: TypeScriptApi, node: Expression): Expression => {
  let current = node;
  while (ts.isAsExpression(current) || ts.isTypeAssertionExpression(current) || ts.isNonNullExpression(current) || ts.isSatisfiesExpression(current) || ts.isParenthesizedExpression(current)) current = current.expression;
  return current;
};

const executionScope = (ts: TypeScriptApi, node: Node): Node => {
  let current = node.parent;
  while (current.parent && !ts.isFunctionLike(current)) current = current.parent;
  return current;
};

class Environment {
  private readonly writes = new Map<TsSymbol, Write[]>();
  readonly destructures: Destructure[] = [];

  private readonly ts: TypeScriptApi;
  private readonly checker: TypeChecker;
  private readonly sourceFile: SourceFile;

  constructor(ts: TypeScriptApi, checker: TypeChecker, sourceFile: SourceFile) {
    this.ts = ts;
    this.checker = checker;
    this.sourceFile = sourceFile;
    walkNodes(ts, sourceFile, (node) => this.record(node));
  }

  private symbolOf(node: Identifier): TsSymbol | undefined {
    const parent = node.parent;
    if (this.ts.isShorthandPropertyAssignment(parent) && parent.name === node) return this.checker.getShorthandAssignmentValueSymbol(parent);
    return this.checker.getSymbolAtLocation(node);
  }

  private add(name: Identifier, value: Expression, path: Node[], init: boolean): void {
    const symbol = this.symbolOf(name);
    if (!symbol) return;
    const list = this.writes.get(symbol) ?? [];
    list.push({ name, value, path, init, scope: executionScope(this.ts, name) });
    this.writes.set(symbol, list);
  }

  /** Records the names a binding pattern writes, with the property path to each. */
  private bind(pattern: BindingName, value: Expression, path: Node[]): void {
    const { ts } = this;
    if (ts.isIdentifier(pattern)) { this.add(pattern, value, path, true); return; }
    if (!ts.isObjectBindingPattern(pattern)) return;
    for (const element of pattern.elements) {
      if (element.dotDotDotToken) continue;
      this.bind(element.name, value, [...path, element.propertyName ?? element.name]);
    }
  }

  private assign(target: Expression, value: Expression, path: Node[]): void {
    const { ts } = this;
    if (ts.isIdentifier(target)) { this.add(target, value, path, false); return; }
    if (!ts.isObjectLiteralExpression(target)) return;
    for (const property of target.properties) {
      if (ts.isShorthandPropertyAssignment(property)) this.add(property.name, value, [...path, property.name], false);
      else if (ts.isPropertyAssignment(property)) {
        const inner = ts.isBinaryExpression(property.initializer) ? property.initializer.left : property.initializer;
        this.assign(inner, value, [...path, property.name]);
      }
    }
  }

  private record(node: Node): void {
    const { ts } = this;
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) && node.initializer) {
      if (ts.isVariableDeclaration(node) || ts.isParameter(node)) this.bind(node.name, node.initializer, []);
      if (ts.isObjectBindingPattern(node.name)) this.destructures.push({ node, pattern: node.name, value: node.initializer });
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      this.assign((node as BinaryExpression).left, node.right, []);
      if (ts.isObjectLiteralExpression(node.left)) this.destructures.push({ node, pattern: node.left, value: node.right });
    }
  }

  /** The write a use of a binding reads: the latest one before it in its own or an enclosing scope, else the initializer. */
  private writeBefore(symbol: TsSymbol, use: Node): Write | undefined {
    const scopes = new Set<Node>();
    for (let current: Node | undefined = use; current; current = current.parent) if (this.ts.isFunctionLike(current) || this.ts.isSourceFile(current)) scopes.add(current);
    const writes = (this.writes.get(symbol) ?? []).filter((write) => scopes.has(write.scope) && !(write.value.pos <= use.pos && use.end <= write.value.end));
    return writes.filter((write) => write.name.pos < use.pos).sort((a, b) => b.name.pos - a.name.pos)[0] ?? writes.find((write) => write.init);
  }

  textOf(node: Node, seen = new Set<Node>()): string | null {
    const { ts } = this;
    if (ts.isComputedPropertyName(node)) return this.textOf(node.expression, seen);
    const value = unwrapped(ts, node as Expression);
    if (seen.has(value)) return null;
    if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) return value.text;
    if (!ts.isIdentifier(value)) return null;
    const symbol = this.symbolOf(value);
    const write = symbol && this.writeBefore(symbol, value);
    if (!write || write.path.length > 0) return null;
    return this.textOf(write.value, new Set([...seen, value]));
  }

  /** The key a property name spells: an identifier or literal, or the constant a computed one holds. */
  keyOf(name: Node): string | null {
    const { ts } = this;
    if (ts.isComputedPropertyName(name)) return this.textOf(name.expression);
    if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
    return null;
  }

  private static step(kind: EnvKind, key: string | null): EnvKind {
    if (kind === 'global' && key === 'process') return 'process';
    return (kind === 'process' || kind === 'meta') && key === 'env' ? 'env' : null;
  }

  private importKind(symbol: TsSymbol | undefined): { kind: EnvKind } | null {
    const { ts } = this;
    const declaration = symbol?.declarations?.find((entry) => ts.isImportSpecifier(entry) || ts.isImportClause(entry) || ts.isNamespaceImport(entry));
    if (!declaration) return null;
    let statement: Node = declaration;
    while (!ts.isImportDeclaration(statement) && statement.parent) statement = statement.parent;
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !/^(?:node:)?process$/.test(statement.moduleSpecifier.text)) return null;
    if (statement.importClause?.isTypeOnly || (ts.isImportSpecifier(declaration) && declaration.isTypeOnly)) return { kind: null };
    if (!ts.isImportSpecifier(declaration)) return { kind: 'process' };
    const name = (declaration.propertyName ?? declaration.name).text;
    return { kind: name === 'default' ? 'process' : name === 'env' ? 'env' : null };
  }

  kindOf(node: Expression, seen = new Set<Node>()): EnvKind {
    const { ts } = this;
    const value = unwrapped(ts, node);
    if (seen.has(value)) return null;
    const next = (): Set<Node> => new Set([...seen, value]);
    if (ts.isMetaProperty(value)) return value.keywordToken === ts.SyntaxKind.ImportKeyword && value.name.text === 'meta' ? 'meta' : null;
    if (ts.isPropertyAccessExpression(value)) return Environment.step(this.kindOf(value.expression, next()), value.name.text);
    if (ts.isElementAccessExpression(value)) return Environment.step(this.kindOf(value.expression, next()), this.textOf(value.argumentExpression));
    if (!ts.isIdentifier(value)) return null;
    const symbol = this.symbolOf(value);
    const imported = this.importKind(symbol);
    if (imported) return imported.kind;
    if (!(symbol?.declarations ?? []).some((declaration) => declaration.getSourceFile() === this.sourceFile)) {
      if (value.text === 'process') return 'process';
      return value.text === 'globalThis' || value.text === 'global' ? 'global' : null;
    }
    const write = symbol && this.writeBefore(symbol, value);
    if (!write) return null;
    let kind = this.kindOf(write.value, next());
    for (const name of write.path) kind = Environment.step(kind, this.keyOf(name));
    return kind;
  }

  /** Whether a destructuring of `kind` takes the environment out of it. */
  readsEnv(pattern: Destructure['pattern'], kind: EnvKind): boolean {
    const { ts } = this;
    const entries: [Node, Node | undefined][] = ts.isObjectBindingPattern(pattern)
      ? pattern.elements.filter((element) => !element.dotDotDotToken).map((element) => [element.propertyName ?? element.name, element.name])
      : ts.isObjectLiteralExpression(pattern)
        ? pattern.properties.flatMap((property): [Node, Node | undefined][] => ts.isShorthandPropertyAssignment(property) ? [[property.name, undefined]] : ts.isPropertyAssignment(property) ? [[property.name, property.initializer]] : [])
        : [];
    return entries.some(([name, inner]) => {
      const valueKind = Environment.step(kind, this.keyOf(name));
      if (valueKind === 'env') return true;
      if (!inner) return false;
      const nested = ts.isBinaryExpression(inner) ? inner.left : inner;
      return (ts.isObjectBindingPattern(nested as BindingName) || ts.isObjectLiteralExpression(nested as Expression)) && this.readsEnv(nested as Destructure['pattern'], valueKind);
    });
  }
}

export const checkFeEnvOwner = fileCheck(FE_ENV_OWNER_RULE_IDS[0] as string, ({ ts }, file, report) => {
  if (inSlot(file, 'fe.modules.config') || !/\benv\b|process|import\.meta|global/.test(file.sourceFile.text)) return;
  const environment = new Environment(ts, file.checker, file.sourceFile);
  const message = 'This file reads the environment. Only `modules/config` may: it is the one place that can fail loudly when a production variable is missing. Read the value from the config module\'s typed export instead.';
  for (const statement of file.sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly || !ts.isStringLiteral(statement.moduleSpecifier) || !/^(?:node:)?process$/.test(statement.moduleSpecifier.text)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) if (!element.isTypeOnly && (element.propertyName ?? element.name).text === 'env') report(element, message);
  }
  walkNodes(ts, file.sourceFile, (node) => {
    if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && environment.kindOf(node) === 'env') report(node, message);
  });
  for (const { node, pattern, value } of environment.destructures) if (environment.readsEnv(pattern, environment.kindOf(value))) report(node, message);
});
