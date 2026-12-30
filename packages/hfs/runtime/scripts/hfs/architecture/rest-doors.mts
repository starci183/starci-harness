import type { ClassDeclaration, ClassExpression, Declaration, Decorator, Expression, MethodDeclaration, Node, ParameterDeclaration, Program, SourceFile, Symbol as TsSymbol, Type, TypeNode } from 'typescript';
import { canonical } from './config.mjs';
import type { ArchitectureConfig } from './config.mjs';
import { relativePath } from './typescript.mjs';
import type { TypeContext } from './type-context.mjs';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import { classesOf, moldSources, originsOfType, packageMoldSources, resolved, type MoldSource } from './mold-sources.mjs';
import { sourceLocation } from '../../lib/ts-ast.mjs';

/**
 * `be-rest-door-evidence` `rest-door-needs-a-reason` (BE_REST_DOOR_EVIDENCE) and `rest-route-declared` (BE_REST_ROUTE_UNDECLARED): in a back end
 * whose default door is GraphQL, a REST route has a declared place (an operation table) or a reason at the route. The two share
 * one reading of each route; bodies are read only for an excuse.
 */
export const REST_DOOR_RULE_IDS = ['BE_REST_DOOR_EVIDENCE'];
export const REST_ROUTE_RULE_IDS = ['BE_REST_ROUTE_UNDECLARED'];

const NEST = '@nestjs/common';
const ROUTES = ['Get', 'Post', 'Put', 'Patch', 'Delete', 'All', 'Options', 'Head', 'Sse'];
const READ_ROUTES = ['Get', 'Head'];
const WRITE_PARAMETERS = ['Body', 'Session', 'UploadedFile', 'UploadedFiles'];
const FILE_INTERCEPTORS = ['FileInterceptor', 'FilesInterceptor', 'AnyFilesInterceptor', 'FileFieldsInterceptor'];
const REST_REASONS = new Set(['Health', 'AuthHandshake', 'SignedWebhook', 'PodBearer']);
const CREDENTIAL_HEADERS = new Set(['authorization', 'cookie']);
const CREDENTIAL_MEMBERS = new Set(['authorization', 'cookie', 'cookies', 'signedCookies', 'session']);
const SSE_SLOT = 'be.feature.realtime.sse';
const DOOR_SLOTS = new Set(['be.feature.webhooks.http', 'be.feature.realtime.graphql', 'be.feature.realtime.websocket', SSE_SLOT]);
const SPEC = /\.(?:spec|e2e-spec|integration-spec|contract-spec)\.ts$/;

type Class = ClassDeclaration | ClassExpression;
interface Import { source: string; name: string }
/** One file being read, with its import bindings. */
interface File {
  config: ArchitectureConfig;
  context: TypeContext;
  source: MoldSource;
  imports: Map<string, Import>;
}

function importsOf(context: TypeContext, sourceFile: SourceFile): Map<string, Import> {
  const { ts } = context;
  const found = new Map<string, Import>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const source = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (clause?.name) found.set(clause.name.text, { source, name: 'default' });
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) found.set(bindings.name.text, { source, name: '*' });
    else if (bindings) for (const element of bindings.elements) found.set(element.name.text, { source, name: (element.propertyName ?? element.name).text });
  }
  return found;
}

/** Whether an expression is one of `names` exported by one of `sources`, renamed or through a namespace. */
function importedFrom(file: File, expression: Node | undefined, sources: string | readonly string[], names: string | readonly string[]): boolean {
  if (!expression) return false;
  const { ts } = file.context;
  const from = typeof sources === 'string' ? [sources] : sources;
  const wanted = typeof names === 'string' ? [names] : names;
  if (ts.isIdentifier(expression)) {
    const found = file.imports.get(expression.text);
    return found !== undefined && from.includes(found.source) && wanted.includes(found.name);
  }
  if (!ts.isPropertyAccessExpression(expression) || !ts.isIdentifier(expression.expression)) return false;
  const found = file.imports.get(expression.expression.text);
  return found?.name === '*' && from.includes(found.source) && wanted.includes(expression.name.text);
}

