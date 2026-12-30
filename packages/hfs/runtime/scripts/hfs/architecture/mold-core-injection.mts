import path from 'node:path';
import type { CallExpression, ConstructorDeclaration, Declaration, Expression, Identifier, Node, ParameterDeclaration, Type, TypeNode } from 'typescript';
import { isOwnedOrigin, packageOfDeclaration, type Origin } from './mold-sources.mjs';
import { textOfLiteral, decoratorCall, wrapped, bare, mayName, decoratorsOf, originsAt, resolvedOf, type Mold, type MoldFile } from './mold-core.mjs';
import { relOfOrigin } from './mold-core-data.mjs';

/**
 * `be-raw-inject` `BE_RAW_INJECT`, who may own an injection: `Inject(...)` belongs to `<owner>.decorators.ts`, an injector decorates a
 * constructor parameter, infrastructure is received through one, and the service locator and `forwardRef` of Nest are banned names.
 */
const CODE = 'BE_RAW_INJECT';
const RAW_NAMES: ReadonlySet<string> = new Set(['Inject', 'InjectEntityManager', 'InjectDataSource', 'InjectQueue', 'InjectRepository']);
const INJECT_NAME = /^Inject(?:[A-Z][A-Za-z0-9]*)?$/;
const TS_LIB = /\/node_modules\/typescript\/lib\//;

// -- what a call or a decorator names ----------------------------------------------------------------

interface Callee { name: string | null; module: string | null; ambient: boolean }

function declarationName(file: MoldFile, declaration: Declaration): string | null {
  const { ts } = file;
  const name = (declaration as { name?: Node }).name;
  if (name && ts.isIdentifier(name)) return name.text;
  const parent = declaration.parent && wrapped(ts, declaration).parent;
  return parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? parent.name.text : null;
}

/** The import specifier a written name binds to, for a callee the checker resolves to no declaration. */
function importedCallee(file: MoldFile, written: Expression): Callee {
  const { ts } = file;
  const callee = bare(ts, written);
  const member = ts.isPropertyAccessExpression(callee) && ts.isIdentifier(bare(ts, callee.expression)) ? callee : null;
  const identifier = member ? bare(ts, member.expression) as Identifier : callee;
  if (!ts.isIdentifier(identifier)) return { name: null, module: null, ambient: false };
  const local = (file.checker.getSymbolAtLocation(identifier)?.declarations ?? []).filter((declaration) => declaration.getSourceFile() === file.sourceFile);
  const imported = local.find((declaration) => ts.isImportSpecifier(declaration) || ts.isImportClause(declaration) || ts.isNamespaceImport(declaration));
  if (!imported) return { name: member ? member.name.text : identifier.text, module: null, ambient: local.length === 0 };
  let statement: Node = imported;
  while (!ts.isImportDeclaration(statement) && statement.parent) statement = statement.parent;
  const source = ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : '';
  const name = ts.isImportSpecifier(imported) ? (imported.propertyName ?? imported.name).text : member ? member.name.text : 'default';
  return { name, module: source.startsWith('.') ? null : source, ambient: false };
}

export function calleeOf(file: MoldFile, written: Expression): Callee {
  const { ts, checker } = file;
  const node = bare(ts, written);
  const declaration: Declaration | undefined = ts.isCallExpression(node)
    ? checker.getResolvedSignature(node)?.declaration as Declaration | undefined
    : resolvedOf(file, checker.getSymbolAtLocation(node))?.getDeclarations()?.[0];
  if (declaration?.getSourceFile()) {
    const origin = declaration.getSourceFile().fileName.replaceAll('\\', '/');
    const module = TS_LIB.test(origin) ? null : /^.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(origin)?.[1] ?? null;
    return { name: declarationName(file, declaration), module, ambient: false };
  }
  return importedCallee(file, ts.isCallExpression(node) ? node.expression : node);
}

const isRawInject = (callee: Callee): boolean => {
  if (callee.name === null) return false;
  if (callee.module !== null) return INJECT_NAME.test(callee.name);
  return callee.ambient && RAW_NAMES.has(callee.name);
};

/** The `T` of a call whose type is `TypedParameterDecorator<T>`, else null. */
function injectedTypeOf(file: MoldFile, call: CallExpression): Type | null {
  const type = file.checker.getTypeAtLocation(call);
  const [injected] = type.aliasTypeArguments ?? [];
  return type.aliasSymbol?.name === 'TypedParameterDecorator' && type.aliasTypeArguments?.length === 1 && injected ? injected : null;
}

/** The package the exported value a node names is declared by, else null. */
export function packageOfExport(file: MoldFile, written: Node): string | null {
  const { ts } = file;
  const node = bare(ts, written);
  const target = ts.isCallExpression(node) ? bare(ts, node.expression) : node;
  const symbol = resolvedOf(file, file.checker.getSymbolAtLocation(ts.isPropertyAccessExpression(target) ? target.name : target));
  for (const declaration of symbol?.getDeclarations() ?? []) {
    const module = packageOfDeclaration(file.context, declaration);
    if (module !== null) return module;
  }
  return null;
}

