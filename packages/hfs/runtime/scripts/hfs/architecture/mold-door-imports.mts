// The molds of who may import or declare what, for the door, cli, event, logging, auth, upload and test rules: the import half of each canon
// rule, under the same finding code. What the code does inside a function stays with the lint rule of the same name.
import path from 'node:path';
import type { ClassDeclaration, ClassExpression, ConstructorDeclaration, Node, TypeNode } from 'typescript';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import type { ArchitectureConfig } from './config.mjs';
import type { TypeContext } from './type-context.mjs';
import { isPlatformOwner, resolved, type MoldSource } from './mold-sources.mjs';
import {
  doorSources, argumentsOf, bare, calleeOf, eventBusOf, mayBePackage, decoratorsOf, importOf, isImportedFrom, isPackageType, moduleRef, originsOfNode, placeOf, reporter, specifierTargets, walkFile,
  type ModuleRef, type Place,
} from './mold-door.mjs';

export const DOOR_IMPORTS_RULE_IDS = ['BE_TRANSPORT_SHAPE', 'BE_DEFAULT_DENY', 'BE_AUTH_JWT_OWN_JWKS', 'BE_LOGGER_REQUIRED', 'BE_SPEC_QUALITY', 'BE_TEST_TOPOLOGY', 'BE_CLI_CLIENT_BOUNDARY', 'BE_CLI_OWNER', 'BE_UPLOAD_BUFFERED', 'BE_CQRS_SHAPE'];

const CONTROLLER_SLOTS = ['be.transport.http', 'be.feature.webhooks.http', 'be.feature.realtime.sse'];
const CAPABILITY_TIERS = ['domain', 'platform', 'integrations'];
const FORBIDDEN_JOSE = ['createRemoteJWKSet', 'decodeJwt', 'decodeProtectedHeader', 'jwtVerify'];
const FRAMEWORK_LOGGERS = ['Logger', 'ConsoleLogger'];
const PROVIDER_PACKAGES = /^(?:@anthropic-ai\/|openai$|openai\/|ollama$|@google\/generative-ai|@google\/genai|@mistralai\/|cohere-ai)/;
const CONTAINER_PACKAGES = /^(?:testcontainers|@testcontainers\/[a-z0-9-]+)$/;
const OUTSIDE_WORLD = ['be.tests.fixtures', 'be.tests.integration', 'be.tests.e2e', 'be.tests.contract'];
const CLIENT_CLI_SLOTS = ['be.app.client-cli', 'be.client-cli'];
const CLI_OWNER_SLOTS = ['be.app.cli', 'be.cli', ...CLIENT_CLI_SLOTS];
const FOREIGN_PARSERS = ['commander', 'yargs', 'yargs/yargs', 'yargs/helpers', 'minimist'];
const SERVER_TIERS = ['domain', 'events', 'queues', 'projections'];
const DATABASE_LIBRARIES = ['typeorm', '@nestjs/typeorm', 'pg'];
const UPLOAD_PACKAGES = ['multer', 'express-fileupload', 'graphql-upload', 'graphql-upload-minimal', '@fastify/multipart', 'fastify-multipart', 'busboy', 'formidable', 'multiparty', 'connect-multiparty'];
const NEST_UPLOADS: Readonly<Record<string, readonly string[]>> = {
  '@nestjs/common': ['UploadedFile', 'UploadedFiles'],
  '@nestjs/platform-express': ['MulterModule', 'FileInterceptor', 'FilesInterceptor', 'AnyFilesInterceptor', 'FileFieldsInterceptor'],
};
const CQRS = '@nestjs/cqrs';
const BUS_TYPES = ['CommandBus', 'QueryBus', 'EventBus'];
const under = (value: string, names: readonly string[]): boolean => names.some((name) => value === name || value.startsWith(`${name}/`));

interface Judge {
  config: ArchitectureConfig;
  context: TypeContext;
  source: MoldSource;
  place: Place;
  report: ReturnType<typeof reporter>;
}

