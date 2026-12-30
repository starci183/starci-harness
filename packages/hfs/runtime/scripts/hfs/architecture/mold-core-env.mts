import type { Declaration, Expression, Identifier, Node, Symbol as TsSymbol, VariableDeclaration } from 'typescript';
import { isName, bare, isDeclarationPath, keyText, specifierOf, textOfLiteral, type Mold, type MoldFile } from './mold-core.mjs';
import { inDatabaseCapability, inTestWorld, ownerNameOf } from './mold-core-data.mjs';

/**
 * Who may read the process environment and import a config library (`be-config-owner`), and which files and imports may hold SQL text (`be-persistence-no-raw-sql`):
 * judged by where the file sits.
 */
const PROCESS_MODULES: ReadonlySet<string> = new Set(['process', 'node:process']);
const CONFIG_PACKAGE = /^(?:@nestjs\/config|dotenv)(?:\/|$)/;

/** The declarations of an identifier in its own file; none means a global of the runtime. */
function localDeclarations(file: MoldFile, node: Identifier): Declaration[] {
  const { ts, checker } = file;
  const symbol = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
  return (symbol?.declarations ?? []).filter((declaration) => declaration.getSourceFile() === file.sourceFile);
}

const staticName = (file: MoldFile, node: Node): string | null => {
  const { ts } = file;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return ts.isElementAccessExpression(node) ? textOfLiteral(ts, node.argumentExpression) : null;
};

/** Whether a scope around the node binds the name itself: the checker answers with the built-in `globalThis` for such a binding. */
function shadows(file: MoldFile, node: Identifier): boolean {
  const { ts } = file;
  const named = (name: Node | undefined): boolean => Boolean(name && ts.isIdentifier(name) && name.text === node.text);
  for (let scope: Node = node.parent; scope; scope = scope.parent) {
    if (ts.isFunctionLike(scope) && scope.parameters.some((parameter) => named(parameter.name))) return true;
    if ((ts.isSourceFile(scope) || ts.isBlock(scope))
      && scope.statements.some((statement) => ts.isVariableStatement(statement) && statement.declarationList.declarations.some((declaration) => named(declaration.name)))) return true;
  }
  return false;
}

const isGlobalObject = (file: MoldFile, written: Node): boolean => {
  const node = bare(file.ts, written);
  return file.ts.isIdentifier(node) && ['globalThis', 'global'].includes(node.text) && !shadows(file, node) && localDeclarations(file, node).length === 0;
};

const enclosingFunction = (file: MoldFile, node: Node): Node => {
  let current: Node = node.parent;
  while (current.parent && !file.ts.isFunctionLike(current)) current = current.parent;
  return current;
};

/** A write of a variable: the value assigned, and the key it is taken under when an object pattern takes it. */
interface Write { source: Expression; key: string | null | undefined }

/** How an assignment target writes the symbol: directly (no key), through a property of an object pattern, or not at all. */
function writtenBy(file: MoldFile, target: Node, symbol: TsSymbol | undefined, key: string | null | undefined): { key: string | null | undefined } | null {
  const { ts, checker } = file;
  const node = bare(ts, target);
  if (ts.isIdentifier(node)) return checker.getSymbolAtLocation(node) === symbol ? { key } : null;
  if (ts.isBinaryExpression(node)) return writtenBy(file, node.left, symbol, undefined);
  if (ts.isArrayLiteralExpression(node)) return node.elements.reduce<{ key: string | null | undefined } | null>((found, element) => found ?? writtenBy(file, ts.isSpreadElement(element) ? element.expression : element, symbol, undefined), null);
  if (!ts.isObjectLiteralExpression(node)) return null;
  for (const property of node.properties) {
    if (ts.isShorthandPropertyAssignment(property) && checker.getShorthandAssignmentValueSymbol(property) === symbol) return { key: property.objectAssignmentInitializer ? undefined : property.name.text };
    const found = ts.isPropertyAssignment(property) ? writtenBy(file, property.initializer, symbol, keyText(ts, property.name)) : ts.isSpreadAssignment(property) ? writtenBy(file, property.expression, symbol, undefined) : null;
    if (found) return found;
  }
  return null;
}

