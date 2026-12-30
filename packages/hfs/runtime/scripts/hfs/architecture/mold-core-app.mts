import path from 'node:path';
import type { ArrayLiteralExpression, ArrowFunction, Expression, FunctionDeclaration, FunctionExpression, Identifier, Node, Statement, Symbol as TsSymbol, Type, TypeNode, TypeReference, TypeReferenceNode } from 'typescript';
import { isPlatformOwner, packageOfDeclaration } from './mold-sources.mjs';
import { isAssignmentPattern, statementsOf, decoratorCall, isName, wrapped, bare, decoratorsOf, isDeclarationPath, keyText, originsAt, originsOfTsType, relOfDeclaration, resolvedOf, textOfLiteral, type Mold, type MoldFile } from './mold-core.mjs';
import { packageOfExport } from './mold-core-injection.mjs';
import { inCli, inDatabaseCapability, relOfOrigin } from './mold-core-data.mjs';
import { hasAnyFlag } from '../../lib/ts-ast.mjs';

/**
 * The molds of an app's composition files (`be-app-options-composition`, `be-composition-untyped`, `be-app-env-required`), and the import halves of `be-entity-in-contract` and `be-schema-authority`: what a file of each role may
 * hold and import. An app's `src/` holds `main.ts`, `app.module.ts`, `<app>.env.ts`, `<app>.options.ts` and `compose/<area>.ts`.
 */
const ENV_ROLE = '<app>.env.ts';
const OPTIONS_ROLE = '<app>.options.ts';
const GROUP_ROLE = 'compose/<area>.ts';
const COMPOSITION_KEYS: ReadonlySet<string> = new Set(['imports', 'modules', 'schedulers', 'processors']);
const REGISTRATION_CALLS: ReadonlySet<string> = new Set(['register', 'registerAsync', 'forRoot', 'forRootAsync', 'forFeature', 'forFeatureAsync', 'registerQueue', 'registerQueueAsync', 'registerFlowProducer']);

// -- the small reads -------------------------------------------------------------------------------

/** Type-only wrappers and parentheses do not change what an expression composes. */
function isWrapper(file: MoldFile, node: Node): node is Node & { expression: Expression } {
  const { ts } = file;
  return ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)
    || ts.isParenthesizedExpression(node) || (ts.isExpressionWithTypeArguments(node) && !ts.isHeritageClause(node.parent));
}

function unwrap(file: MoldFile, node: Node): Node {
  let current = node;
  while (isWrapper(file, current)) current = current.expression;
  return current;
}

/** The known name of a member access, including a static string key. */
function memberName(file: MoldFile, node: Node): string | null {
  const { ts } = file;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return ts.isElementAccessExpression(node) ? textOfLiteral(ts, node.argumentExpression) : null;
}

const lastName = (file: MoldFile, node: Node): string | null => {
  const value = unwrap(file, node);
  return file.ts.isIdentifier(value) ? value.text : memberName(file, value);
};

type Composition = 'module' | 'registration' | 'scheduler' | 'list';
const LABEL: Readonly<Record<Composition, string>> = { module: 'Nest module', registration: 'module or queue registration', scheduler: 'scheduler or queue entry', list: 'spread of a module, queue or scheduler list' };

/** What an array element composes, or null when it is plain options data. */
function compositionOf(file: MoldFile, node: Node): Composition | null {
  const { ts } = file;
  const element = unwrap(file, node);
  if (ts.isSpreadElement(element)) {
    const argument = unwrap(file, element.expression);
    const spread = ts.isCallExpression(argument) ? lastName(file, argument.expression) : lastName(file, argument);
    return spread !== null && (/(?:Modules|Queues|Schedulers|Processors)$/.test(spread) || /Module$/.test(spread)) ? 'list' : null;
  }
  if (ts.isCallExpression(element)) {
    const callee = unwrap(file, element.expression);
    if (REGISTRATION_CALLS.has(memberName(file, callee) ?? '')) return 'registration';
    const name = lastName(file, callee);
    return name !== null && /(?:Scheduler|Queue)(?:Of)?$/.test(name) ? 'scheduler' : null;
  }
  const name = lastName(file, element);
  return name !== null && /Module$/.test(name) ? 'module' : null;
}