// -- injector-only ---------------------------------------------------------------------------------

/** A signature is resolved only for a callee whose symbol does not already fix another name. */
const canBeInject = (file: MoldFile, expression: Expression): boolean => mayName(file, expression, (name) => INJECT_NAME.test(name));

const injectorOnly: Mold = {
  id: 'injector-only',
  code: CODE,
  judge: (file) => {
    const { ts } = file;
    const owner = file.hfs.ownerOf(file.rel);
    const home = file.base.endsWith('.decorators.ts') && owner !== null && path.posix.dirname(file.rel) === owner;
    return {
      node: (node) => {
        if (ts.isDecorator(node)) {
          const expression = bare(ts, node.expression);
          if (!ts.isCallExpression(expression) && !ts.isIdentifier(expression)) return;
          if (!canBeInject(file, ts.isCallExpression(expression) ? expression.expression : expression)) return;
          const callee = calleeOf(file, expression);
          const written = callee.name ?? '';
          if (isRawInject(callee)) {
            file.report(node, `\`@${written}(...)\` is a raw injection decorator. Decorate the constructor parameter with the owner's \`Inject<Thing>()\` instead; the raw call belongs inside that injector in \`<owner>.decorators.ts\`.`);
            return;
          }
          if (!INJECT_NAME.test(written)) return;
          const target = node.parent;
          if (ts.isPropertyDeclaration(target) || ts.isMethodDeclaration(target) || ts.isConstructorDeclaration(target) || ts.isGetAccessorDeclaration(target) || ts.isSetAccessorDeclaration(target)) {
            file.report(node, `\`@${written}()\` decorates a class property. Injectors decorate constructor parameters only; move the dependency to a constructor parameter.`);
          } else if (ts.isParameter(target) && !ts.isConstructorDeclaration(target.parent)) {
            file.report(node, `\`@${written}()\` decorates a parameter that is not a constructor parameter. Injectors decorate constructor parameters only.`);
          }
          return;
        }
        if (home || !ts.isCallExpression(node) || ts.isDecorator(wrapped(ts, node).parent)) return;
        if (!canBeInject(file, node.expression)) return;
        const callee = calleeOf(file, node);
        if (isRawInject(callee)) file.report(node, `\`${callee.name}(...)\` is called outside a \`<owner>.decorators.ts\` at an owner root. Raw injection puts the token choice at every call site; write \`Inject<Thing>()\` once in the owner's decorators file (\`injector<T>(token)\`) and decorate the parameter with it.`);
      },
    };
  },
};

// -- infra-needs-injector --------------------------------------------------------------------------

/** Whether the container can construct the class: a Nest class decorator, or a decorated constructor parameter. */
function isContainerBuilt(file: MoldFile, constructor: ConstructorDeclaration): boolean {
  if (decoratorsOf(file.ts, constructor.parent).some((decorator) => packageOfExport(file, decorator.expression)?.startsWith('@nestjs/'))) return true;
  return constructor.parameters.some((parameter) => decoratorsOf(file.ts, parameter).length > 0);
}

function infraOriginOf(file: MoldFile, own: string | null, annotation: TypeNode): Origin | null {
  const origins = originsAt(file, annotation);
  // a language global augmented by a package is not infrastructure
  const isLanguageGlobal = (origin: Origin): boolean => origins.some((other) => other.name === origin.name && TS_LIB.test(other.file));
  return origins.find((origin) => {
    if (isLanguageGlobal(origin)) return false;
    if (origin.module !== null) return true;
    const rel = relOfOrigin(file, origin.file);
    if (own !== null && file.hfs.ownerOf(rel) === own) return false;
    const tier = file.hfs.tierOf(rel);
    return tier === 'platform' || tier === 'integrations';
  }) ?? null;
}

const carriesInjector = (file: MoldFile, parameter: ParameterDeclaration): boolean => decoratorsOf(file.ts, parameter).some((decorator) => {
  const expression = decoratorCall(file.ts, decorator).call;
  return expression !== null && (INJECT_NAME.test(calleeOf(file, expression).name ?? '') || injectedTypeOf(file, expression) !== null);
});