/** The last assignment to the variable that ends before `node` in the reader's or the declaring function. */
function lastAssignment(file: MoldFile, declaration: Declaration, node: Node): Write | null {
  const { ts, checker, sourceFile } = file;
  const name = (declaration as { name?: Node }).name;
  if (!name || !ts.isIdentifier(name)) return null;
  const symbol = checker.getSymbolAtLocation(name);
  const scopes = new Set([enclosingFunction(file, node), enclosingFunction(file, declaration)]);
  let last: Write | null = null;
  const visit = (current: Node): void => {
    if (ts.isBinaryExpression(current) && current.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && current.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      && current.end <= node.getStart(sourceFile) && scopes.has(enclosingFunction(file, current))) {
      const written = writtenBy(file, current.left, symbol, undefined);
      if (written) last = { source: current.right, key: written.key };
    }
    ts.forEachChild(current, visit);
  };
  visit(sourceFile);
  return last;
}

/** Whether a value is Node's `process`, through its lexical bindings: an identically named local or parameter is not. */
function isProcess(file: MoldFile, node: Node, seen = new Set<Node>()): boolean {
  const { ts } = file;
  if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) return isProcess(file, node.expression, seen);
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) return isGlobalObject(file, node.expression) && staticName(file, node) === 'process';
  if (!ts.isIdentifier(node)) return false;
  const declarations = localDeclarations(file, node);
  if (!declarations.length) return node.text === 'process';
  if (seen.has(node)) return false;
  seen.add(node);
  return declarations.some((declaration) => {
    if (ts.isImportSpecifier(declaration) || ts.isImportClause(declaration) || ts.isNamespaceImport(declaration)) {
      let statement: Node = declaration;
      while (!ts.isImportDeclaration(statement) && statement.parent) statement = statement.parent;
      return ts.isImportDeclaration(statement) && PROCESS_MODULES.has(textOfLiteral(ts, statement.moduleSpecifier) ?? '')
        && (!ts.isImportSpecifier(declaration) || (declaration.propertyName ?? declaration.name).text === 'default');
    }
    if (ts.isBindingElement(declaration) && ts.isObjectBindingPattern(declaration.parent)) {
      // the property of the innermost pattern names what is taken; the declaration that holds the patterns gives the value
      let holder: Node = declaration.parent.parent;
      while (ts.isBindingElement(holder) || ts.isObjectBindingPattern(holder) || ts.isArrayBindingPattern(holder)) holder = holder.parent;
      const source = ts.isVariableDeclaration(holder) ? holder.initializer : undefined;
      return Boolean(source) && isGlobalObject(file, source as Node) && keyText(ts, declaration.propertyName ?? declaration.name) === 'process';
    }
    if (!ts.isVariableDeclaration(declaration)) return false;
    const assigned = lastAssignment(file, declaration, node);
    const constant = (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0;
    if (assigned) return assigned.key === undefined ? isProcess(file, assigned.source, seen) : assigned.key === 'process' && isGlobalObject(file, assigned.source);
    const source = constant || (declaration.initializer && declaration.end <= node.getStart(file.sourceFile)) ? (declaration as VariableDeclaration).initializer : undefined;
    return source ? isProcess(file, source, seen) : false;
  });
}

const ENV_MESSAGE = 'The process environment is read outside `EnvSource` of `platform/config`, app `main.ts`, the matching `<app>.env.ts` or the test world. Read app keys through `read<App>Env(env: EnvSource)` and capability keys through `<capability>.config.ts`, then receive typed options here.';