const appOptionsCompositionFree: Mold = {
  id: 'app-options-composition-free',
  code: 'BE_APP_OPTIONS_COMPOSITION',
  judge: (file) => {
    const { ts } = file;
    const role = file.hfs.appRole(file.rel)?.entry;
    if (isDeclarationPath(file.rel) || (role !== OPTIONS_ROLE && role !== ENV_ROLE)) return null;
    const judged = new Set<Node>();
    return {
      node: (node) => {
        if (ts.isCallExpression(node) && role === ENV_ROLE) {
          let element: Node = node;
          while (isWrapper(file, element.parent)) element = element.parent;
          const what = ts.isArrayLiteralExpression(element.parent) ? null : compositionOf(file, node);
          if (what === 'registration' || what === 'scheduler') {
            file.report(node, `This ${what === 'registration' ? 'registration call' : 'scheduler or queue call'} composes modules, queues or schedulers in \`<app>.env.ts\`. Keep typed, fail-fast environment parsing here and move composition into \`apps/<app>/src/compose/<area>.ts\`, which \`app.module.ts\` spreads.`);
          }
        }
        if (ts.isPropertyAssignment(node)) {
          const value = unwrap(file, node.initializer);
          // a computed key written as a literal, a template without substitutions included
          const key = ts.isComputedPropertyName(node.name) ? textOfLiteral(ts, node.name.expression) : keyText(ts, node.name);
          if (ts.isArrayLiteralExpression(value) && key !== null && COMPOSITION_KEYS.has(key)) {
            judged.add(value);
            file.report(node, `\`${key}\` is a composition list in ${role}. \`<app>.env.ts\` holds typed, fail-fast environment parsing only and \`<app>.options.ts\` holds options types and port bindings; move this list into \`apps/<app>/src/compose/<area>.ts\` (one group per area) and spread the group in \`app.module.ts\`.`);
          }
        }
        if (ts.isArrayLiteralExpression(node) && !judged.has(node)) {
          const what = node.elements.map((element) => compositionOf(file, element)).find((found) => found !== null);
          if (what) file.report(node, `This array lists a ${LABEL[what]} in ${role}. \`<app>.env.ts\` holds environment parsing only and \`<app>.options.ts\` holds options types and port bindings; module lists, queue registrations and scheduler entries live in \`apps/<app>/src/compose/<area>.ts\`, which \`app.module.ts\` spreads.`);
        }
      },
    };
  },
};

// -- composition by type ---------------------------------------------------------------------------

/** What each type answered, kept per program: the same framework types are reached from many values. */
const answersOf = new WeakMap<object, Readonly<Record<'value' | 'entry', Map<Type, boolean>>>>();

