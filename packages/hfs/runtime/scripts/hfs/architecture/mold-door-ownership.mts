// The ownership molds: a library, a banned name of one, a global of the platform or an enum that only one place may use. They are judged by
// the place of the file, whatever the code then does with the value.
import path from 'node:path';
import type { CallExpression, Decorator, Expression, Identifier, Node, PropertyName } from 'typescript';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import type { ArchitectureConfig } from './config.mjs';
import type { TypeContext } from './type-context.mjs';
import { resolved, type MoldSource } from './mold-sources.mjs';
import { doorSources, argumentsOf, bare, eventBusOf, calleeOf, mayBePackage, decoratorsOf, importOf, isImportedFrom, originsOfNode, placeOf, reporter, walkFile, type Place } from './mold-door.mjs';
import { hasFlag } from '../../lib/ts-ast.mjs';

export const DOOR_OWNERSHIP_RULE_IDS = ['BE_CLI_OWNER', 'BE_TEST_TOPOLOGY', 'BE_SPEC_QUALITY', 'BE_UPLOAD_BUFFERED', 'BE_CQRS_SHAPE', 'BE_AI_KEY_CUSTODY', 'BE_AI_GATEWAY_CLIENT', 'BE_TRANSPORT_SHAPE', 'BE_DEFAULT_DENY'];

const OUTSIDE_WORLD = ['be.tests.fixtures', 'be.tests.integration', 'be.tests.e2e', 'be.tests.contract'];
const SCHEMA_CALLS = ['runMigrations', 'undoLastMigration', 'synchronize', 'dropDatabase', 'createSchema', 'showMigrations'];
const CONTAINER_PACKAGES = /^(?:testcontainers|@testcontainers\/[a-z0-9-]+)$/;
const BUS_TYPES = ['CommandBus', 'QueryBus', 'EventBus'];
const ACTOR_FILE = /\.(?:handler|consumer|job)\.ts$/;
const NEST_UPLOADS: Readonly<Record<string, readonly string[]>> = {
  '@nestjs/common': ['UploadedFile', 'UploadedFiles'],
  '@nestjs/platform-express': ['MulterModule', 'FileInterceptor', 'FilesInterceptor', 'AnyFilesInterceptor', 'FileFieldsInterceptor'],
};
const PROVIDER_KEYS = new Set(['OPENROUTER_API_KEY', 'OPENROUTER_KEY', 'OPENAI_API_KEY', 'OPENAI_KEY', 'ANTHROPIC_API_KEY', 'CLAUDE_API_KEY', 'GEMINI_API_KEY',
  'GOOGLE_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY', 'AZURE_OPENAI_API_KEY', 'MISTRAL_API_KEY', 'GROQ_API_KEY', 'DEEPSEEK_API_KEY', 'TOGETHER_API_KEY',
  'FIREWORKS_API_KEY', 'COHERE_API_KEY', 'XAI_API_KEY', 'PERPLEXITY_API_KEY', 'HUGGINGFACEHUB_API_KEY', 'HF_TOKEN'].flatMap((name) => [name, `${name}_FILE`]));
const LANGCHAIN = '@langchain/openai';
const GATEWAY_CLIENTS = ['ChatOpenAI', 'OpenAIEmbeddings'];
const JSON_SCALARS = ['GraphQLJSON', 'GraphQLJSONObject', 'JSON', 'JSONObject', 'JSONResolver', 'JSONObjectResolver'];
const KIND_DOOR_SLOTS = ['be.feature.webhooks.http', 'be.feature.realtime.graphql', 'be.feature.realtime.websocket', 'be.feature.realtime.sse'];

interface Judge {
  config: ArchitectureConfig;
  context: TypeContext;
  source: MoldSource;
  place: Place;
  base: string;
  report: ReturnType<typeof reporter>;
}

const relOf = ({ config }: Judge, file: string): string => path.relative(config.root, file).replaceAll('\\', '/');
const literalOf = ({ context }: Judge, written: Node | undefined): string | null => {
  const node = bare(context, written);
  return node && context.ts.isStringLiteralLike(node) ? node.text : null;
};
const nameOfProperty = ({ context }: Judge, name: PropertyName | undefined): string | null => {
  const { ts } = context;
  return name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) ? name.text : null;
};