const noDirectEnvRead: Mold = {
  id: 'no-direct-env-read',
  code: 'BE_CONFIG_OWNER',
  packages: false,
  judge: (file) => {
    const { ts, rel, sourceFile } = file;
    if (isDeclarationPath(rel)) return null;
    const envSourceFile = file.hfs.tierOf(rel) === 'platform' && ownerNameOf(file, rel) === 'config'
      && sourceFile.statements.some((statement) => ts.isClassDeclaration(statement) && statement.name?.text === 'EnvSource');
    const entry = file.hfs.appRole(rel)?.entry;
    const may = envSourceFile || inTestWorld(file, rel) || entry === 'main.ts' || entry === '<app>.env.ts';
    const reportEnv = (node: Node): void => { if (!may) file.report(node, ENV_MESSAGE); };
    /** Whether a destructuring names `env`. */
    const namesEnv = (node: Node): boolean => {
      if (ts.isObjectBindingPattern(node)) return node.elements.some((element) => !element.dotDotDotToken && keyText(ts, element.propertyName ?? element.name) === 'env');
      return ts.isObjectLiteralExpression(node) && node.properties.some((property) => (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) && keyText(ts, property.name) === 'env');
    };
    const callsCwd = (node: Node): boolean => {
      const callee = ts.isCallExpression(node) ? bare(ts, node.expression) : null;
      if (callee && (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) && staticName(file, callee) === 'cwd' && isProcess(file, callee.expression)) return true;
      return Boolean(ts.forEachChild(node, (child) => (callsCwd(child) ? true : undefined)));
    };
    return {
      node: (node) => {
        const specifier = specifierOf(ts, node);
        if (specifier && !ts.isExportDeclaration(node) && !ts.isImportEqualsDeclaration(node) && CONFIG_PACKAGE.test(specifier.value)) {
          file.report(node, `\`${specifier.value}\` is a second config path. Configuration is parsed once in \`main.ts\` or \`<app>.env.ts\` by \`platform/config\` typed readers and reaches a module through \`register(options)\`.`);
        }
        if (ts.isImportDeclaration(node) && PROCESS_MODULES.has(textOfLiteral(ts, node.moduleSpecifier) ?? '')) {
          const bindings = node.importClause?.namedBindings;
          if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) if ((element.propertyName ?? element.name).text === 'env') reportEnv(element);
        } else if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && staticName(file, node) === 'env' && isProcess(file, node.expression)) {
          reportEnv(node);
        } else if (ts.isVariableDeclaration(node) && node.initializer && ts.isObjectBindingPattern(node.name) && namesEnv(node.name) && isProcess(file, node.initializer)) {
          reportEnv(node);
        } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && namesEnv(bare(ts, node.left)) && isProcess(file, node.right)) {
          reportEnv(node);
        }
        if (!ts.isCallExpression(node)) return;
        const callee = bare(ts, node.expression);
        if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) return;
        const method = staticName(file, callee);
        const [first, second] = node.arguments;
        if (method === 'get' && isName(ts, callee.expression, 'Reflect') && first && isProcess(file, first) && textOfLiteral(ts, second) === 'env') reportEnv(node);
        if ((method === 'join' || method === 'resolve') && !envSourceFile && callsCwd(node)) {
          for (const argument of node.arguments) {
            const segment = textOfLiteral(ts, argument)?.split(/[\\/]/).find((part) => part === 'src' || part === '.starcistacks');
            if (segment) file.report(node, `A path built from \`process.cwd()\` and \`${segment}\` depends on where the process was started. Resolve it from a configured root.`);
          }
        }
      },
    };
  },
};

// -- `be-persistence-no-raw-sql`: where SQL text may live -----------------------------------------------------------------

const SQL_TEXT_NAMES: ReadonlySet<string> = new Set(['sql', 'ident', 'SqlText', 'SqlIdent']);

/** The half of `no-raw-sql` that is mold: which files hold SQL text and which import its tools; the calls stay in eslint. */
const noRawSql: Mold = {
  id: 'no-raw-sql',
  code: 'BE_PERSISTENCE_NO_RAW_SQL',
  judge: (file) => {
    const { ts, rel } = file;
    if (rel.startsWith('src/tests/world/') || (file.base === 'database.sql.ts' && inDatabaseCapability(file, rel))) return null;
    return {
      node: (node) => {
        if (!ts.isImportDeclaration(node)) return;
        const bindings = node.importClause?.namedBindings;
        if (!bindings || !ts.isNamedImports(bindings)) return;
        for (const element of bindings.elements) {
          if (SQL_TEXT_NAMES.has((element.propertyName ?? element.name).text)) file.report(element, '`sql`, `ident`, `SqlText` and `SqlIdent` are imported outside the test world. TypeScript holds no SQL text: use an entity on the EntityManager or `callDbFunction`.');
        }
      },
      end: () => {
        if (rel.endsWith('.sql.ts')) file.report(file.sourceFile.statements[0] ?? null, 'A `*.sql.ts` file outside the test world. Only `src/tests/world` holds SQL text files; a query fragment or a function wrapper is named for what it is (`<name>.columns.ts`, `auth-doors.ts`).');
      },
    };
  },
};

export const ENV_MOLDS: readonly Mold[] = [noDirectEnvRead, noRawSql];