/** Composition is a value's type, independent of how its class, factory or helper is spelled. */
function compositionTypes(file: MoldFile) {
  const { ts, checker } = file;
  const propertyType = (type: Type, name: string): Type | null => {
    const property = type.getProperty(name);
    const declaration = property?.valueDeclaration ?? property?.getDeclarations()?.[0];
    return property && declaration ? checker.getTypeOfSymbolAtLocation(property, declaration) : null;
  };
  const constructs = (type: Type | null | undefined): boolean => (type?.getConstructSignatures().length ?? 0) > 0;
  const dynamicModule = (type: Type): boolean => constructs(propertyType(type, 'module'));
  const moduleConstructor = (type: Type): boolean => {
    if (!constructs(type)) return false;
    for (const declaration of type.getSymbol()?.getDeclarations() ?? []) {
      if (!ts.isClassDeclaration(declaration) && !ts.isClassExpression(declaration)) continue;
      for (const decorator of decoratorsOf(ts, declaration)) {
        const expression = decoratorCall(ts, decorator).callee;
        const symbol = resolvedOf(file, checker.getSymbolAtLocation(ts.isPropertyAccessExpression(expression) ? expression.name : expression));
        if (symbol?.name === 'Module' && symbol.getDeclarations()?.some((origin) => packageOfDeclaration(file.context, origin) === '@nestjs/common')) return true;
      }
    }
    // a factory returning a DynamicModule identifies a module even without a decorator or a conventional name
    return type.getProperties().some((property) => propertyType(type, property.name)?.getCallSignatures().some((signature) => dynamicModule(checker.getReturnTypeOfSignature(signature))));
  };
  const arrayElement = (type: Type): Type | null | undefined => (checker.isArrayType(type) || checker.isTupleType(type)
    ? checker.getIndexTypeOfType(type, ts.IndexKind.Number)
    : type.getSymbol()?.name === 'ReadonlyArray' ? ('target' in type ? checker.getTypeArguments(type as TypeReference)[0] : undefined) : null);
  const opaque = ts.TypeFlags.Any | ts.TypeFlags.Unknown;
  let answers = answersOf.get(checker);
  if (!answers) answersOf.set(checker, answers = { value: new Map(), entry: new Map() });
  const walk = (type: Type | null | undefined, constructors: boolean, seen: Record<'value' | 'entry', Map<Type, number>>, depth: number): boolean => {
    // a library type graph can be deep and cyclic through member types: a bounded walk never overflows the stack, and it enters
    // a type again only with more depth left, so that the walk is as long as the graph and not as its paths
    if (depth > 12 || !type || hasAnyFlag(type.flags, opaque | ts.TypeFlags.TypeParameter)) return false;
    const entered = seen[constructors ? 'entry' : 'value'];
    if ((entered.get(type) ?? Infinity) <= depth) return false;
    entered.set(type, depth);
    const contains = (next: Type | null | undefined, asEntry: boolean): boolean => walk(next, asEntry, seen, depth + 1);
    if (type.isUnionOrIntersection()) return type.types.some((part) => contains(part, constructors));
    const awaited = checker.getAwaitedType(type);
    if (awaited && awaited !== type) return contains(awaited, constructors);
    if (originsOfTsType(file, type).some((origin) => origin.module === '@nestjs/common' && ['DynamicModule', 'Type', 'Provider'].includes(origin.name))) return true;
    if (constructs(type)) return constructors || moduleConstructor(type);
    if (dynamicModule(type)) return true;
    const properties = new Set(type.getProperties().map((property) => property.name));
    if (properties.has('provide') && ['useClass', 'useFactory', 'useValue', 'useExisting'].some((key) => properties.has(key))) return true;
    if (properties.has('queue') && ['cron', 'everyMs', 'pattern', 'repeat'].some((key) => properties.has(key))) return true;
    if (!hasAnyFlag(type.flags, ts.TypeFlags.Object)) return false;
    const element = arrayElement(type);
    if (element) return contains(element, true);
    if (checker.getIndexInfosOfType(type).some((index) => contains(index.type, false))) return true;
    if (type.getCallSignatures().some((signature) => contains(checker.getReturnTypeOfSignature(signature), false))) return true;
    return type.getProperties().some((property) => contains(propertyType(type, property.name), false));
  };
  const contains = (type: Type | null | undefined, constructors = false): boolean => {
    if (!type) return false;
    const known = answers[constructors ? 'entry' : 'value'];
    let answer = known.get(type);
    if (answer === undefined) known.set(type, answer = walk(type, constructors, { value: new Map(), entry: new Map() }, 0));
    return answer;
  };
  const partsOfElement = (type: Type): readonly Type[] | null => {
    const element = arrayElement(type);
    if (!element || hasAnyFlag(element.flags, opaque)) return null;
    return element.isUnion() ? element.types : [element];
  };
  const typedList = (type: Type): boolean => partsOfElement(type)?.every((part) => contains(part, true)) ?? false;
  /** A message bundle of `platform/i18n`, or a table of error kinds of `@starci/common`. */
  const catalogEntry = (type: Type): boolean => {
    const symbol = type.getSymbol();
    if (symbol?.name === 'MessageBundle' && symbol.getDeclarations()?.some((declaration) => declaration.getSourceFile().fileName.replaceAll('\\', '/').includes('/modules/platform/i18n/'))) return true;
    if (!hasAnyFlag(type.flags, ts.TypeFlags.Object)) return false;
    const kind = (value: Type | null): boolean => value?.aliasSymbol?.name === 'ErrorKind'
      && (value.aliasSymbol.getDeclarations()?.some((declaration) => declaration.getSourceFile().fileName.replaceAll('\\', '/').includes('/node_modules/@starci/common/')) ?? false);
    const values = [...type.getProperties().map((property) => propertyType(type, property.name)), ...checker.getIndexInfosOfType(type).map((index) => index.type)];
    return values.length > 0 && values.every(kind);
  };
  const catalogList = (type: Type): boolean => partsOfElement(type)?.every(catalogEntry) ?? false;
  return { arrayElement, contains, typedList, catalogList };
}

const OUTSIDE = (role: string): string => `[BE_COMPOSITION_UNTYPED] This value composes modules, providers, queues or schedules in \`${role}\`. Move it into a typed \`compose/<area>.ts\` group and spread the group in \`app.module.ts\`.`;
const UNTYPED_GROUP = "[BE_COMPOSITION_UNTYPED] Declare this composition group's array type or return type explicitly (for example `Array<DynamicModule | Type<unknown>>`); every element must be a module, provider, queue or scheduler entry.";
const BUSINESS = '[BE_APP_BUSINESS_ROLE] Composition groups only wire modules, providers, queues and schedules. Move business functions and branching into their owning feature or module.';