/** `process` as the platform's global: not a name the file declares itself. */
function isProcess(judge: Judge, written: Node): boolean {
  const { context, source } = judge;
  const { ts } = context;
  const node = bare(context, written);
  if (ts.isPropertyAccessExpression(node)) {
    const object = bare(context, node.expression);
    return node.name.text === 'process' && ts.isIdentifier(object) && object.text === 'globalThis';
  }
  if (!ts.isIdentifier(node) || node.text !== 'process') return false;
  return !(source.checker.getSymbolAtLocation(node)?.declarations ?? []).some((declaration) => declaration.getSourceFile() === source.sourceFile);
}

/** `process.env`, as tests-infra-only-in-world reads it. */
const isProcessEnv = ({ context }: Judge, written: Node | undefined): boolean => {
  const node = bare(context, written);
  if (!node || !context.ts.isPropertyAccessExpression(node) || node.name.text !== 'env') return false;
  const object = bare(context, node.expression);
  return context.ts.isIdentifier(object) && object.text === 'process';
};
const isEnvMember = (judge: Judge, node: Node): boolean => {
  const { ts } = judge.context;
  const member = bare(judge.context, node);
  return (ts.isPropertyAccessExpression(member) || ts.isElementAccessExpression(member)) && isProcessEnv(judge, member.expression);
};

/** tests-infra-only-in-world: building the schema, starting a container and writing the environment belong to src/tests/world. */
function judgeTestInfra(judge: Judge, node: Node): void {
  const { context, source, place, report } = judge;
  const { ts } = context;
  if (!OUTSIDE_WORLD.includes(place.slot ?? '')) return;
  const say = (at: Node, message: string): void => report('BE_TEST_TOPOLOGY', 'tests-infra-only-in-world', at, message);
  const env = 'This test writes `process.env`. The environment is set once by `src/tests/world`.';
  const callee = ts.isCallExpression(node) ? bare(context, node.expression) : null;
  if (ts.isCallExpression(node) && callee && ts.isPropertyAccessExpression(callee)) {
    const { name } = callee;
    const expression = bare(context, callee.expression);
    if (ts.isIdentifier(expression) && expression.text === 'Object' && name.text === 'assign') {
      if (isProcessEnv(judge, node.arguments[0])) say(node, env);
    } else if (SCHEMA_CALLS.includes(name.text) && originsOfNode(context, source.checker, expression).some((origin) => origin.module === 'typeorm' && ['DataSource', 'QueryRunner', 'EntityManager'].includes(origin.name))) {
      say(node, `\`${name.text}\` builds or changes the schema outside \`src/tests/world\`.`);
    }
  }
  if (ts.isNewExpression(node) && mayBePackage(context, source, node.expression) && originsOfNode(context, source.checker, node.expression).some((origin) => origin.module && CONTAINER_PACKAGES.test(origin.module))) say(node, 'This test starts infrastructure. It belongs to `src/tests/world`.');
  if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment && isEnvMember(judge, node.left)) say(node, env);
  if (ts.isDeleteExpression(node) && isEnvMember(judge, node.expression)) say(node, env);
}

/** e2e-uses-production-transport: a flow never calls an internal dispatcher or an actor. */
function judgeActorCall(judge: Judge, node: CallExpression): void {
  const { context, source, base, report } = judge;
  const { ts } = context;
  const callee = bare(context, node.expression);
  if (!base.endsWith('.e2e-spec.ts') || !ts.isPropertyAccessExpression(callee)) return;
  const { name } = callee;
  const expression = bare(context, callee.expression);
  const origins = originsOfNode(context, source.checker, expression);
  const bus = origins.find((origin) => origin.module === '@nestjs/cqrs' && BUS_TYPES.includes(origin.name));
  if (bus) { report('BE_SPEC_QUALITY', 'e2e-uses-production-transport', name, `Calling \`.${name.text}()\` on a \`${bus.name}\` skips production routing. Enter through the transport.`); return; }
  const actor = origins.find((origin) => ACTOR_FILE.test(origin.file));
  if (actor) report('BE_SPEC_QUALITY', 'e2e-uses-production-transport', name, `Calling \`.${name.text}()\` on \`${actor.name}\`, declared in \`${path.posix.basename(actor.file)}\`, bypasses the transport and the broker that own it.`);
}

