// Shared helpers of the door, event, error and test mold checks (mold-door-*.mts): one walk per file, imports read by their binding, slots by the manifest.
import path from 'node:path';
import type { CompilerOptions, Decorator, Identifier, ModuleResolutionCache, Node, SourceFile, Type, TypeChecker } from 'typescript';
import type { ArchitectureConfig } from './config.mjs';
import type { TypeContext } from './type-context.mjs';
import type { ArchitectureViolation } from './hfs-graph.mjs';
import { moldOptions, moldSources, originsOfType, packageMoldSources, packageOfDeclaration, resolved, type MoldSource, type Origin } from './mold-sources.mjs';
import { sourceLocation } from '../../lib/ts-ast.mjs';

/** A file as the mold checks ask about it: its slot, tier, owner, bound names and the path inside its owner. */
export interface Place {
  rel: string;
  slot: string | null;
  tier: string | null;
  owner: string | null;
  bindings: Readonly<Record<string, string | undefined>>;
}

const PLACES = new WeakMap<ArchitectureConfig, Map<string, Place>>();

/** A file's place, matched against the manifest once however many checks ask. */
export function placeOf(config: ArchitectureConfig, rel: string): Place {
  let places = PLACES.get(config);
  if (!places) PLACES.set(config, (places = new Map()));
  let place = places.get(rel);
  if (!place) places.set(rel, (place = matchPlace(config, rel)));
  return place;
}

function matchPlace(config: ArchitectureConfig, rel: string): Place {
  // A file of a root package stands in no slot of the side: it is a package, with no owner.
  if (rel.startsWith('..')) return { rel, slot: null, tier: 'package', owner: null, bindings: {} };
  const found = config.hfs.classifyPath(rel) as { slot?: string | null; bindings?: Record<string, string> };
  return { rel, slot: found.slot ?? null, tier: config.hfs.tierOf(rel) ?? null, owner: config.hfs.ownerOf(rel)?.root ?? null, bindings: found.bindings ?? {} };
}

/** The door rules the back-end lint did not hold over a root package (`PACKAGE_EXCLUDED` of the canon); every other one it did. */
const PACKAGE_EXCLUDED: ReadonlySet<string> = new Set(['cli-owner']);

/** The files a door mold judges: those of the side, then those of the root packages. */
export function doorSources(config: ArchitectureConfig, context: TypeContext): MoldSource[] {
  const sources = [...moldSources(config, context), ...packageMoldSources(config, context)];
  for (const source of sources) {
    const [first] = source.sourceFile.statements;
    // The checks walk parent links, which a tree no program has bound does not carry: asking for the checker binds it.
    if (first && !first.parent) void source.checker;
  }
  return sources;
}

/** The import a name is bound by: the module specifier and the exported name (`*` namespace, `default`). */
export interface Binding { source: string; imported: string }

const BINDINGS = new WeakMap<SourceFile, Map<string, Binding>>();

/** The names the import statements of a file bind, read from its syntax: no program is asked. */
function bindingsOf(context: TypeContext, sourceFile: SourceFile): Map<string, Binding> {
  const { ts } = context;
  const cached = BINDINGS.get(sourceFile);
  if (cached) return cached;
  const found = new Map<string, Binding>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const source = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (clause?.name) found.set(clause.name.text, { source, imported: 'default' });
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) found.set(bindings.name.text, { source, imported: '*' });
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) found.set(element.name.text, { source, imported: (element.propertyName ?? element.name).text });
    }
  }
  BINDINGS.set(sourceFile, found);
  return found;
}

/** The expression without the parentheses around it, which the lint's tree does not have: every read of an expression goes through it. */
export function bare<T extends Node | undefined>(context: TypeContext, node: T): T {
  let current: Node | undefined = node;
  while (current && context.ts.isParenthesizedExpression(current)) current = current.expression;
  return current as T;
}

export function importOf(context: TypeContext, written: Node | undefined): Binding | null {
  const node = bare(context, written);
  if (!node || !context.ts.isIdentifier(node)) return null;
  return bindingsOf(context, node.getSourceFile()).get(node.text) ?? null;
}

/** Whether `expression` is one of `names` exported by one of `sources`, as an imported identifier or a namespace member. */
export function isImportedFrom(context: TypeContext, written: Node | undefined, sources: readonly string[], names: readonly string[]): boolean {
  const { ts } = context;
  const expression = bare(context, written);
  if (!expression) return false;
  if (ts.isIdentifier(expression)) {
    const found = importOf(context, expression);
    return found !== null && sources.includes(found.source) && names.includes(found.imported);
  }
  const object = ts.isPropertyAccessExpression(expression) ? bare(context, expression.expression) : null;
  if (!ts.isPropertyAccessExpression(expression) || !object || !ts.isIdentifier(object)) return false;
  const found = importOf(context, object);
  return found !== null && found.imported === '*' && sources.includes(found.source) && names.includes(expression.name.text);
}