const appCompositionTyped: Mold = {
  id: 'app-composition-typed',
  code: 'BE_COMPOSITION_UNTYPED',
  also: ['BE_APP_BUSINESS_ROLE'],
  // whether an element is annotated is read where it is declared, in another file
  judge: (file) => {
    const { ts } = file;
    const role = file.hfs.appRole(file.rel)?.entry;
    if (isDeclarationPath(file.rel) || (role !== ENV_ROLE && role !== OPTIONS_ROLE && role !== 'main.ts' && role !== GROUP_ROLE)) return null;
    const group = role === GROUP_ROLE;
    const types = compositionTypes(file);
    const { checker } = file;
    const reported = new Set<Node>();
    const hasReport = (node: Node): boolean => {
      for (let current: Node | undefined = node; current; current = current.parent) if (reported.has(current)) return true;
      return false;
    };
    const report = (node: Node, message: string): void => {
      if (hasReport(node)) return;
      reported.add(node);
      file.report(node, message, message === BUSINESS ? 'BE_APP_BUSINESS_ROLE' : undefined);
    };
    const typeOf = (node: Node): Type => checker.getTypeAtLocation(node);
    /** The root module's registration belongs in the bootstrap call of `main.ts`. */
    const bootstrapArgument = (node: Node): boolean => {
      if (role !== 'main.ts' || !ts.isCallExpression(node)) return false;
      let expression: Node = node;
      while (isWrapper(file, expression.parent)) expression = expression.parent;
      const parent = expression.parent;
      if (!ts.isCallExpression(parent) || !parent.arguments.includes(expression as Expression)) return false;
      const callee = bare(ts, parent.expression);
      if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) return false;
      const owner = packageOfExport(file, callee) ?? packageOfExport(file, callee.expression);
      const name = memberName(file, callee) ?? '';
      return (['create', 'createApplicationContext', 'createMicroservice'].includes(name) && owner === '@nestjs/core')
        || (name === 'run' && parent.arguments[0] === expression && owner === 'nest-commander');
    };
    const checkValue = (node: Node): void => {
      if (group || hasReport(node) || bootstrapArgument(node)) return;
      if (types.contains(typeOf(node))) report(node, OUTSIDE(role));
    };
    const annotationOf = (node: Node | undefined): boolean => {
      if (!node) return false;
      if (ts.isSatisfiesExpression(node)) return true;
      if (isWrapper(file, node)) return annotationOf(node.expression);
      if (ts.isVariableDeclaration(node)) return Boolean(node.type) || annotationOf(node.initializer);
      if (ts.isFunctionLike(node) && node.type) return true;
      if (!ts.isIdentifier(node)) return false;
      const symbol = ts.isExportSpecifier(node.parent) ? checker.getExportSpecifierLocalTargetSymbol(node.parent) : checker.getSymbolAtLocation(node);
      return resolvedOf(file, symbol)?.getDeclarations()?.some((declaration) => {
        const { type, initializer } = declaration as { type?: Node; initializer?: Node };
        return Boolean(type) || Boolean(initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer) || ts.isSatisfiesExpression(initializer)) && (initializer as { type?: Node }).type);
      }) ?? false;
    };
    const checkGroup = (node: Node, value: Node, annotated: boolean): void => {
      const type = typeOf(value);
      const signatures = type.getCallSignatures();
      const result = signatures[0] ? checker.getReturnTypeOfSignature(signatures[0]) : type;
      if (signatures.length && !types.arrayElement(result) && !types.contains(result)) {
        report(node, BUSINESS);
        return;
      }
      // a group composes, or carries an area's catalogs that platform.ts spreads into ErrorsModule and I18nModule
      if (!annotated || !(types.typedList(result) || types.catalogList(result))) report(node, UNTYPED_GROUP);
    };
    const hasModifier = (node: Node, kind: number): boolean => ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((modifier) => modifier.kind === kind) ?? false);
    const exportsOf = (node: Node): void => {
      const defaulted = (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)) && hasModifier(node, ts.SyntaxKind.DefaultKeyword);
      if (defaulted) {
        checkGroup(node, node, false);
      } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const specifier of node.exportClause.elements) {
          const local = specifier.propertyName ?? specifier.name;
          if (!specifier.isTypeOnly) checkGroup(specifier, local, annotationOf(local));
        }
      } else if (ts.isExportAssignment(node)) {
        checkGroup(node, node.expression, annotationOf(node.expression));
      } else if (ts.isFunctionDeclaration(node) && node.body && hasModifier(node, ts.SyntaxKind.ExportKeyword)) {
        checkGroup(node, node, Boolean(node.type));
      } else if (ts.isVariableStatement(node) && hasModifier(node, ts.SyntaxKind.ExportKeyword)) {
        for (const binding of node.declarationList.declarations) if (binding.initializer) checkGroup(binding, binding.name, annotationOf(binding));
      }
    };
    const branches = (node: Node): boolean => ts.isIfStatement(node) || ts.isSwitchStatement(node) || ts.isConditionalExpression(node)
      || ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isWhileStatement(node);
    return {
      node: (node) => {
        if (group) {
          exportsOf(node);
          if (ts.isArrowFunction(node) && !hasReport(node)) {
            const signature = typeOf(node).getCallSignatures()[0];
            if (signature && !types.contains(checker.getReturnTypeOfSignature(signature))) report(node, BUSINESS);
          } else if (branches(node)) report(node, BUSINESS);
          return;
        }
        if (ts.isVariableDeclaration(node) && node.initializer) checkValue(node.initializer);
        else if (ts.isFunctionDeclaration(node) && node.body && types.contains(typeOf(node))) report(node, OUTSIDE(role));
        else if (ts.isArrayLiteralExpression(node) || ts.isObjectLiteralExpression(node) || (ts.isCallExpression(node) && node.expression.kind !== ts.SyntaxKind.ImportKeyword)) checkValue(node);
        else if (ts.isReturnStatement(node) && node.expression) checkValue(node.expression);
      },
    };
  },
};