function judgeWorldShape(judge: Judge): void {
  const { context, source, place, report } = judge;
  const { ts } = context;
  const wants = place.slot === 'be.tests.integration' ? 'modules' : place.slot === 'be.tests.e2e' ? 'apps' : null;
  if (!wants) return;
  const say = (at: Node | null, message: string): void => report('BE_TEST_TOPOLOGY', 'test-world-shape', at, message);
  let seen = false;
  walkFile(context, source.sourceFile, (node) => {
    const called = ts.isCallExpression(node) ? bare(context, node.expression) : null;
    if (!ts.isCallExpression(node) || !called || !ts.isIdentifier(called) || called.text !== 'useTestWorld') return;
    seen = true;
    const options = bare(context, node.arguments[0]);
    const literal = 'The options of `useTestWorld(...)` must be one object literal with plain keys.';
    if (!options || !ts.isObjectLiteralExpression(options)) { say(node, literal); return; }
    const keys: string[] = [];
    for (const property of options.properties) {
      // A literal key, bracketed or not, says what it asks for; a computed name or a spread hides it.
      const key = ts.isSpreadAssignment(property) ? null : ts.isComputedPropertyName(property.name) ? literalOf(judge, property.name.expression) : nameOfProperty(judge, property.name);
      if (key === null) { say(property, literal); return; }
      keys.push(key);
    }
    if (wants === 'modules' ? !keys.includes('modules') : !keys.includes('apps') || keys.includes('modules')) say(node, `This spec must call \`useTestWorld({ ${wants} })\`.`);
  });
  if (!seen) say(null, 'This spec never calls `useTestWorld(...)`: integration and e2e specs run inside the one test world.');
}

/** The module a namespace value stands for at one read: a namespace import, a require or a dynamic import, through its plain writes. */
function namespaceSource(judge: Judge, expression: Expression | undefined, seen = new Set<Node>()): string | null {
  const { context, source } = judge;
  const { ts } = context;
  if (!expression || seen.has(expression)) return null;
  seen.add(expression);
  if (ts.isParenthesizedExpression(expression)) return namespaceSource(judge, expression.expression, seen);
  if (ts.isAwaitExpression(expression)) return namespaceSource(judge, expression.expression, seen);
  if (ts.isCallExpression(expression)) {
    const callee = bare(context, expression.expression);
    return callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require') ? literalOf(judge, expression.arguments[0]) : null;
  }
  if (!ts.isIdentifier(expression)) return null;
  const found = importOf(context, expression);
  if (found?.imported === '*') return found.source;
  const symbol = source.checker.getSymbolAtLocation(expression);
  const declaration = symbol?.declarations?.[0];
  if (!declaration || !ts.isVariableDeclaration(declaration) || !ts.isIdentifier(declaration.name)) return null;
  const writes: Identifier[] = [];
  walkFile(context, source.sourceFile, (node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      && ts.isIdentifier(bare(context, node.left)) && node.right.end <= expression.getStart() && source.checker.getSymbolAtLocation(bare(context, node.left)) === symbol) writes.push(bare(context, node.left) as Identifier);
  });
  const write = writes.at(-1);
  if (!write) return namespaceSource(judge, declaration.initializer, seen);
  let target: Node = write;
  while (ts.isParenthesizedExpression(target.parent)) target = target.parent;
  const assignment = target.parent;
  let block: Node = expression;
  while (block.parent && !ts.isSourceFile(block) && !ts.isBlock(block)) block = block.parent;
  if (!ts.isBinaryExpression(assignment) || assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken || !ts.isExpressionStatement(assignment.parent) || assignment.parent.parent !== block) return null;
  return namespaceSource(judge, assignment.right, seen);
}