/** transport-is-thin, the injection half: a transport class injects only the bus (plus the request locale in a REST door). */
function judgeDoorInjection({ config, context, source, place, report }: Judge, node: ClassDeclaration): void {
  const { ts } = context;
  if (decoratorsOf(context, node).some((decorator) => isImportedFrom(context, calleeOf(context, decorator), ['@nestjs/common'], ['Module']))) return;
  // A bus written as imported from @nestjs/cqrs is the bus where the package cannot be resolved: what was not seen is not reported.
  const written = (type: TypeNode): boolean => ts.isTypeReferenceNode(type) && isImportedFrom(context, type.typeName, [CQRS], ['CommandBus', 'QueryBus']);
  const allowed = (type: TypeNode | undefined): boolean => Boolean(type) && (written(type as TypeNode) || originsOfNode(context, source.checker, type as TypeNode).some((origin) =>
    (origin.module === '@nestjs/cqrs' && (origin.name === 'CommandBus' || origin.name === 'QueryBus'))
    || (origin.name === 'RequestLocale' && place.slot === 'be.transport.http' && isPlatformOwner(config, path.relative(config.root, origin.file).replaceAll('\\', '/'), 'i18n'))));
  const injects = (decorated: Node): boolean => decoratorsOf(context, decorated).some((decorator) => {
    const callee = calleeOf(context, decorator);
    if (!ts.isIdentifier(callee)) return false;
    const found = importOf(context, callee);
    if ((found?.source === '@nestjs/common' && found.imported === 'Inject') || found?.source === '@nestjs/typeorm') return true;
    return (resolved(context, source.checker, source.checker.getSymbolAtLocation(callee))?.getDeclarations() ?? []).some((declaration) => declaration.getSourceFile().fileName.endsWith('.decorators.ts'));
  });
  const members = [
    ...(node.members.find((member): member is ConstructorDeclaration => ts.isConstructorDeclaration(member))?.parameters ?? []),
    ...node.members.filter((member) => ts.isPropertyDeclaration(member) && injects(member)),
  ];
  for (const member of members) {
    if (allowed((member as { type?: TypeNode }).type)) continue;
    report('BE_TRANSPORT_SHAPE', 'transport-is-thin', member, `\`${member.getText(source.sourceFile)}\` is injected into a transport class. A door maps its input and dispatches: it injects only \`CommandBus\` and \`QueryBus\` (plus \`RequestLocale\` in a REST door).`);
  }
}

/** The name the guard rules read off a type or expression node. */
const nameOfNode = (context: TypeContext, written: Node | undefined): string | undefined => {
  const { ts } = context;
  const node = bare(context, written);
  if (!node) return undefined;
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isQualifiedName(node)) return node.right.text;
  return ts.isPropertyAccessExpression(node) ? node.name.text : undefined;
};

/** no-guard-injects-guard: a guard class takes no guard in its constructor. */
function judgeGuard({ context, source, report }: Judge, node: ClassDeclaration | ClassExpression): void {
  const { ts } = context;
  const guard = /Guard$/.test(node.name?.text ?? '') || (node.heritageClauses ?? []).some((clause) => clause.token === ts.SyntaxKind.ImplementsKeyword
    && clause.types.some((item) => nameOfNode(context, item.expression) === 'CanActivate'));
  if (!guard) return;
  const namesGuard = (type: TypeNode | undefined): boolean => {
    if (!type) return false;
    if (ts.isTypeReferenceNode(type)) {
      const name = nameOfNode(context, type.typeName);
      return name === 'CanActivate' || /Guard$/.test(name ?? '') || (type.typeArguments?.some(namesGuard) ?? false);
    }
    return (ts.isUnionTypeNode(type) || ts.isIntersectionTypeNode(type)) && type.types.some(namesGuard);
  };
  const constructor = node.members.find((member): member is ConstructorDeclaration => ts.isConstructorDeclaration(member));
  for (const parameter of constructor?.parameters ?? []) {
    const token = decoratorsOf(context, parameter).some((decorator) => argumentsOf(context, decorator)
      .some((argument) => /Guard$/.test(nameOfNode(context, argument) ?? '')));
    if (token || namesGuard(parameter.type)) report('BE_DEFAULT_DENY', 'no-guard-injects-guard', parameter, `A guard must not inject another guard (found a \`${parameter.name.getText(source.sourceFile)}\` constructor parameter).`);
  }
}