const INLINE = '[BE_APP_MODULE_LIST_INLINE] Move module, provider, queue or schedule entries into typed `compose/<area>.ts` groups and spread those groups here. Only app-wide guards and filters may be inline.';

const appModuleListInline: Mold = {
  id: 'app-module-list-inline',
  code: 'BE_APP_MODULE_LIST_INLINE',
  judge: (file) => {
    const { ts } = file;
    if (isDeclarationPath(file.rel) || file.hfs.appRole(file.rel)?.entry !== 'app.module.ts') return null;
    const composeRoot = `${path.posix.dirname(file.rel)}/compose/`;
    const symbolAt = (node: Node): TsSymbol | undefined => resolvedOf(file, file.checker.getSymbolAtLocation(ts.isPropertyAccessExpression(node) ? node.name : node));
    const groupSpread = (node: Node): boolean => {
      if (!ts.isSpreadElement(node)) return false;
      const value = unwrap(file, node.expression);
      const reference = ts.isCallExpression(value) ? unwrap(file, value.expression) : value;
      return symbolAt(reference)?.getDeclarations()?.some((declaration) => {
        const rel = relOfDeclaration(file, declaration);
        return rel.startsWith(composeRoot) && file.hfs.appRole(rel)?.entry === GROUP_ROLE;
      }) ?? false;
    };
    const globalProvider = (element: Node): boolean => {
      const node = unwrap(file, element);
      if (!ts.isObjectLiteralExpression(node)) return false;
      const binding = node.properties.find((property) => (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) && keyText(ts, property.name) === 'provide');
      if (!binding) return false;
      const value = ts.isPropertyAssignment(binding) ? unwrap(file, binding.initializer) : (binding as unknown as { name: Node }).name;
      const symbol = ts.isShorthandPropertyAssignment(binding) ? resolvedOf(file, file.checker.getShorthandAssignmentValueSymbol(binding)) : symbolAt(value);
      return (symbol?.name === 'APP_GUARD' || symbol?.name === 'APP_FILTER') && (symbol.getDeclarations()?.some((declaration) => packageOfDeclaration(file.context, declaration) === '@nestjs/core') ?? false);
    };
    const judgeList = (node: ArrayLiteralExpression): void => {
      const parent = wrapped(ts, node).parent;
      const key = ts.isPropertyAssignment(parent) ? keyText(ts, parent.name) : null;
      const listed = key !== null && (COMPOSITION_KEYS.has(key) || key === 'providers');
      if (!listed && !compositionTypes(file).contains(file.checker.getTypeAtLocation(node))) return;
      const violation = node.elements.find((element) => ts.isOmittedExpression(element) || (!groupSpread(element) && !(key === 'providers' && globalProvider(element))));
      if (violation) file.report(ts.isOmittedExpression(violation) ? node : violation, INLINE);
    };
    return { node: (node) => { if (ts.isArrayLiteralExpression(node)) judgeList(node); } };
  },
};

// -- `be-app-env-required`: the typed env reader (the shape half; what main.ts calls stays in eslint) ----------------

const appEnvRequired: Mold = {
  id: 'app-env-required',
  code: 'BE_APP_ENV_REQUIRED',
  judge: (file) => {
    const { ts, rel, sourceFile } = file;
    if (isDeclarationPath(rel) || file.hfs.appRole(rel)?.entry !== ENV_ROLE) return null;
    const app = file.base.slice(0, -'.env.ts'.length);
    const reader = `read${app.replace(/(?:^|[-_])([a-z\d])/g, (_, letter: string) => letter.toUpperCase())}Env`;
    const holds = (): boolean => {
      const { checker } = file;
      const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
      if (!moduleSymbol) return false;
      const exported = checker.getExportsOfModule(moduleSymbol);
      const symbol = exported.find((candidate) => candidate.name === reader);
      const declaration = symbol?.valueDeclaration ?? symbol?.getDeclarations()?.[0];
      if (!symbol || !declaration) return false;
      return checker.getTypeOfSymbolAtLocation(symbol, declaration).getCallSignatures().some((signature) => {
        const [parameter, ...rest] = signature.getParameters();
        const written = parameter?.valueDeclaration;
        if (rest.length || !signature.declaration?.type || !parameter || !written || !(written as { type?: Node }).type) return false;
        const ownedEnv = originsOfTsType(file, checker.getTypeOfSymbolAtLocation(parameter, written))
          .some((origin) => origin.name === 'EnvSource' && isPlatformOwner(file.config, relOfOrigin(file, origin.file), 'config'));
        return ownedEnv && (checker.getReturnTypeOfSignature(signature).getSymbol()?.getDeclarations()?.some((item) => ts.isInterfaceDeclaration(item)
          && item.getSourceFile() === sourceFile && exported.some((candidate) => candidate.name === item.name.text)) ?? false);
      });
    };
    return {
      end: () => {
        if (!holds()) file.report(sourceFile.statements[0] ?? null, `[BE_APP_ENV_REQUIRED] Export an environment interface and \`${reader}(env: EnvSource)\` returning that interface from the matching app env file.`);
      },
    };
  },
};