export const decoratorsOf = (context: TypeContext, node: Node): readonly Decorator[] =>
  context.ts.canHaveDecorators(node) ? context.ts.getDecorators(node) ?? [] : [];

/** `@Foo` and `@Foo(...)` both give `Foo`. */
export const calleeOf = (context: TypeContext, decorator: Decorator): Node => {
  const expression = bare(context, decorator.expression);
  return context.ts.isCallExpression(expression) ? bare(context, expression.expression) : expression;
};

/** The arguments of `@Foo(...)`, bare; none for `@Foo`. */
export const argumentsOf = (context: TypeContext, decorator: Decorator): Node[] => {
  const expression = bare(context, decorator.expression);
  return context.ts.isCallExpression(expression) ? expression.arguments.map((argument) => bare(context, argument as Node)) : [];
};

/** One place a file names another module; `names` are the exported names taken (`*` for a whole module). */
export interface ModuleRef { node: Node; specifier: Node; value: string; names: readonly string[] }

const isRequire = (context: TypeContext, written: Node): boolean => {
  const callee = bare(context, written);
  return context.ts.isIdentifier(callee) && callee.text === 'require';
};

export function moduleRef(context: TypeContext, node: Node): ModuleRef | null {
  const { ts } = context;
  const literal = (written: Node | undefined): string | null => {
    const value = bare(context, written);
    return value && ts.isStringLiteralLike(value) ? value.text : null;
  };
  if (ts.isImportDeclaration(node)) {
    const value = literal(node.moduleSpecifier);
    if (value === null) return null;
    const clause = node.importClause;
    const bindings = clause?.namedBindings;
    const names = [
      ...(clause?.name ? ['default'] : []),
      ...(bindings && ts.isNamespaceImport(bindings) ? ['*'] : []),
      ...(bindings && ts.isNamedImports(bindings) ? bindings.elements.map((element) => (element.propertyName ?? element.name).text) : []),
    ];
    return { node, specifier: node.moduleSpecifier, value, names: names.length ? names : ['*'] };
  }
  if (ts.isExportDeclaration(node)) {
    const value = literal(node.moduleSpecifier);
    if (value === null || !node.moduleSpecifier) return null;
    const clause = node.exportClause;
    const names = clause && ts.isNamedExports(clause) ? clause.elements.map((element) => (element.propertyName ?? element.name).text) : ['*'];
    return { node, specifier: node.moduleSpecifier, value, names };
  }
  if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || isRequire(context, node.expression))) {
    const specifier = node.arguments[0];
    const value = literal(specifier);
    return value === null || !specifier ? null : { node, specifier, value, names: ['*'] };
  }
  if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
    const specifier = node.moduleReference.expression;
    const value = literal(specifier);
    return value === null ? null : { node, specifier, value, names: ['*'] };
  }
  return null;
}

const optionsOfSource = new WeakMap<MoldSource, CompilerOptions>();
// Kept by the run's `context`, which lives one request: what a specifier names, or nothing, changes when a file is made or removed.
const RESOLUTIONS = new WeakMap<TypeContext, Map<CompilerOptions, ModuleResolutionCache>>();

/**
 * The file a specifier names: what it resolves to, else its spelling, relative to the file or through a `paths` alias.
 * The checker has already resolved what an import or export declaration names; only the other spellings are asked again.
 */