const decoratorsOf = (file: File, node: Node): readonly Decorator[] => (file.context.ts.canHaveDecorators(node) ? file.context.ts.getDecorators(node) ?? [] : []);
const calleeOf = (file: File, decorator: Decorator): Expression => (file.context.ts.isCallExpression(decorator.expression) ? decorator.expression.expression : decorator.expression);
const argumentsOf = (file: File, decorator: Decorator): readonly Expression[] => (file.context.ts.isCallExpression(decorator.expression) ? decorator.expression.arguments : []);
const isNest = (file: File, decorator: Decorator, names: string | readonly string[]): boolean => importedFrom(file, calleeOf(file, decorator), NEST, names);

/** The declarations a symbol stands for, after import and re-export aliases. */
const declarationsOf = (file: File, symbol: TsSymbol | undefined): readonly Declaration[] => resolved(file.context, file.source.checker, symbol)?.getDeclarations() ?? [];
const declarationsAt = (file: File, node: Node): readonly Declaration[] => declarationsOf(file, file.source.checker.getSymbolAtLocation(node));
const nameOf = (file: File, declaration: Node): string | null => {
  const name = (declaration as { name?: Node }).name;
  return name && (file.context.ts.isIdentifier(name) || file.context.ts.isStringLiteral(name)) ? name.text : null;
};
const relOf = (config: ArchitectureConfig, sourceFile: SourceFile): string => relativePath(config.root, canonical(sourceFile.fileName));
const slotOf = (config: ArchitectureConfig, rel: string): string | null => (rel.startsWith('..') ? null : config.hfs.classifyPath(rel).slot ?? null);
const ownerName = (config: ArchitectureConfig, rel: string): string | null => (rel.startsWith('..') ? null : config.hfs.ownerOf(rel)?.root.split('/').pop() ?? null);

/** A name exported by the app's domain identity capability, not a local one of the same spelling. A root package sees none. */
function identityExport(file: File, node: Node | undefined, name: string): boolean {
  if (!node || file.source.rel.startsWith('..')) return false;
  return declarationsAt(file, node).some((declaration) => {
    const rel = relOf(file.config, declaration.getSourceFile());
    return nameOf(file, declaration) === name && !rel.startsWith('..') && file.config.hfs.tierOf(rel) === 'domain' && ownerName(file.config, rel) === 'identity';
  });
}

/** Whether a symbol is `name` declared by the capability `platform/operations`. */
function operationsType(file: File, symbol: TsSymbol | undefined, name: string): boolean {
  if (file.source.rel.startsWith('..')) return false;
  return declarationsOf(file, symbol).some((declaration) => {
    const rel = relOf(file.config, declaration.getSourceFile());
    return nameOf(file, declaration) === name && slotOf(file.config, rel) === 'be.platform' && ownerName(file.config, rel) === 'operations';
  });
}

function keyText(file: File, node: Node | undefined): string | null {
  const { ts } = file.context;
  if (!node) return null;
  return ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isPrivateIdentifier(node) ? node.text : null;
}

/** The initializer of the `name:` member of a decorator's options object. */
function option(file: File, decorator: Decorator, name: string): Expression | undefined {
  const { ts } = file.context;
  const [options] = argumentsOf(file, decorator);
  if (!options || !ts.isObjectLiteralExpression(options)) return undefined;
  for (const property of options.properties) {
    if (ts.isPropertyAssignment(property) && keyText(file, property.name) === name) return property.initializer;
    if (ts.isShorthandPropertyAssignment(property) && property.name.text === name) return property.name;
  }
  return undefined;
}

/** The `PublicReason` member name of an `@Public({ reason })` of the identity capability, or null. */
function publicReason(file: File, decorator: Decorator): string | null {
  const { ts } = file.context;
  if (!identityExport(file, calleeOf(file, decorator), 'Public')) return null;
  const reason = option(file, decorator, 'reason');
  return reason && ts.isPropertyAccessExpression(reason) && identityExport(file, reason.expression, 'PublicReason') ? reason.name.text : null;
}

const literalText = (file: File, node: Node | undefined): string | null => (node && file.context.ts.isStringLiteral(node) ? node.text : null);
const namesCredentialHeader = (file: File, node: Node | undefined): boolean => CREDENTIAL_HEADERS.has(literalText(file, node)?.toLowerCase() ?? '');

const headerArgument = (file: File, parameter: ParameterDeclaration): (Expression | undefined)[] =>
  decoratorsOf(file, parameter).filter((decorator) => isNest(file, decorator, 'Headers')).map((decorator) => argumentsOf(file, decorator)[0]);