// -- `be-entity-in-contract` and `be-schema-authority`: the import halves ------------------------------------------------------------------

const noEntityInContract: Mold = {
  id: 'no-entity-in-contract',
  code: 'BE_ENTITY_IN_CONTRACT',
  judge: (file) => {
    const { ts } = file;
    if (isDeclarationPath(file.rel) || !file.base.endsWith('.entity.ts')) return null;
    return {
      node: (node) => {
        if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) return;
        const source = node.moduleSpecifier.text;
        if (/^(?:@nestjs\/graphql|class-validator)(?:\/|$)/.test(source)) file.report(node, `An entity file imports \`${source}\`. An entity is a schema declaration only: GraphQL types and validators belong to the transport's own DTOs, never to the entity.`);
      },
    };
  },
};

const DATABASE_CLIENTS = ['typeorm', '@nestjs/typeorm', 'pg', 'pg-promise', 'postgres', 'slonik', 'knex', 'kysely', 'mysql2', 'better-sqlite3', 'drizzle-orm'];

/** Whether an app-relative path matches a declared renderer path, a `*` only in the file name. */
const matchesRenderer = (rel: string, patterns: readonly string[]): boolean => patterns.some((pattern) => {
  const cut = pattern.lastIndexOf('/');
  if (rel.slice(0, cut + 1) !== pattern.slice(0, cut + 1)) return false;
  const name = pattern.slice(cut + 1).split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*');
  return new RegExp(`^${name}$`).test(rel.slice(cut + 1));
});

/** The path of a root package file from the app root (the side root or the folder above it), else the empty text. */
const packagePath = (file: MoldFile, fileName: string): string => [file.config.root, path.dirname(file.config.root)]
  .map((root) => path.relative(root, fileName).split(path.sep).join('/')).find((rel) => rel.startsWith('packages/')) ?? '';

const noRuntimeSchema: Mold = {
  id: 'no-runtime-schema',
  code: 'BE_SCHEMA_AUTHORITY',
  judge: (file) => {
    const { ts, rel } = file;
    const patterns = ((file.hfs.params['ddlRenderers'] ?? []) as { path: string }[]).map((entry) => entry.path);
    if (isDeclarationPath(rel) || !patterns.length) return null;
    const inPackage = rel.startsWith('../') || rel.startsWith('packages/');
    const renderer = matchesRenderer(rel.replace(/^\.\.\//, ''), patterns);
    const mayReach = renderer || inPackage || inCli(file, rel);
    const importedFromRenderer = (node: Node): void => {
      if (mayReach || (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) || !node.moduleSpecifier) return;
      const bindings = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
      // `import type` and `export type { }` name types only; a type-only star re-export of the whole module is judged
      if (ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly : node.isTypeOnly && node.exportClause && ts.isNamedExports(node.exportClause)) return;
      const moduleSymbol = file.checker.getSymbolAtLocation(node.moduleSpecifier);
      if (!moduleSymbol) return;
      // the names taken from the module; null when the whole module is taken
      let named: string[] | null = null;
      if (ts.isImportDeclaration(node)) {
        if (!bindings || ts.isNamedImports(bindings)) {
          named = [...(node.importClause?.name ? ['default'] : []), ...(bindings && ts.isNamedImports(bindings) ? bindings.elements.filter((item) => !item.isTypeOnly).map((item) => (item.propertyName ?? item.name).text) : [])];
        }
      } else if (bindings && ts.isNamedExports(bindings)) {
        named = bindings.elements.map((item) => (item.propertyName ?? item.name).text);
      }
      const declared = (symbol: TsSymbol): boolean => resolvedOf(file, symbol)?.declarations?.some((declaration) => matchesRenderer(packagePath(file, declaration.getSourceFile().fileName), patterns)) ?? false;
      const [first] = file.checker.getExportsOfModule(moduleSymbol).filter((symbol) => (named === null || named.includes(symbol.name)) && declared(symbol));
      if (first) file.report(node, `\`${first.name}\` is declared in a DDL renderer (hfs.json sides.be.ddlRenderers) and this file is neither the cli nor a root package. DDL text is rendered by the cli entities command and written as a new migration file, never reached from run-time code.`);
    };
    return {
      node: (node) => {
        if (renderer && ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
          const source = node.moduleSpecifier.text;
          if (DATABASE_CLIENTS.some((client) => source === client || source.startsWith(`${client}/`))) file.report(node, `A declared DDL renderer imports \`${source}\`, a database client. A renderer only builds DDL text and returns it; the cli writes it as a new migration file and the migrate command runs it.`);
        }
        importedFromRenderer(node);
      },
    };
  },
};

// -- injector-shape (the JSDoc half stays in eslint) ------------------------------------------------

interface Exported { name: string; fn: FunctionDeclaration | ArrowFunction | FunctionExpression; id: Identifier }

/** The exported functions of a statement: a function declaration, or constants bound to a function. */
function exportedFunctions(file: MoldFile, statement: Statement): Exported[] {
  const { ts } = file;
  const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) ?? [] : [];
  if (!modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) return [];
  if (ts.isFunctionDeclaration(statement) && statement.name) return [{ name: statement.name.text, fn: statement, id: statement.name }];
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations.flatMap((entry) => {
    const fn = entry.initializer && bare(ts, entry.initializer);
    return ts.isIdentifier(entry.name) && fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) ? [{ name: entry.name.text, fn, id: entry.name }] : [];
  });
}