/** door-lives-in-features, no-auth-use-guards and the logger base class: judged on the node that carries the decorator or heritage. */
function judgeDeclaration(judge: Judge, node: Node): void {
  const { config, context, source, place, report } = judge;
  const { ts } = context;
  for (const decorator of decoratorsOf(context, node)) {
    const callee = calleeOf(context, decorator);
    if (!CONTROLLER_SLOTS.includes(place.slot ?? '') && isImportedFrom(context, callee, ['@nestjs/common'], ['Controller'])) {
      report('BE_TRANSPORT_SHAPE', 'door-lives-in-features', decorator, `A \`@Controller\` belongs in the \`transport/http\` slot of a feature (or the webhook or sse door slot of its kind); this file is in slot \`${place.slot ?? 'none'}\`.`);
    }
    const binding = importOf(context, callee);
    const namespace = ts.isPropertyAccessExpression(callee) && callee.name.text === 'UseGuards' && importOf(context, callee.expression)?.imported === '*';
    if (namespace || (ts.isIdentifier(callee) && (callee.text === 'UseGuards' || binding?.imported === 'UseGuards'))) {
      report('BE_DEFAULT_DENY', 'no-auth-use-guards', decorator, '`@UseGuards(...)` picks a guard per door, so a door can forget it. Authentication and authorization are the global `APP_GUARD` chain.');
    }
  }
  if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
    judgeGuard(judge, node);
    if (ts.isClassDeclaration(node) && place.slot?.startsWith('be.transport.')) judgeDoorInjection(judge, node);
    const base = node.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
    if (!base) return;
    if (!isPlatformOwner(config, source.rel, 'logging') && mayBePackage(context, source, base) && isPackageType(context, source.checker, base, FRAMEWORK_LOGGERS, '@nestjs/common')) {
      report('BE_LOGGER_REQUIRED', 'no-framework-logger', base, 'This class extends the framework logger. Implement the `Logger` port of `platform/logging` instead.');
    }
    for (const [module, classes] of Object.entries(eventBusOf(config).classes)) {
      if (mayBePackage(context, source, base) && isPackageType(context, source.checker, base, classes, module)) report('BE_CQRS_SHAPE', 'no-event-bus', base, `\`${base.getText(source.sourceFile)}\` is extended here as an in-process event bus. Publish an event with \`eventBus.publish(event, tx)\` in the transaction instead.`);
    }
  }
}

/** The framework logger built through any spelling: typed unless the constructed name is a class of the app or a global. */
function judgeNew({ config, context, source, report }: Judge, node: Node): void {
  const { ts } = context;
  if (!ts.isNewExpression(node) || isPlatformOwner(config, source.rel, 'logging')) return;
  if (!mayBePackage(context, source, node.expression)) return;
  if (isPackageType(context, source.checker, node, FRAMEWORK_LOGGERS, '@nestjs/common')) {
    report('BE_LOGGER_REQUIRED', 'no-framework-logger', node, `\`new ${node.expression.getText(source.sourceFile)}(...)\` builds the framework logger. Inject the \`Logger\` port.`);
  }
}

