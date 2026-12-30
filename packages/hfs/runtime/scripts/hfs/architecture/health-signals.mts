import fs from 'node:fs';
import path from 'node:path';
import type { ClassDeclaration, Decorator, Expression, Node, ObjectLiteralExpression, SourceFile } from 'typescript';
import { isHttpApp } from '../slots.mjs';
import type { ArchitectureConfig, TypeScriptApi } from './config.mjs';
import type { TypeContext } from './type-context.mjs';
import { judgedPaths } from './mold-sources.mjs';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';

/**
 * `be-ready-real` `health-signals` (BE_HEALTH_SIGNALS): the module composition of every HTTP-serving app registers both `/health/live`
 * and `/health/ready`. The composition is followed from `AppModule` through the imports its modules really use; an import
 * nothing wires installs no route. Readiness itself (`ready-real`) is what a handler does, and lint judges it.
 */
export const HEALTH_SIGNALS_RULE_IDS = ['BE_HEALTH_SIGNALS'];

const RULE = 'BE_HEALTH_SIGNALS';
const WIRING_FIELDS: ReadonlySet<string> = new Set(['imports', 'controllers']);

/** The names a file is followed for; `undefined` follows every one. */
type Wanted = ReadonlySet<string> | undefined;

interface Target { file: string; wanted: Wanted }

function walk(ts: TypeScriptApi, root: Node, visit: (node: Node) => void): void {
  const step = (node: Node): void => { visit(node); ts.forEachChild(node, step); };
  step(root);
}

const textOf = (ts: TypeScriptApi, node: Node | undefined): string | null => (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null);
const nameOf = (ts: TypeScriptApi, node: Node | undefined): string | null => (node && (ts.isIdentifier(node) || ts.isStringLiteral(node)) ? node.text : null);

function decoratorsOf(ts: TypeScriptApi, node: Node): readonly Decorator[] {
  return ts.canHaveDecorators(node) ? ts.getDecorators(node) ?? [] : [];
}

function decoratorNamed(ts: TypeScriptApi, node: Node, name: string): Expression | undefined {
  return decoratorsOf(ts, node).map((entry) => entry.expression).find((expression) => nameOf(ts, ts.isCallExpression(expression) ? expression.expression : expression) === name);
}

const argumentOf = (ts: TypeScriptApi, decorator: Expression | undefined): Expression | undefined => (decorator && ts.isCallExpression(decorator) ? decorator.arguments[0] : undefined);

function classesOf(ts: TypeScriptApi, source: SourceFile): ClassDeclaration[] {
  const classes: ClassDeclaration[] = [];
  walk(ts, source, (node) => { if (ts.isClassDeclaration(node) && node.name) classes.push(node); });
  return classes;
}

/** The GET routes a `@Controller` class serves. */
function routesOf(ts: TypeScriptApi, controller: ClassDeclaration): string[] {
  const decorator = decoratorNamed(ts, controller, 'Controller');
  if (!decorator) return [];
  const prefix = textOf(ts, argumentOf(ts, decorator)) ?? '';
  return controller.members.filter((member) => ts.isMethodDeclaration(member)).flatMap((method) => decoratorsOf(ts, method).flatMap(({ expression }) => {
    if (nameOf(ts, ts.isCallExpression(expression) ? expression.expression : expression) !== 'Get') return [];
    const argument = argumentOf(ts, expression);
    const paths = argument && ts.isArrayLiteralExpression(argument) ? argument.elements.map((element) => textOf(ts, element)) : [textOf(ts, argument) ?? ''];
    return paths.filter((route): route is string => route !== null).map((route) => `/${prefix}/${route}`.replace(/\/+/g, '/').replace(/\/$/, ''));
  }));
}

/** The names a file wires into its modules, following local constants once each. */
function wiredNames(ts: TypeScriptApi, source: SourceFile, wanted: Wanted): Set<string> {
  const bindings = new Map<string, Node>();
  walk(ts, source, (node) => { if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) bindings.set(node.name.text, node.initializer); });
  const used = new Set<string>();
  const expanded = new Set<string>();
  const collect = (start: Node | undefined): void => {
    if (!start) return;
    walk(ts, start, (node) => {
      if (!ts.isIdentifier(node)) return;
      used.add(node.text);
      const bound = bindings.get(node.text);
      if (!bound || expanded.has(node.text)) return;
      expanded.add(node.text);
      collect(bound);
    });
  };
  const wire = (object: ObjectLiteralExpression): void => {
    for (const property of object.properties) {
      if (!property.name || !WIRING_FIELDS.has(nameOf(ts, property.name) ?? '')) continue;
      if (ts.isPropertyAssignment(property)) collect(property.initializer);
      else if (ts.isShorthandPropertyAssignment(property)) collect(property.name);
    }
  };
  const isWanted = (name: string | null): boolean => wanted === undefined || (name !== null && wanted.has(name));
  for (const controller of classesOf(ts, source)) {
    if (!isWanted(controller.name?.text ?? null)) continue;
    const options = argumentOf(ts, decoratorNamed(ts, controller, 'Module'));
    if (options && ts.isObjectLiteralExpression(options)) wire(options);
    for (const method of controller.members) {
      if (!ts.isMethodDeclaration(method) || !method.body || !method.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword)) continue;
      walk(ts, method.body, (node) => {
        if (ts.isReturnStatement(node) && node.expression && ts.isObjectLiteralExpression(node.expression)
          && node.expression.properties.some((property) => property.name && nameOf(ts, property.name) === 'module')) wire(node.expression);
      });
    }
  }
  walk(ts, source, (node) => {
    if (wanted && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && wanted.has(node.name.text)) collect(node.initializer);
    if (wanted && ts.isFunctionDeclaration(node) && node.name && wanted.has(node.name.text)) collect(node.body);
    if (ts.isExportDeclaration(node) && !node.moduleSpecifier && node.exportClause && ts.isNamedExports(node.exportClause)) {
      for (const specifier of node.exportClause.elements) if (isWanted(specifier.name.text)) used.add((specifier.propertyName ?? specifier.name).text);
    }
  });
  return used;
}