/** no-buffered-upload: a Nest upload export read off a namespace object. */
function judgeUpload(judge: Judge, node: Node): void {
  const { context, report } = judge;
  const { ts } = context;
  const selected = (from: string | null, name: string | null): boolean => from !== null && name !== null
    && Object.entries(NEST_UPLOADS).some(([pkg, names]) => (from === pkg || from.startsWith(`${pkg}/`)) && names.includes(name));
  const say = (at: Node, name: string): void => report('BE_UPLOAD_BUFFERED', 'no-buffered-upload', at, `\`${name}\` accepts multipart files in the API.`);
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const name = ts.isPropertyAccessExpression(node) ? node.name.text : literalOf(judge, node.argumentExpression);
    if (name && Object.values(NEST_UPLOADS).some((names) => names.includes(name)) && selected(namespaceSource(judge, node.expression), name)) say(node, name);
  }
  if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)) {
    for (const element of node.name.elements) {
      const key = element.propertyName ?? element.name;
      const name = ts.isComputedPropertyName(key) ? literalOf(judge, key.expression) : ts.isIdentifier(key) || ts.isStringLiteralLike(key) ? key.text : null;
      if (name && Object.values(NEST_UPLOADS).some((names) => names.includes(name)) && selected(namespaceSource(judge, node.initializer), name)) say(element, name);
    }
  }
}

/** provider-key-custody: the names of the upstream keys, which only `integrations/ai-gateway` may write. */
function judgeNames(judge: Judge, node: Node): void {
  const { context, place, report } = judge;
  const { ts } = context;
  if (place.owner?.split('/').slice(-2).join('/') !== 'integrations/ai-gateway') {
    const provider = (at: Node, name: string | null): void => {
      if (name && PROVIDER_KEYS.has(name)) report('BE_AI_KEY_CUSTODY', 'provider-key-custody', at, `\`${name}\` is an upstream provider key, held only by \`integrations/ai-gateway\`.`);
    };
    if (ts.isStringLiteralLike(node)) provider(node, node.text);
    if (ts.isPropertyAccessExpression(node)) provider(node.name, node.name.text.replace(/^#/, ''));
    const method = ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) ? node : null;
    if (method && ts.isObjectLiteralExpression(method.parent)) provider(method.name, ts.isIdentifier(method.name) ? method.name.text : null);
    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) provider(node.name, ts.isIdentifier(node.name) ? node.name.text : null);
    if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
      const key = node.propertyName ?? node.name;
      provider(node, ts.isIdentifier(key) ? key.text : null);
    }
  }
}