function returnedExpression(file: MoldFile, fn: Exported['fn']): Expression | null {
  const { ts } = file;
  const body = fn.body;
  if (!body) return null;
  if (!ts.isBlock(body)) return bare(ts, body);
  const [only] = body.statements;
  return body.statements.length === 1 && only && ts.isReturnStatement(only) && only.expression ? bare(ts, only.expression) : null;
}

/** The return type written, when it is `TypedParameterDecorator<...>`. */
const typedDecorator = (file: MoldFile, written: TypeNode | undefined): TypeReferenceNode | null => {
  const node = written && bare(file.ts, written);
  return node && file.ts.isTypeReferenceNode(node) && file.ts.isIdentifier(node.typeName) && node.typeName.text === 'TypedParameterDecorator' ? node : null;
};

/** Whether a file of the app is the `platform/composition` owner. */
const inComposition = (file: MoldFile, origin: string): boolean => {
  const rel = relOfOrigin(file, origin);
  const root = file.hfs.ownerOf(rel);
  return !origin.includes('/node_modules/') && file.hfs.tierOf(rel) === 'platform' && root !== null && path.posix.basename(root) === 'composition';
};

function judgeInjector(file: MoldFile, { name, fn, id }: Exported): void {
  const { ts, sourceFile } = file;
  if (!/^Inject[A-Z][A-Za-z0-9]*$/.test(name)) file.report(id, `\`${name}\` must be named \`Inject\` followed by a PascalCase thing (\`InjectClock\`, \`InjectDatabaseProbe\`).`);
  const [first] = fn.parameters;
  // the one keyed injector: `InjectEntityManagerOf(name)` of the platform database capability
  const keyed = name === 'InjectEntityManagerOf' && file.base === 'database.decorators.ts' && inDatabaseCapability(file, file.rel) && fn.parameters.length === 1;
  if (first && !keyed) file.report(first, `\`${name}\` takes a parameter. An injector is zero-argument; a keyed variant is a separate injector (\`InjectDigitalOceanS3\`, \`InjectMinioS3\`, never \`InjectS3(key)\`); the one exception is \`InjectEntityManagerOf(name)\` of \`platform/database/database.decorators.ts\`, keyed by a declared database name.`);
  const annotation = typedDecorator(file, fn.type);
  if (!annotation || annotation.typeArguments?.length !== 1 || !originsAt(file, annotation).some((origin) => origin.name === 'TypedParameterDecorator' && inComposition(file, origin.file))) {
    file.report(fn.type ?? id, `\`${name}\` must declare its return type \`TypedParameterDecorator<T>\` from \`platform/composition\`, so the lint rule can compare \`T\` with the parameter annotation.`);
    return;
  }
  const textOf = (node: TypeNode | undefined): string | undefined => node && bare(ts, node).getText(sourceFile);
  const injected = textOf(annotation.typeArguments[0]);
  const call = returnedExpression(file, fn);
  const declared = call && ts.isCallExpression(call) ? file.checker.getResolvedSignature(call)?.declaration : undefined;
  const built = call && ts.isCallExpression(call) && isName(ts, call.expression, 'injector')
    && call.arguments.length === 1 && call.typeArguments?.length === 1 && textOf(call.typeArguments[0]) === injected
    && declared !== undefined && inComposition(file, declared.getSourceFile().fileName.replaceAll('\\', '/'));
  if (!built) file.report(call ?? fn, `\`${name}\` must be exactly \`injector<T>(token)\` with the same \`T\` as its return type, \`injector\` imported from \`platform/composition\`.`);
}