/** Whether one parameter of the route is `@Headers("authorization")`: the bearer reaches the door. */
const readsBearer = (file: File, method: MethodDeclaration): boolean =>
  method.parameters.some((parameter) => headerArgument(file, parameter).some((name) => literalText(file, name)?.toLowerCase() === 'authorization'));

/** Whether anything in the controller reads a visitor's credential. */
function readsCredential(file: File, controller: Class): boolean {
  const { ts } = file.context;
  let found = false;
  const visit = (node: Node): void => {
    if (ts.isPropertyAccessExpression(node) && CREDENTIAL_MEMBERS.has(node.name.text)) found = true;
    if (ts.isElementAccessExpression(node) && namesCredentialHeader(file, node.argumentExpression)) found = true;
    if (ts.isCallExpression(node) && node.arguments.some((argument) => namesCredentialHeader(file, argument))) found = true;
    ts.forEachChild(node, visit);
  };
  for (const member of controller.members) visit(member);
  return found;
}

/** A `@Public({ reason: PublicReason.PublicAsset })` door that keeps the promise of an anonymous asset: it reads, takes no credential and cannot write. */
function publicAsset(file: File, controller: Class, method: MethodDeclaration): boolean {
  const { ts } = file.context;
  if (![...decoratorsOf(file, method), ...decoratorsOf(file, controller)].some((decorator) => publicReason(file, decorator) === 'PublicAsset')) return false;
  const routes = decoratorsOf(file, method).filter((decorator) => isNest(file, decorator, ROUTES));
  if (routes.length === 0 || !routes.every((decorator) => isNest(file, decorator, READ_ROUTES))) return false;
  for (const parameter of method.parameters) {
    if (decoratorsOf(file, parameter).some((decorator) => isNest(file, decorator, WRITE_PARAMETERS))) return false;
    if (headerArgument(file, parameter).some((name) => name === undefined || namesCredentialHeader(file, name))) return false;
  }
  if (readsCredential(file, controller)) return false;
  const constructor = controller.members.find((member) => ts.isConstructorDeclaration(member));
  return !(constructor && ts.isConstructorDeclaration(constructor) ? constructor.parameters : []).some((parameter) =>
    originsOfType(file.context, file.source.checker, file.source.checker.getTypeAtLocation(parameter.name))
      .some((origin) => origin.module === '@nestjs/cqrs' && (origin.name === 'CommandBus' || origin.name === 'EventBus')));
}

/** Whether the method itself returns a stream of bytes; importing or mentioning a stream constructor proves nothing. */
function returnsBytes(file: File, method: MethodDeclaration): boolean {
  const { ts } = file.context;
  const seen = new Set<Node>();
  const isBytes = (expression: Node | undefined): boolean => {
    if (!expression || seen.has(expression)) return false;
    seen.add(expression);
    if (ts.isParenthesizedExpression(expression) || ts.isAwaitExpression(expression) || ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression) || ts.isNonNullExpression(expression)) return isBytes(expression.expression);
    if (ts.isNewExpression(expression) && importedFrom(file, expression.expression, NEST, 'StreamableFile')) return true;
    if (ts.isCallExpression(expression) && importedFrom(file, expression.expression, ['node:fs', 'fs'], 'createReadStream')) return true;
    if (!ts.isIdentifier(expression)) return false;
    return (file.source.checker.getSymbolAtLocation(expression)?.getDeclarations() ?? []).some((declaration) => {
      let holder: Node = declaration;
      while (ts.isBindingElement(holder)) holder = holder.parent.parent;
      return ts.isVariableDeclaration(holder) && isBytes(holder.initializer);
    });
  };
  let found = false;
  const visit = (node: Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && isBytes(node.expression)) found = true;
    ts.forEachChild(node, visit);
  };
  if (method.body) visit(method.body);
  return found;
}

/** What one program declares, read once: the operation tables, and the owners that declare a `CredentialGuard`. */
const tablesOfProgram = new WeakMap<Program, Set<Type>>();
const guardsOfProgram = new WeakMap<Program, Map<string, boolean>>();