const infraNeedsInjector: Mold = {
  id: 'infra-needs-injector',
  code: CODE,
  judge: (file) => {
    const { ts } = file;
    const own = file.hfs.ownerOf(file.rel);
    return {
      node: (node) => {
        if (!ts.isConstructorDeclaration(node) || !isContainerBuilt(file, node)) return;
        for (const parameter of node.parameters) {
          if (!parameter.type) continue;
          const infra = infraOriginOf(file, own, parameter.type);
          if (!infra || carriesInjector(file, parameter)) continue;
          const rel = relOfOrigin(file, infra.file);
          const where = infra.module !== null ? `package ${infra.module}` : `${file.hfs.tierOf(rel)} ${path.posix.basename(file.hfs.ownerOf(rel) ?? '')}`;
          file.report(parameter.name, `\`${infra.name || parameter.type.getText(file.sourceFile)}\` is infrastructure (${where}) and is injected here without an injector. Decorate the parameter with the owner's \`Inject<Thing>()\`; only domain services and types of this owner are injected by class.`);
        }
      },
    };
  },
};

// -- the banned names of @nestjs/core --------------------------------------------------------------

const MODULE_REF_CALLS: ReadonlySet<string> = new Set(['get', 'resolve', 'create']);
const MODULE_REF_MESSAGE = '`ModuleRef` is a service locator that bypasses every injection rule. Inject the dependency through its `Inject<Thing>()` in the constructor; to break a constructor cycle, take `@InjectLazy(Token) private readonly x: LazyRef<T>` from `@starci/nest-kit` (with `lazyProvider(Token)`) and call `this.x.get()` in a method.';

const noModuleRef: Mold = {
  id: 'no-module-ref',
  code: CODE,
  judge: (file) => {
    const { ts } = file;
    const isModuleRef = (node: Node): boolean => originsAt(file, node).some((origin) => origin.name === 'ModuleRef' && origin.module === '@nestjs/core');
    const fromCore = (specifier: Node | undefined): boolean => Boolean(specifier && ts.isStringLiteral(specifier) && specifier.text === '@nestjs/core');
    return {
      node: (node) => {
        if (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) {
          const declaration = ts.isImportSpecifier(node) ? node.parent.parent.parent : node.parent.parent;
          if (fromCore((declaration as { moduleSpecifier?: Node }).moduleSpecifier) && (node.propertyName ?? node.name).text === 'ModuleRef') file.report(node, MODULE_REF_MESSAGE);
        } else if (ts.isTypeReferenceNode(node)) {
          const name = ts.isIdentifier(node.typeName) ? node.typeName.text : node.typeName.right.text;
          if (name === 'ModuleRef' && isModuleRef(node)) file.report(node, MODULE_REF_MESSAGE);
        } else if (ts.isCallExpression(node)) {
          const callee = bare(ts, node.expression);
          if (ts.isPropertyAccessExpression(callee) && MODULE_REF_CALLS.has(callee.name.text) && isModuleRef(callee.expression)) file.report(callee, MODULE_REF_MESSAGE);
          else if (ts.isElementAccessExpression(callee) && MODULE_REF_CALLS.has(textOfLiteral(ts, callee.argumentExpression) ?? '') && isModuleRef(callee.expression)) file.report(callee, MODULE_REF_MESSAGE);
        }
      },
    };
  },
};

const noForwardRef: Mold = {
  id: 'no-forward-ref',
  code: CODE,
  judge: (file) => {
    const { ts } = file;
    return {
      node: (node) => {
        // a signature is resolved only for a callee that can name it
        if (!ts.isCallExpression(node) || !mayName(file, node.expression, (name) => name === 'forwardRef')) return;
        const callee = calleeOf(file, node);
        if (callee.name === 'forwardRef' && (callee.module !== null || callee.ambient)) file.report(node, '`forwardRef(...)` hides an import or provider cycle. Break the cycle (move the shared part to a lower owner); it is a layering finding, not an injection detail.');
      },
    };
  },
};

// -- `be-infra-owner`: the HTTP port ----------------------------------------------------------------------------

const httpClientOnlyInIntegrations: Mold = {
  id: 'http-client-only-in-integrations',
  code: 'BE_INFRA_OWNER',
  judge: (file) => {
    const { ts, rel } = file;
    const slot = file.hfs.slotOf(rel);
    const root = file.hfs.ownerOf(rel);
    if (file.hfs.tierOf(rel) === 'integrations' || root?.split('/').slice(-2).join('/') === 'platform/http' || slot === 'be.tests.world' || slot?.startsWith('be.tests.world.')) return null;
    return {
      node: (node) => {
        if (!ts.isCallExpression(node)) return;
        const callee = bare(ts, node.expression);
        if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) return;
        if (!isOwnedOrigin(file.config, originsAt(file, callee.expression), 'HttpClient', 'http')) return;
        file.report(callee, `\`${callee.getText(file.sourceFile)}\` calls the \`HttpClient\` port of \`platform/http\` outside an integration. A provider (identity provider, mailer, payment, another service) is spoken to only by its \`integrations/<provider>\` client; call that integration's public API here.`);
      },
    };
  },
};

export const INJECTION_MOLDS: readonly Mold[] = [injectorOnly, infraNeedsInjector, noModuleRef, noForwardRef, httpClientOnlyInIntegrations];