/** The libraries and modules a file may name, by where it sits. */
function judgeModule(judge: Judge, ref: ModuleRef): void {
  const { config, context, source, place, report } = judge;
  const { ts } = context;
  const { node, value, names } = ref;
  const at = ref.specifier;
  const declaration = ts.isImportDeclaration(node) ? node : null;
  const named = declaration?.importClause?.namedBindings;
  const specifiers = named && ts.isNamedImports(named) ? [...named.elements] : [];

  if (CAPABILITY_TIERS.includes(place.tier ?? '')) {
    // What the specifier resolves to says where it points; one that resolves to nothing is read by its spelling.
    if (specifierTargets(context, source, config, ref).some((file) => config.hfs.tierOf(file) === 'feature')) report('BE_TRANSPORT_SHAPE', 'no-capability-imports-features', at, `\`${value}\` resolves into a feature, and this file is in tier \`${place.tier}\`. A capability is called by a door and stays ignorant of who calls it.`);
  }
  if (declaration && value === 'jose') {
    for (const element of specifiers) {
      const name = (element.propertyName ?? element.name).text;
      if (FORBIDDEN_JOSE.includes(name)) report('BE_AUTH_JWT_OWN_JWKS', 'own-jwks-only', element, `\`${name}\` of jose reads or verifies a token in the app. \`@starci/auth\` verifies the app's own access tokens.`);
    }
  }
  if (declaration && value === '@nestjs/common' && !isPlatformOwner(config, source.rel, 'logging')) {
    for (const element of specifiers) {
      const name = (element.propertyName ?? element.name).text;
      if (FRAMEWORK_LOGGERS.includes(name)) report('BE_LOGGER_REQUIRED', 'no-framework-logger', element, `\`${name}\` from \`@nestjs/common\` bypasses the \`Logger\` port of \`platform/logging\`.`);
    }
  }
  const e2e = source.rel.endsWith('.e2e-spec.ts');
  if (e2e && declaration && PROVIDER_PACKAGES.test(value)) report('BE_SPEC_QUALITY', 'no-model-call-in-e2e', node, `\`${value}\` reaches a model provider from an e2e. Point the model integration at the world's network fake.`);
  if (e2e && declaration && value === CQRS) {
    for (const element of specifiers) {
      const name = (element.propertyName ?? element.name).text;
      if (BUS_TYPES.includes(name)) report('BE_SPEC_QUALITY', 'e2e-uses-production-transport', element, `\`${name}\` is an internal dispatcher. Enter through GraphQL, HTTP, socket, broker or scheduler.`);
    }
  }
  if (CLIENT_CLI_SLOTS.includes(place.slot ?? '')) judgeClientCli(judge, ref);
  if (under(value, ['nest-commander'])) {
    if (!CLI_OWNER_SLOTS.includes(place.slot ?? '')) report('BE_CLI_OWNER', 'cli-owner', at, `\`nest-commander\` is imported outside a cli app and a cli feature root (this file is in slot \`${place.slot ?? 'none'}\`).`);
  } else if (FOREIGN_PARSERS.includes(value)) report('BE_CLI_OWNER', 'cli-owner', at, `\`${value}\` parses command-line arguments. A command line of the back end is a cli app on nest-commander.`);

  const upload = under(value, UPLOAD_PACKAGES) ? value : names.filter((name) => Object.entries(NEST_UPLOADS).some(([pkg, list]) => under(value, [pkg]) && list.includes(name))).join(', ');
  if (upload) report('BE_UPLOAD_BUFFERED', 'no-buffered-upload', at, `\`${upload}\` accepts multipart files in the API. Return a short-lived presigned PUT and send the file directly to storage.`);

  const members = Object.hasOwn(eventBusOf(config).imports, value) ? eventBusOf(config).imports[value] : undefined;
  if (members !== undefined) {
    for (const name of members.length === 0 ? [value] : names.filter((entry) => members.includes(entry))) {
      report('BE_CQRS_SHAPE', 'no-event-bus', members.length === 0 ? at : node, `\`${name}\` is an in-process event mechanism. Publish an event with \`eventBus.publish(event, tx)\` in the transaction instead.`);
    }
  }
  if (declaration && OUTSIDE_WORLD.includes(place.slot ?? '')) judgeTestInfra(judge, ref, specifiers);
}