export function specifierTargets(context: TypeContext, source: MoldSource, config: ArchitectureConfig, ref: ModuleRef): string[] {
  const { root } = config;
  const { ts } = context;
  const { value: specifier } = ref;
  // Asked whatever spells the specifier: the answer rests on another file, and asking for the checker is how a verdict says so.
  const { checker } = source;
  const known = ts.isStringLiteral(ref.specifier) ? checker.getSymbolAtLocation(ref.specifier)?.valueDeclaration : undefined;
  let found = known && ts.isSourceFile(known) ? known.fileName : undefined;
  let options = optionsOfSource.get(source);
  if (!options) optionsOfSource.set(source, (options = moldOptions(config, ts, source.rel)));
  if (!found) {
    let caches = RESOLUTIONS.get(context);
    if (!caches) RESOLUTIONS.set(context, caches = new Map());
    let cache = caches.get(options);
    if (!cache) caches.set(options, cache = ts.createModuleResolutionCache(root, (name) => name, options));
    found = ts.resolveModuleName(specifier, source.sourceFile.fileName, options, ts.sys, cache).resolvedModule?.resolvedFileName;
  }
  if (found) return [path.relative(root, found).replaceAll('\\', '/')];
  if (specifier.startsWith('.')) {
    const relative = path.posix.join(path.posix.dirname(source.rel), specifier);
    return [`${relative}/index.ts`, `${relative}.ts`];
  }
  const base = (options.baseUrl ?? options.pathsBasePath) as string | undefined;
  if (!options.paths || !base) return [];
  for (const [pattern, targets] of Object.entries(options.paths)) {
    if (!pattern.endsWith('/*') || !targets[0] || !specifier.startsWith(pattern.slice(0, -1))) continue;
    const absolute = path.posix.normalize(`${base.replaceAll('\\', '/')}/${targets[0].replace('*', specifier.slice(pattern.length - 1))}`);
    const rel = path.relative(config.root, absolute).replaceAll('\\', '/');
    return [`${rel}/index.ts`, `${rel}.ts`];
  }
  return [];
}

/**
 * Whether what `expression` names can be a class a package declares, told from its symbol without typing anything. Only two
 * names cannot: a class the app's own source declares, whose type is that class, and a global of the language or the runtime.
 * Everything else (an import of any package, a variable, a parameter, a call) goes to the type.
 */
export function mayBePackage(context: TypeContext, source: MoldSource, written: Node): boolean {
  const { ts } = context;
  const expression = bare(context, written);
  const { checker } = source;
  const named = ts.isPropertyAccessExpression(expression) ? expression.name : expression;
  const declarations = resolved(context, checker, checker.getSymbolAtLocation(named))?.getDeclarations() ?? [];
  if (!declarations.length) return true;
  return !declarations.every((declaration) => {
    const module = packageOfDeclaration(context, declaration);
    return module === 'typescript' || module === '@types/node' || (module === null && ts.isClassDeclaration(declaration));
  });
}

/** The in-process event mechanisms the manifest declares. */
export interface EventBus { imports: Record<string, string[]>; classes: Record<string, string[]> }
const EVENT_BUS_OF = new WeakMap<ArchitectureConfig, EventBus>();

/** Read once per run: every read of the rule parameters copies them whole, and these are asked per node. */
export function eventBusOf(config: ArchitectureConfig): EventBus {
  let found = EVENT_BUS_OF.get(config);
  if (!found) EVENT_BUS_OF.set(config, found = (config.hfs.ruleParams() as { eventBus?: EventBus } | null)?.eventBus ?? { imports: {}, classes: {} });
  return found;
}

export const originsOfNode = (context: TypeContext, checker: TypeChecker, written: Node): Origin[] => {
  const node = bare(context, written);
  const type: Type = context.ts.isTypeNode(node) ? checker.getTypeFromTypeNode(node) : checker.getTypeAtLocation(node);
  return originsOfType(context, checker, type);
};

/** Whether a type of the node is one of `names` declared by the package `module`. */
export const isPackageType = (context: TypeContext, checker: TypeChecker, node: Node, names: readonly string[], module: string): boolean =>
  originsOfNode(context, checker, node).some((origin) => origin.module === module && names.includes(origin.name));

export const symbolOf = (context: TypeContext, checker: TypeChecker, node: Node) => resolved(context, checker, checker.getSymbolAtLocation(bare(context, node)));

/** Visit every node of a file once. */
export function walkFile(context: TypeContext, sourceFile: SourceFile, visit: (node: Node) => void): void {
  const step = (node: Node): void => {
    visit(node);
    context.ts.forEachChild(node, step);
  };
  step(sourceFile);
}

export const isIdentifierNode = (context: TypeContext, node: Node | undefined): node is Identifier => Boolean(node && context.ts.isIdentifier(node));

/** A finding collector of one file: the finding code, the canon rule whose mold this is, and where. */
export const reporter = (violations: ArchitectureViolation[], source: MoldSource) => (ruleId: string, mold: string, node: Node | null, message: string): void => {
  if (source.rel.startsWith('..') && PACKAGE_EXCLUDED.has(mold)) return;
  const at = node ? sourceLocation(source.sourceFile, node) : { line: 1, column: 1 };
  violations.push({ ruleId, mold, path: source.rel, ...at, message });
};