/** The types of the non-empty tables `defineOperations` of `platform/operations` makes anywhere in the program outside specs. */
function declaredTables(file: File): Set<Type> {
  const { ts } = file.context;
  const { program, checker } = file.source;
  const known = tablesOfProgram.get(program);
  if (known) return known;
  const found = new Set<Type>();
  tablesOfProgram.set(program, found);
  const visit = (node: Node): void => {
    if (ts.isCallExpression(node) && operationsType(file, checker.getSymbolAtLocation(node.expression), 'defineOperations')) {
      const table = checker.getTypeAtLocation(node);
      if (checker.getPropertiesOfType(table).length > 0) found.add(table);
    }
    ts.forEachChild(node, visit);
  };
  for (const sourceFile of program.getSourceFiles()) {
    const rel = relOf(file.config, sourceFile);
    if (!sourceFile.isDeclarationFile && !SPEC.test(rel) && slotOf(file.config, rel)) visit(sourceFile);
  }
  return found;
}

/** The canon alias a type annotation names (`OperationRequest`, `OperationReply`) with the type of its table argument. */
function reference(file: File, annotation: TypeNode | undefined): { name: string; table: Type | null } | null {
  const { ts } = file.context;
  if (!annotation || !ts.isTypeReferenceNode(annotation)) return null;
  const { checker } = file.source;
  const symbol = checker.getSymbolAtLocation(annotation.typeName);
  const name = ['OperationRequest', 'OperationReply'].find((wanted) => operationsType(file, symbol, wanted));
  if (!name) return null;
  const argument = annotation.typeArguments?.[0];
  return { name, table: argument ? checker.getTypeFromTypeNode(argument) : null };
}

/** Whether the route takes `OperationRequest<Table>` and answers `OperationReply<Table>` of one declared table. */
function declaredRoute(file: File, method: MethodDeclaration): boolean {
  const { ts } = file.context;
  const bodies = method.parameters.filter((parameter) => decoratorsOf(file, parameter).some((decorator) => isNest(file, decorator, 'Body')));
  const request = bodies.map((parameter) => reference(file, parameter.type)).find((found) => found?.name === 'OperationRequest');
  if (!request?.table) return false;
  let answer = method.type;
  if (answer && ts.isTypeReferenceNode(answer) && ts.isIdentifier(answer.typeName) && answer.typeName.text === 'Promise') answer = answer.typeArguments?.[0];
  const reply = reference(file, answer);
  return reply?.name === 'OperationReply' && request.table === reply.table && declaredTables(file).has(request.table);
}

/** Whether the capability that declares this `Credential` also declares the `CredentialGuard` that checks it. */
function credentialGuarded(file: File, callee: Node): boolean {
  const { ts } = file.context;
  const { program, checker } = file.source;
  const home = declarationsAt(file, callee).find((declaration) => nameOf(file, declaration) === 'Credential');
  const owner = home && file.config.hfs.ownerOf(relOf(file.config, home.getSourceFile()))?.root;
  if (!owner) return false;
  const known = guardsOfProgram.get(program) ?? new Map<string, boolean>();
  guardsOfProgram.set(program, known);
  let found = known.get(owner);
  if (found === undefined) {
    const activates = (node: ClassDeclaration): boolean => (node.heritageClauses ?? []).some((clause) => clause.token === ts.SyntaxKind.ImplementsKeyword && clause.types.some((type) =>
      declarationsOf(file, checker.getSymbolAtLocation(type.expression)).some((declaration) => nameOf(file, declaration) === 'CanActivate' && /[\\/]@nestjs[\\/]common[\\/]/.test(declaration.getSourceFile().fileName))));
    found = program.getSourceFiles().some((sourceFile) => {
      if (sourceFile.isDeclarationFile) return false;
      const rel = relOf(file.config, sourceFile);
      return !rel.startsWith('..') && file.config.hfs.ownerOf(rel)?.root === owner
        && sourceFile.statements.some((statement) => ts.isClassDeclaration(statement) && statement.name?.text === 'CredentialGuard' && activates(statement));
    });
    known.set(owner, found);
  }
  return found;
}

/** Whether the route, or its controller, carries `@Credential({ kind: "<literal>" })` of a guarded identity capability. */
function credential(file: File, controller: Class, method: MethodDeclaration): boolean {
  return [...decoratorsOf(file, method), ...decoratorsOf(file, controller)].some((decorator) => {
    const callee = calleeOf(file, decorator);
    return identityExport(file, callee, 'Credential') && Boolean(literalText(file, option(file, decorator, 'kind'))) && credentialGuarded(file, callee);
  });
}