/** cli-client-boundary: a client cli imports no server module, database capability, persistence or database library. */
function judgeClientCli({ config, context, source, report }: Judge, ref: ModuleRef): void {
  if (under(ref.value, DATABASE_LIBRARIES)) {
    report('BE_CLI_CLIENT_BOUNDARY', 'cli-client-boundary', ref.specifier, `\`${ref.value}\` is a database library. A client cli holds no database connection.`);
    return;
  }
  for (const target of specifierTargets(context, source, config, ref)) {
    const found = placeOf(config, target);
    const what = SERVER_TIERS.includes(found.tier ?? '') ? `a ${found.tier} module`
      : found.slot === 'be.persistence' ? 'a persistence folder'
        : found.bindings.capability === 'database' && found.tier === 'platform' ? 'the database capability' : null;
    if (what === null) continue;
    report('BE_CLI_CLIENT_BOUNDARY', 'cli-client-boundary', ref.specifier, `\`${ref.value}\` is ${what}. A client cli calls the server through an integration client.`);
    return;
  }
}

/** tests-infra-only-in-world, the import half: containers, the DataSource and the cli belong to src/tests/world. */
function judgeTestInfra({ config, context, source, report }: Judge, ref: ModuleRef, specifiers: import('typescript').ImportSpecifier[]): void {
  const { ts } = context;
  const node = ref.node as import('typescript').ImportDeclaration;
  const infra = 'This test imports infrastructure (testcontainers, typeorm\'s DataSource). It belongs to `src/tests/world`.';
  if (CONTAINER_PACKAGES.test(ref.value) || (ref.value === 'typeorm' && specifiers.some((element) => (element.propertyName ?? element.name).text === 'DataSource'))) {
    report('BE_TEST_TOPOLOGY', 'tests-infra-only-in-world', node, infra);
    return;
  }
  const clause = node.importClause;
  const bindings = clause?.namedBindings;
  const locals = [clause?.name, ...(bindings && ts.isNamespaceImport(bindings) ? [bindings.name] : specifiers.map((element) => element.name))];
  for (const local of locals) {
    if (!local) continue;
    const inCli = originsOfNode(context, source.checker, local).some((origin) => ['be.app.cli', 'be.cli'].includes(placeOf(config, path.relative(config.root, origin.file).replaceAll('\\', '/')).slot ?? ''));
    if (inCli) report('BE_TEST_TOPOLOGY', 'tests-infra-only-in-world', local, 'This test imports the cli. The schema is prepared once by `src/tests/world/global-setup.ts`.');
  }
}

export function checkDoorImports({ config, context: checked }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; files: number } } {
  const context = checked as TypeContext;
  const { ts } = context;
  const violations: ArchitectureViolation[] = [];
  const sources = doorSources(config, context);
  for (const source of sources) {
    const judge: Judge = { config, context, source, place: placeOf(config, source.rel), report: reporter(violations, source) };
    walkFile(context, source.sourceFile, (node) => {
      const ref = moduleRef(context, node);
      if (ref) judgeModule(judge, ref);
      judgeDeclaration(judge, node);
      judgeNew(judge, node);
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(bare(context, node.expression))) judgeCqrsNamespace(judge, node);
    });
  }
  return { violations, coverage: { status: 'checked', files: sources.length } };
}

/** no-event-bus: a bus name read off a namespace import of @nestjs/cqrs. */
function judgeCqrsNamespace({ config, context, report }: Judge, node: import('typescript').PropertyAccessExpression): void {
  const names = eventBusOf(config).imports[CQRS] ?? [];
  if (!names.includes(node.name.text)) return;
  const binding = importOf(context, node.expression);
  if (binding?.source === CQRS && binding.imported === '*') report('BE_CQRS_SHAPE', 'no-event-bus', node, `\`${node.name.text}\` is an in-process event mechanism.`);
}