/** The banned classes and scalars of libraries, and the public-reason enum a `@Public` must name. */
function judgeLibraryNames(judge: Judge, node: Node): void {
  const { config, context, source, place, report } = judge;
  const { ts } = context;
  if (ts.isNewExpression(node)) {
    const callee = bare(context, node.expression);
    const from = (value: string | undefined): boolean => value === LANGCHAIN || Boolean(value?.startsWith(`${LANGCHAIN}/`));
    const direct = ts.isIdentifier(callee) ? importOf(context, callee) : null;
    const namespace = ts.isPropertyAccessExpression(callee) ? importOf(context, callee.expression) : null;
    const name = direct && from(direct.source) ? direct.imported : namespace?.imported === '*' && from(namespace.source) && ts.isPropertyAccessExpression(callee) ? callee.name.text : null;
    if (name !== null && !GATEWAY_CLIENTS.includes(name)) report('BE_AI_GATEWAY_CLIENT', 'ai-client-through-gateway', node, `\`${name}\` of \`@langchain/openai\` is not a gateway client.`);
    for (const [module, classes] of Object.entries(eventBusOf(config).classes)) {
      if (mayBePackage(context, source, callee) && originsOfNode(context, source.checker, callee).some((origin) => origin.module === module && classes.includes(origin.name))) report('BE_CQRS_SHAPE', 'no-event-bus', node, `\`${callee.getText(source.sourceFile)}\` is constructed here as an in-process event bus.`);
    }
  }
  const door = (place.slot?.startsWith('be.transport.') ?? false) || KIND_DOOR_SLOTS.includes(place.slot ?? '');
  if (door && (ts.isImportSpecifier(node) || (ts.isImportClause(node) && node.name))) {
    const declaration = ts.findAncestor(node, ts.isImportDeclaration);
    const local = ts.isImportSpecifier(node) ? node.name : (node as import('typescript').ImportClause).name as Identifier;
    const imported = ts.isImportSpecifier(node) ? (node.propertyName ?? node.name).text : local.text;
    const from = declaration && ts.isStringLiteral(declaration.moduleSpecifier) ? declaration.moduleSpecifier.text : '';
    const declared = resolved(context, source.checker, source.checker.getSymbolAtLocation(local));
    const scalar = from === 'graphql-type-json' || (from === 'graphql-scalars' && JSON_SCALARS.includes(imported))
      || (declared !== undefined && (JSON_SCALARS.includes(declared.getName()) || declared.getName() === 'default')
        && (declared.getDeclarations() ?? []).some((entry) => /\/node_modules\/(?:graphql-type-json|graphql-scalars)\//.test(entry.getSourceFile().fileName)));
    if (scalar) report('BE_TRANSPORT_SHAPE', 'no-graphql-json', node, `\`${imported}\` is the free-form JSON scalar. An input or output of a door is a typed class.`);
  }
  if (!source.rel.endsWith('.d.ts') && ts.isIdentifier(node) && node.text === 'GraphQLJSON' && !ts.findAncestor(node, ts.isImportDeclaration)) {
    report('BE_DEFAULT_DENY', 'no-untyped-body', node, '`GraphQLJSON` tunnels untyped data through the schema.');
  }
  for (const decorator of decoratorsOf(context, node)) judgePublic(judge, decorator);
}

/** public-needs-reason: `@Public` names a member of the `PublicReason` enum of `domain/identity`. */
function judgePublic(judge: Judge, decorator: Decorator): void {
  const { context, source, report } = judge;
  const { ts } = context;
  if (source.rel.endsWith('.d.ts')) return;
  const callee = calleeOf(context, decorator);
  const named = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : null;
  if (named !== 'Public' && !isImportedFrom(context, callee, ['@modules/domain/identity'], ['Public'])) return;
  const argument = argumentsOf(context, decorator)[0];
  const property = argument && ts.isObjectLiteralExpression(argument)
    ? argument.properties.find((item) => (ts.isPropertyAssignment(item) || ts.isShorthandPropertyAssignment(item)) && nameOfProperty(judge, item.name) === 'reason') : undefined;
  const value = property && ts.isPropertyAssignment(property) ? bare(context, property.initializer) : property && ts.isShorthandPropertyAssignment(property) ? property.name : undefined;
  const type = value ? source.checker.getTypeAtLocation(value) : undefined;
  const parts = type ? (type.isUnion() ? type.types : [type]) : [];
  const owned = parts.length > 0 && parts.every((part) => {
    if (!hasFlag(part.flags, ts.TypeFlags.EnumLiteral)) return false;
    const declaration = part.getSymbol()?.declarations?.[0];
    if (!declaration || !ts.isEnumMember(declaration) || declaration.parent.name.text !== 'PublicReason') return false;
    const file = relOf(judge, declaration.getSourceFile().fileName);
    return judge.config.hfs.tierOf(file) === 'domain' && placeOf(judge.config, file).owner?.split('/').at(-1) === 'identity';
  });
  if (!owned) report('BE_DEFAULT_DENY', 'public-needs-reason', decorator, '`@Public()` needs `{ reason: PublicReason.X }` with a member of the `PublicReason` enum of `domain/identity`.');
}

export function checkDoorOwnership({ config, context: checked }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; files: number } } {
  const context = checked as TypeContext;
  const { ts } = context;
  const violations: ArchitectureViolation[] = [];
  const sources = doorSources(config, context);
  for (const source of sources) {
    const judge: Judge = { config, context, source, place: placeOf(config, source.rel), base: path.posix.basename(source.rel), report: reporter(violations, source) };
    const { text } = source.sourceFile;
    const uploads = Object.values(NEST_UPLOADS).some((names) => names.some((name) => text.includes(name)));
    judgeWorldShape(judge);
    walkFile(context, source.sourceFile, (node) => {
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'argv' && isProcess(judge, node.expression)) judge.report('BE_CLI_OWNER', 'cli-owner', node, '`process.argv` is read here. No back-end process parses its own arguments.');
      if (ts.isCallExpression(node)) judgeActorCall(judge, node);
      judgeTestInfra(judge, node);
      if (uploads) judgeUpload(judge, node);
      judgeNames(judge, node);
      judgeLibraryNames(judge, node);
    });
  }
  return { violations, coverage: { status: 'checked', files: sources.length } };
}