/** A reason at the route: what makes it a door GraphQL cannot be. */
function excused(file: File, controller: Class, method: MethodDeclaration): boolean {
  const { ts } = file.context;
  if (credential(file, controller, method) || publicAsset(file, controller, method)) return true;
  const inSse = slotOf(file.config, file.source.rel) === SSE_SLOT;
  for (const decorator of decoratorsOf(file, method)) {
    if ((inSse && isNest(file, decorator, 'Sse')) || isNest(file, decorator, 'Redirect')) return true;
    const reason = publicReason(file, decorator);
    if (reason !== null && REST_REASONS.has(reason) && (reason !== 'PodBearer' || readsBearer(file, method))) return true;
    if (isNest(file, decorator, 'UseInterceptors') && argumentsOf(file, decorator).some((argument) => ts.isCallExpression(argument)
      && importedFrom(file, argument.expression, '@nestjs/platform-express', FILE_INTERCEPTORS))) return true;
  }
  return returnsBytes(file, method);
}

/* -- which back ends serve controllers by contract ---------------------------------------------------------------- */

interface App { name: string; kind: string; contract?: string; transports?: readonly string[] }
const reachOfProgram = new WeakMap<Program, Map<string, boolean>>();

function importedSources(context: TypeContext, source: MoldSource, sourceFile: SourceFile): SourceFile[] {
  const { ts } = context;
  const { checker } = source;
  const targets: SourceFile[] = [];
  const own = (symbol: TsSymbol | undefined): SourceFile[] => (symbol?.getDeclarations() ?? []).map((declaration) => declaration.getSourceFile()).filter((target) => !target.isDeclarationFile);
  const whole = (specifier: Expression): void => { targets.push(...own(checker.getSymbolAtLocation(specifier))); };
  const named = (node: Node, specifier: Expression): void => {
    const found = own(resolved(context, checker, checker.getSymbolAtLocation(node)));
    if (found.length) targets.push(...found);
    else whole(specifier);
  };
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.importClause;
      if (!clause) { whole(statement.moduleSpecifier); continue; }
      if (clause.isTypeOnly) continue;
      if (clause.name) named(clause.name, statement.moduleSpecifier);
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) whole(statement.moduleSpecifier);
      else if (bindings) for (const element of bindings.elements) if (!element.isTypeOnly) named(element.name, statement.moduleSpecifier);
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier) && !statement.isTypeOnly) {
      const clause = statement.exportClause;
      if (!clause || ts.isNamespaceExport(clause)) whole(statement.moduleSpecifier);
      else for (const element of clause.elements) if (!element.isTypeOnly) named(element.name, statement.moduleSpecifier);
    }
  }
  return targets;
}

/** Whether `apps/<app>/src/**` reaches a file through itself and the file's feature. */
function reaches(file: File, app: string, feature: string): boolean {
  const { program } = file.source;
  const prefix = `apps/${app}/src/`;
  const queue = program.getSourceFiles().filter((sourceFile) => !sourceFile.isDeclarationFile && relOf(file.config, sourceFile).startsWith(prefix));
  const visited = new Set(queue.map((sourceFile) => relOf(file.config, sourceFile)));
  for (let current = queue.shift(); current; current = queue.shift()) {
    for (const next of importedSources(file.context, file.source, current)) {
      const rel = relOf(file.config, next);
      if (rel === file.source.rel) return true;
      if (visited.has(rel) || !(rel.startsWith(prefix) || rel.startsWith(`src/${feature}/`) || rel.startsWith(`${feature}/`))) continue;
      visited.add(rel);
      queue.push(next);
    }
  }
  return false;
}

/** An app whose controllers answer operations: an `api` app, or a `server` app with the http or graphql transport. A webhooks door is no contract. */
const servesOperations = (app: App): boolean => app.kind === 'api' || (app.kind === 'server' && (app.transports ?? []).some((transport) => transport === 'http' || transport === 'graphql'));