/** The file of an app-local specifier (relative, `@modules/`, `@features/`), or null. */
function sourcePath(root: string, specifier: string, from: string): string | null {
  let base: string | null = null;
  if (specifier.startsWith('.')) base = path.resolve(path.dirname(from), specifier);
  if (specifier.startsWith('@modules/')) base = path.join(root, 'src/modules', specifier.slice(9));
  if (specifier.startsWith('@features/')) base = path.join(root, 'src/features', specifier.slice(10));
  if (!base || path.relative(root, base).startsWith('..')) return null;
  return [base, `${base}.ts`, path.join(base, 'index.ts')].find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) ?? null;
}

/** The files a file's wiring continues in: the imports it uses and what it re-exports. */
function targetsOf(ts: TypeScriptApi, root: string, source: SourceFile, file: string, used: ReadonlySet<string>, wanted: Wanted): Target[] {
  const targets: Target[] = [];
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.importClause;
      if (!clause || clause.isTypeOnly) continue;
      const bindings = clause.namedBindings;
      const named = [
        ...(clause.name ? [{ local: clause.name.text, imported: clause.name.text }] : []),
        ...(bindings && ts.isNamespaceImport(bindings) ? [{ local: bindings.name.text, imported: bindings.name.text }] : []),
        ...(bindings && ts.isNamedImports(bindings) ? bindings.elements.map((element) => ({ local: element.name.text, imported: (element.propertyName ?? element.name).text })) : []),
      ].filter((entry) => used.has(entry.local));
      const target = named.length > 0 ? sourcePath(root, statement.moduleSpecifier.text, file) : null;
      if (target) targets.push({ file: target, wanted: new Set(named.map((entry) => entry.imported)) });
    } else if (ts.isExportDeclaration(statement) && !statement.isTypeOnly && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.exportClause;
      const names = clause && ts.isNamedExports(clause)
        ? new Set(clause.elements.filter((element) => !wanted || wanted.has(element.name.text)).map((element) => (element.propertyName ?? element.name).text))
        : wanted;
      const target = names === undefined || names.size > 0 ? sourcePath(root, statement.moduleSpecifier.text, file) : null;
      if (target) targets.push({ file: target, wanted: names });
    }
  }
  return targets;
}

/** Every GET route the composition of an app module reaches. */
function appRoutes(ts: TypeScriptApi, root: string, entry: string): Set<string> {
  const routes = new Set<string>();
  const pending: Target[] = [{ file: entry, wanted: new Set(['AppModule']) }];
  const visited = new Set<string>();
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { file, wanted } = next;
    const identity = `${file}:${wanted ? [...wanted].join(',') : '*'}`;
    if (visited.has(identity) || !fs.existsSync(file)) continue;
    visited.add(identity);
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const used = wiredNames(ts, source, wanted);
    for (const controller of classesOf(ts, source)) {
      const name = controller.name?.text ?? '';
      if (!wanted || wanted.has(name) || used.has(name)) for (const route of routesOf(ts, controller)) routes.add(route);
    }
    pending.push(...targetsOf(ts, root, source, file, used, wanted));
  }
  return routes;
}

export function checkHealthSignals({ config, context }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; apps: number } } {
  const { ts } = context as TypeContext;
  const violations: ArchitectureViolation[] = [];
  let apps = 0;
  const judged = new Set(judgedPaths(config as ArchitectureConfig, context as TypeContext));
  for (const app of (config as ArchitectureConfig).apps.filter(isHttpApp)) {
    const main = `apps/${app.name}/src/main.ts`;
    if (!judged.has(main) || !fs.existsSync(path.join(config.root, ...main.split('/')))) continue;
    apps += 1;
    const routes = appRoutes(ts, config.root, path.join(config.root, 'apps', app.name, 'src', 'app.module.ts'));
    const missing = ['/health/live', '/health/ready'].filter((route) => !routes.has(route));
    if (missing.length > 0) violations.push({ ruleId: RULE, path: main, line: 1, column: 1, app: app.name,
      message: `API ${app.name} must register both /health/live and /health/ready in its module composition (missing ${missing.join(', ')}).` });
  }
  return { violations, coverage: { status: 'checked', apps } };
}