function looksLikeInjector(file: MoldFile, { name, fn }: Exported): boolean {
  if (name === 'injector') return false;
  if (/^[Ii]nject/.test(name) || typedDecorator(file, fn.type)) return true;
  const call = returnedExpression(file, fn);
  return Boolean(call && file.ts.isCallExpression(call) && isName(file.ts, call.expression, 'injector'));
}

function judgeTokens(file: MoldFile, statement: Statement, ownerName: string): void {
  const { ts } = file;
  if (!ts.isVariableStatement(statement) || !statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) return;
  for (const entry of statement.declarationList.declarations) {
    const init = entry.initializer && bare(ts, entry.initializer);
    if (!init || !ts.isCallExpression(init) || !ts.isIdentifier(entry.name)) continue;
    const callee = bare(ts, init.expression);
    const symbolCall = isName(ts, callee, 'Symbol') || ((ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) && isName(ts, callee.expression, 'Symbol'));
    if (!symbolCall) continue;
    const type = entry.type && bare(ts, entry.type);
    const unique = Boolean(type && ts.isTypeOperatorNode(type) && type.operator === ts.SyntaxKind.UniqueKeyword && bare(ts, type.type).kind === ts.SyntaxKind.SymbolKeyword);
    const description = ts.isIdentifier(callee) && init.arguments.length === 1 ? textOfLiteral(ts, init.arguments[0]) : null;
    if (!unique) file.report(entry.name, `The token \`${entry.name.text}\` must be declared \`export const ${entry.name.text}: unique symbol = Symbol("<owner>.<thing>")\`.`);
    else if (description === null || !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(description) || !description.split('.').includes(ownerName)) {
      file.report(entry.name, `The token \`${entry.name.text}\` must be described \`<owner>.<thing>\` in lower-case dotted words that include its owner \`${ownerName}\` (\`Symbol("platform.clock")\`).`);
    }
  }
}

function isTokenType(file: MoldFile, type: Type): boolean {
  const { ts } = file;
  if (type.isUnion()) return type.types.every((part) => isTokenType(file, part));
  if (hasAnyFlag(type.flags, ts.TypeFlags.UniqueESSymbol) || type.getConstructSignatures().length > 0) return true;
  return Boolean(type.symbol && hasAnyFlag(type.symbol.flags, ts.SymbolFlags.Class));
}

const isStringType = (file: MoldFile, type: Type): boolean => (type.isUnion() ? type.types.every((part) => isStringType(file, part)) : hasAnyFlag(type.flags, file.ts.TypeFlags.StringLike));

const injectorShape: Mold = {
  id: 'injector-shape',
  code: 'BE_RAW_INJECT',
  judge: (file) => {
    const { ts } = file;
    const provide = (node: Node): void => {
      // every member of an object literal is its property: written, shorthand, method, getter or setter
      if ((!ts.isPropertyAssignment(node) && !ts.isShorthandPropertyAssignment(node) && !ts.isMethodDeclaration(node) && !ts.isAccessor(node))
        || !ts.isObjectLiteralExpression(node.parent) || isAssignmentPattern(ts, node.parent) || keyText(ts, node.name) !== 'provide') return;
      if (ts.isComputedPropertyName(node.name) && !ts.isStringLiteral(bare(ts, node.name.expression))) return;
      const value: Node = ts.isPropertyAssignment(node) ? bare(ts, node.initializer) : ts.isShorthandPropertyAssignment(node) ? node.name : node;
      const type = file.checker.getTypeAtLocation(value);
      if (!isStringType(file, type) && !isTokenType(file, type)) file.report(value, `\`provide:\` must be a class or a \`unique symbol\` token, not a value of type \`${file.checker.typeToString(type)}\`.`);
    };
    const ownerName = path.posix.basename(file.hfs.ownerOf(file.rel) ?? '');
    return {
      node: provide,
      end: () => {
        if (!file.base.endsWith('.decorators.ts')) return;
        for (const statement of statementsOf(ts, file.sourceFile)) {
          for (const entry of exportedFunctions(file, statement)) if (looksLikeInjector(file, entry)) judgeInjector(file, entry);
          judgeTokens(file, statement, ownerName);
        }
      },
    };
  },
};

export const APP_MOLDS: readonly Mold[] = [appOptionsCompositionFree, appCompositionTyped, appModuleListInline, appEnvRequired, noEntityInContract, noRuntimeSchema, injectorShape];