/** Whether only `contract: "rest"` apps serve this file (contexts/code/be/transport/contract-kind.yaml): its controllers are then its default doors. */
function servedOnlyByRest(file: File): boolean {
  const apps = (file.config.hfs.repo as unknown as { apps: readonly App[] }).apps;
  const http = apps.filter(servesOperations);
  const rest = http.filter((app) => app.contract === 'rest');
  if (rest.length === 0) return false;
  if (rest.length === http.length) return true;
  const { rel } = file.source;
  if (rest.some((app) => rel.startsWith(`apps/${app.name}/src/`))) return true;
  const feature = /^(?:src\/)?(features\/api\/[^/]+)\/transport\/http\//.exec(rel)?.[1];
  if (!feature) return false;
  const known = reachOfProgram.get(file.source.program) ?? new Map<string, boolean>();
  reachOfProgram.set(file.source.program, known);
  let found = known.get(rel);
  if (found === undefined) {
    found = rest.some((app) => reaches(file, app.name, feature)) && !http.some((app) => app.contract !== 'rest' && reaches(file, app.name, feature));
    known.set(rel, found);
  }
  return found;
}

/* -- the one reading of the routes -------------------------------------------------------------------------------- */

const readingOfRun = new WeakMap<TypeContext, Map<string, { door: ArchitectureViolation[]; table: ArchitectureViolation[]; files: number }>>();

const DOOR_MESSAGE = 'This REST route shows none of the reasons a door may not be GraphQL: a route-level probe, auth handshake or signed webhook (`@Public({ reason: PublicReason.X })`), a pod bearer (`@Public({ reason: PublicReason.PodBearer })` on a route that reads `@Headers("authorization")`), a public asset (`@Public({ reason: PublicReason.PublicAsset })` on the route or controller of a `@Get`/`@Head` route with no body, no `Authorization` or cookie read and no `CommandBus`/`EventBus` injected), a byte transfer, an OAuth redirect, an event stream (`@Sse` in the sse slot of a realtime channel) or a declared public v1 operation table. A plain JSON read belongs in the GraphQL schema, where the client already is.';
const TABLE_MESSAGE = 'This REST route is absent from the app\'s defineOperations table. Serve public v1 JSON through @Body() request: OperationRequest<Table> and Promise<OperationReply<Table>> of the same declared table; otherwise expose it through GraphQL.';

function reading(config: ArchitectureConfig, context: TypeContext): { door: ArchitectureViolation[]; table: ArchitectureViolation[]; files: number } {
  const byRoot = readingOfRun.get(context) ?? new Map();
  readingOfRun.set(context, byRoot);
  const known = byRoot.get(config.root);
  if (known) return known;
  const { ts } = context;
  const found = { door: [] as ArchitectureViolation[], table: [] as ArchitectureViolation[], files: 0 };
  byRoot.set(config.root, found);
  for (const source of [...moldSources(config, context), ...packageMoldSources(config, context)]) {
    // A route needs Nest's `Controller`, which the file has to import by that name or through a namespace.
    if (!source.text.includes('Controller')) continue;
    const file: File = { config, context, source, imports: importsOf(context, source.sourceFile) };
    const slot = slotOf(config, source.rel);
    const inTransport = slot !== null && (slot.startsWith('be.transport.') || DOOR_SLOTS.has(slot));
    let rest: boolean | undefined;
    for (const controller of classesOf(context, source)) {
      if (!decoratorsOf(file, controller).some((decorator) => isNest(file, decorator, 'Controller'))) continue;
      for (const method of controller.members) {
        if (!ts.isMethodDeclaration(method) || !method.body || method.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword)) continue;
        const route = decoratorsOf(file, method).find((decorator) => isNest(file, decorator, ROUTES));
        if (!route) continue;
        if ((rest ??= servedOnlyByRest(file))) continue;
        if (excused(file, controller, method) || declaredRoute(file, method)) continue;
        const at = (rule: string, node: Node, message: string): ArchitectureViolation => ({ ruleId: rule, path: source.rel, ...sourceLocation(source.sourceFile, node), message });
        if (ts.isClassDeclaration(controller)) found.door.push(at('BE_REST_DOOR_EVIDENCE', route, DOOR_MESSAGE));
        if (inTransport) found.table.push(at('BE_REST_ROUTE_UNDECLARED', method.name, TABLE_MESSAGE));
      }
    }
    found.files += 1;
  }
  return found;
}

export function checkRestDoorReason({ config, context }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; files: number } } {
  const found = reading(config as ArchitectureConfig, context as TypeContext);
  return { violations: found.door, coverage: { status: 'checked', files: found.files } };
}

export function checkRestRouteDeclared({ config, context }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; files: number } } {
  const found = reading(config as ArchitectureConfig, context as TypeContext);
  return { violations: found.table, coverage: { status: 'checked', files: found.files } };
}
