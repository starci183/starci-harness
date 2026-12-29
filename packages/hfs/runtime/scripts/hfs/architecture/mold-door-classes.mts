// The molds of a CQRS message and handler, a cli command and a realtime door: which class a file of a kind declares, on which base,
// with which members and injected types. What a method body does stays with the lint rule of the same name.
import path from 'node:path';
import type { ClassDeclaration, ClassExpression, ClassElement, ConstructorDeclaration, Node, ParameterDeclaration, PropertyDeclaration, Type, TypeNode } from 'typescript';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import type { ArchitectureConfig } from './config.mjs';
import type { TypeContext } from './type-context.mjs';
import { isPlatformOwner, originsOfType, resolved, type MoldSource } from './mold-sources.mjs';
import { doorSources, calleeOf, decoratorsOf, importOf, isImportedFrom, bare, originsOfNode, placeOf, reporter, walkFile, type Place } from './mold-door.mjs';

export const DOOR_CLASSES_RULE_IDS = ['BE_CQRS_SHAPE', 'BE_CLI_COMMAND_SHAPE', 'BE_REALTIME_SHAPE', 'BE_REALTIME_WRITES'];

const APPLICATION = 'be.feature.application';
const APPLICATION_LAYER = [APPLICATION, 'be.feature.application.support'];
const CQRS = '@nestjs/cqrs';
const COMMANDER = 'nest-commander';
const CLI_FEATURE_SLOTS = ['be.cli', 'be.client-cli'];
const SSE_SLOT = 'be.feature.realtime.sse';
const DOOR_SLOTS = ['be.feature.realtime.graphql', 'be.feature.realtime.websocket', SSE_SLOT];
const HTTP_ROUTES = ['Get', 'Post', 'Put', 'Patch', 'Delete', 'All', 'Options', 'Head'];
const ROLES = {
  gateway: { door: ['@nestjs/websockets', 'WebSocketGateway'], operation: ['@nestjs/websockets', 'SubscribeMessage'], foreign: [['@nestjs/graphql', ['Query', 'Mutation', 'ResolveField', 'Subscription']], ['@nestjs/common', ['Controller']]] },
  subscription: { door: ['@nestjs/graphql', 'Resolver'], operation: ['@nestjs/graphql', 'Subscription'], foreign: [['@nestjs/graphql', ['Query', 'Mutation', 'ResolveField']], ['@nestjs/websockets', ['WebSocketGateway', 'SubscribeMessage']], ['@nestjs/common', ['Controller']]] },
  controller: { door: ['@nestjs/common', 'Controller'], operation: ['@nestjs/common', 'Sse'], foreign: [['@nestjs/graphql', ['Query', 'Mutation', 'ResolveField', 'Subscription', 'Resolver']], ['@nestjs/websockets', ['WebSocketGateway', 'SubscribeMessage']], ['@nestjs/common', HTTP_ROUTES]] },
} as const;

type Class = ClassDeclaration | ClassExpression;

interface Judge {
  config: ArchitectureConfig;
  context: TypeContext;
  source: MoldSource;
  place: Place;
  base: string;
  report: ReturnType<typeof reporter>;
}

/** Whether `node` carries the decorator `name` of one of `sources`. */
const carries = ({ context }: Judge, node: Node, sources: string, names: readonly string[]): boolean =>
  decoratorsOf(context, node).some((decorator) => isImportedFrom(context, calleeOf(context, decorator), [sources], names));

const constructorOf = ({ context }: Judge, node: Class): ConstructorDeclaration | undefined =>
  node.members.find((member): member is ConstructorDeclaration => context.ts.isConstructorDeclaration(member) && member.body !== undefined);

/** A method or accessor of the class spelled `name`; an abstract one declares no body to run. */
const methodNamed = ({ context }: Judge, node: Class, name: string): ClassElement | undefined => {
  const { ts } = context;
  return node.members.find((member) => {
    if (!(ts.isMethodDeclaration(member) || ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member))) return false;
    const key = ts.isComputedPropertyName(member.name) ? member.name.expression : member.name;
    return !(ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Abstract) && ts.isIdentifier(key) && key.text === name;
  });
};

const isSuperCall = (context: TypeContext, written: Node): boolean => {
  const call = bare(context, written);
  return context.ts.isCallExpression(call) && bare(context, call.expression).kind === context.ts.SyntaxKind.SuperKeyword;
};

const superOf = ({ context }: Judge, node: Class) =>
  node.heritageClauses?.find((clause) => clause.token === context.ts.SyntaxKind.ExtendsKeyword)?.types[0];

/** Every value injected into a class: constructor parameters and the decorated properties that inject. */
function injectedOf(judge: Judge, node: Class, anyDecorator: boolean): (ParameterDeclaration | PropertyDeclaration)[] {
  const { context, source } = judge;
  const { ts } = context;
  const injects = (member: ClassElement): boolean => decoratorsOf(context, member).some((decorator) => {
    if (anyDecorator) return true;
    const callee = calleeOf(context, decorator);
    if (!ts.isIdentifier(callee)) return false;
    const found = importOf(context, callee);
    if ((found?.source === '@nestjs/common' && found.imported === 'Inject') || found?.source === '@nestjs/typeorm') return true;
    return (resolved(context, source.checker, source.checker.getSymbolAtLocation(callee))?.getDeclarations() ?? []).some((declaration) => declaration.getSourceFile().fileName.endsWith('.decorators.ts'));
  });
  return [
    ...constructorOf(judge, node)?.parameters ?? [],
    ...node.members.filter((member): member is PropertyDeclaration => ts.isPropertyDeclaration(member) && injects(member)),
  ];
}

const fileOfOrigin = (judge: Judge, file: string): string => path.relative(judge.config.root, file).replaceAll('\\', '/');
const declaredBy = (judge: Judge, type: TypeNode | Node, name: string, capability: string): boolean =>
  originsOfNode(judge.context, judge.source.checker, type).some((origin) => origin.name === name && origin.module === null && isPlatformOwner(judge.config, fileOfOrigin(judge, origin.file), capability));

/** handler-overrides-process and handler-is-thin's dependency half: the base and collaborators of a command or query handler. */
function judgeHandler(judge: Judge, node: Class): void {
  const { context, source, place, report } = judge;
  const { ts } = context;
  if (place.slot !== APPLICATION || !carries(judge, node, CQRS, ['CommandHandler', 'QueryHandler'])) return;
  const name = node.name?.text ?? 'this handler';
  const execute = methodNamed(judge, node, 'execute');
  const seen = new Set<Type>();
  const reaches = (type: Type | undefined): boolean => {
    if (!type || seen.has(type)) return false;
    seen.add(type);
    const symbol = type.getSymbol();
    if (symbol?.getName() === 'ICQRSHandler' && (symbol.getDeclarations() ?? []).some((declaration) => isPlatformOwner(judge.config, fileOfOrigin(judge, declaration.getSourceFile().fileName), 'cqrs'))) return true;
    const target = ((type as { target?: Type }).target ?? type);
    return target.isClassOrInterface() && source.checker.getBaseTypes(target).some(reaches);
  };
  if (execute) report('BE_CQRS_SHAPE', 'handler-overrides-process', execute.name ?? execute, `\`${name}\` overrides \`execute\`, which takes it out of the template method in \`ICQRSHandler\`. Rename it to \`process\`.`);
  else if (!reaches(source.checker.getTypeAtLocation(node))) report('BE_CQRS_SHAPE', 'handler-overrides-process', node.name ?? node, `\`${name}\` is a command or query handler that does not extend the \`ICQRSHandler\` of \`platform/cqrs\`.`);
  else if (!methodNamed(judge, node, 'process')) {
    const declarations = source.checker.getPropertyOfType(source.checker.getTypeAtLocation(node), 'process')?.getDeclarations() ?? [];
    if (declarations.every((declaration) => (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Abstract) !== 0)) report('BE_CQRS_SHAPE', 'handler-overrides-process', node.name ?? node, `\`${name}\` extends \`ICQRSHandler\` but implements no \`process\`.`);
  }
  for (const member of injectedOf(judge, node, true)) {
    const type = member.type;
    const collaborator = Boolean(type) && originsOfNode(context, source.checker, type as TypeNode).some((origin) => origin.module === null
      && ((origin.name.endsWith('Service') && origin.file.endsWith('.service.ts')) || (origin.file.endsWith('.projection.ts') && placeOf(judge.config, fileOfOrigin(judge, origin.file)).slot === 'be.projections')));
    if (!collaborator && !(type && declaredBy(judge, type, 'Logger', 'logging'))) {
      report('BE_CQRS_SHAPE', 'handler-is-thin', member, `\`${member.getText(source.sourceFile)}\` is injected into a handler. A handler holds services or projections (and the template's Logger) and nothing else.`);
    }
  }
}

/** message-carries-params-only and message-typed-result: what a command or query file's class declares. */
function judgeMessage(judge: Judge, node: Class): void {
  const { context, place, base, report } = judge;
  const { ts } = context;
  const kind = base.endsWith('.command.ts') ? 'Command' : base.endsWith('.query.ts') ? 'Query' : null;
  if (kind === null || place.slot !== APPLICATION) return;
  const name = node.name?.text ?? 'this message';
  const constructor = constructorOf(judge, node);
  for (const member of node.members) {
    if (member === constructor || ts.isSemicolonClassElement(member)) continue;
    const key = member.name && ts.isIdentifier(member.name) ? member.name.text : 'a member';
    report('BE_CQRS_SHAPE', 'message-carries-params-only', member.name ?? member, `\`${name}\` declares \`${key}\`. A message holds its \`params\` and computes nothing.`);
  }
  const parent = superOf(judge, node);
  if (!parent || !isImportedFrom(context, parent.expression, [CQRS], [kind])) report('BE_CQRS_SHAPE', 'message-typed-result', node.name ?? node, `\`${name}\` must extend \`${kind}<Result>\` imported from \`@nestjs/cqrs\`.`);
  else if (parent.typeArguments?.length !== 1) report('BE_CQRS_SHAPE', 'message-typed-result', parent, `\`${name}\` extends \`${kind}\` without its result type.`);
  if (!constructor) {
    report('BE_CQRS_SHAPE', 'message-carries-params-only', node.name ?? node, `\`${name}\` does not carry exactly one constructor parameter named \`params\`.`);
    return;
  }
  const [first] = constructor.parameters;
  if (constructor.parameters.length !== 1 || !first || !ts.isIdentifier(first.name) || first.name.text !== 'params') report('BE_CQRS_SHAPE', 'message-carries-params-only', constructor, `\`${name}\` does not carry exactly one constructor parameter named \`params\`.`);
  const onlySuper = (constructor.body?.statements ?? [] as never[]).every((statement) => ts.isExpressionStatement(statement) && isSuperCall(context, statement.expression));
  if (!onlySuper) report('BE_CQRS_SHAPE', 'message-carries-params-only', constructor, `\`${name}\` runs code in its constructor. The body is \`super()\` and nothing else.`);
  const modifiers = first ? (ts.getModifiers(first) ?? []).map((modifier) => modifier.kind) : [];
  const valid = constructor.parameters.length === 1 && first !== undefined && modifiers.includes(ts.SyntaxKind.ReadonlyKeyword)
    && !modifiers.includes(ts.SyntaxKind.PrivateKeyword) && !modifiers.includes(ts.SyntaxKind.ProtectedKeyword)
    && ts.isIdentifier(first.name) && first.name.text === 'params' && first.questionToken === undefined && first.initializer === undefined;
  if (!valid) report('BE_CQRS_SHAPE', 'message-typed-result', first ?? constructor, `\`${name}\` must declare its only constructor parameter as \`readonly params: ExecuteParams<...>\`.`);
}

/** cli-command-shape: where a nest-commander command class sits, how many a file holds and the base of a sub-command. */
function judgeCommands(judge: Judge, classes: readonly Class[]): void {
  const { context, source, place, report } = judge;
  const inFeature = CLI_FEATURE_SLOTS.includes(place.slot ?? '');
  const relative = place.owner ? source.rel.slice(place.owner.length + 1) : source.rel;
  const parts = relative.split('/');
  const leaf = parts[2];
  const role = parts.length === 2 && parts[1] === `${parts[0]}.cli.ts` ? 'Command'
    : parts.length === 3 && parts[1] === 'subs' && leaf?.endsWith('.cli.ts') && !leaf.endsWith('.spec.ts') ? 'SubCommand' : null;
  let commands = 0;
  for (const node of classes) {
    const found = decoratorsOf(context, node).map((decorator) => ({ decorator, binding: importOf(context, calleeOf(context, decorator)) }))
      .find(({ binding }) => binding?.source === COMMANDER && (binding.imported === 'Command' || binding.imported === 'SubCommand'));
    if (!found) continue;
    commands += 1;
    const kind = found.binding?.imported as 'Command' | 'SubCommand';
    const say = (at: Node, message: string): void => report('BE_CLI_COMMAND_SHAPE', 'cli-command-shape', at, message);
    const parent = superOf(judge, node)?.expression;
    if (!inFeature) say(found.decorator, `\`@${kind}\` declares a command outside a cli feature root (this file is in slot \`${place.slot ?? 'none'}\`).`);
    else if (role !== kind) say(found.decorator, `\`@${kind}\` sits in \`${relative}\`. A group \`@Command\` lives in \`<group>/<group>.cli.ts\` and a \`@SubCommand\` in \`<group>/subs/<name>.cli.ts\`.`);
    else if (commands > 1) say(found.decorator, 'This file declares a second command. One command per file.');
    else if (kind === 'SubCommand' && !(parent && isImportedFrom(context, parent, [COMMANDER], ['CommandRunner']))) say(node.name ?? node, `\`@SubCommand\` class \`${node.name?.text ?? 'anonymous'}\` does not extend \`CommandRunner\` of nest-commander.`);
  }
}

/** True when what a method answers, awaited, is an rxjs `Observable` in every member of a union. */
function answersStream(judge: Judge, answered: Type): boolean {
  const { context, source } = judge;
  const awaited = source.checker.getAwaitedType(answered) ?? answered;
  const parts = awaited.isUnion() ? awaited.types : [awaited];
  return parts.every((part) => originsOfType(context, source.checker, part).some((origin) => origin.module === 'rxjs' && origin.name === 'Observable'));
}

/**
 * A stream read service: a platform or domain class whose public methods all answer an rxjs `Observable` or a `Promise` of one (or the
 * job follow service). The `Promise` form checks the reader's right before the stream opens: Nest awaits an `@Sse` result before it sends anything.
 */
function isStreamReadService(judge: Judge, node: TypeNode): boolean {
  const { context, source, config } = judge;
  const { ts } = context;
  if (originsOfNode(context, source.checker, node).some((origin) => origin.name === 'JobFollow' && origin.module === '@starci/jobs')) return true;
  const type = source.checker.getTypeFromTypeNode(node);
  if (!originsOfType(context, source.checker, type).some((origin) => origin.module === null && ['platform', 'domain'].includes(config.hfs.tierOf(fileOfOrigin(judge, origin.file)) ?? ''))) return false;
  const methods = type.getProperties().filter((symbol) => (symbol.flags & ts.SymbolFlags.Method) !== 0
    && !(symbol.declarations ?? []).some((declaration) => (ts.getCombinedModifierFlags(declaration) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !== 0));
  return methods.length > 0 && methods.every((method) => {
    const signatures = source.checker.getTypeOfSymbolAtLocation(method, node).getCallSignatures();
    return signatures.length > 0 && signatures.every((signature) => answersStream(judge, source.checker.getReturnTypeOfSignature(signature)));
  });
}

/** A push-only gateway: a socket server property and a method that opens a hub stream for the server's principal. */
function pushesStreams(judge: Judge, node: Class): boolean {
  const { context } = judge;
  const { ts } = context;
  if (!node.members.some((member) => ts.isPropertyDeclaration(member) && carries(judge, member, '@nestjs/websockets', ['WebSocketServer']))) return false;
  return node.members.some((member) => {
    if (!ts.isMethodDeclaration(member) || ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static) return false;
    if (!member.parameters.some((parameter) => parameter.type && declaredBy(judge, parameter.type, 'Principal', 'cqrs'))) return false;
    let opens = false;
    const visit = (child: Node): void => {
      const callee = ts.isCallExpression(child) ? bare(context, child.expression) : null;
      if (callee && ts.isPropertyAccessExpression(callee) && ['subscribe', 'stream'].includes(callee.name.text)
        && declaredBy(judge, callee.expression, 'RealtimeHub', 'realtime')) opens = true;
      ts.forEachChild(child, visit);
    };
    visit(member);
    return opens;
  });
}

/** realtime-shape and realtime-read-only: the one door a realtime file is, and what it may hold. */
function judgeRealtime(judge: Judge, classes: readonly Class[], decorated: readonly Node[]): void {
  const { context, source, place, base, report } = judge;
  const { ts } = context;
  const role = /\.(gateway|subscription|controller)\.ts$/.exec(base)?.[1] as keyof typeof ROLES | undefined;
  if (!DOOR_SLOTS.includes(place.slot ?? '') || !role) return;
  const spec = ROLES[role];
  const say = (at: Node | null, message: string): void => report('BE_REALTIME_SHAPE', 'realtime-shape', at, message);
  const doors = classes.filter((node) => ts.isClassDeclaration(node) && carries(judge, node, spec.door[0], [spec.door[1]]));
  const [door] = doors;
  if (doors.length !== 1 || !door) say(null, `A \`<channel>.${role}.ts\` file declares exactly one \`@${spec.door[1]}\` class (this one declares ${doors.length}).`);
  else {
    const operations = door.members.filter((member) => ts.isMethodDeclaration(member) && !(ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static) && carries(judge, member, spec.operation[0], [spec.operation[1]])).length;
    if (operations === 0 && !(role === 'gateway' && pushesStreams(judge, door))) say(door, `This ${role} door has no \`@${spec.operation[1]}\` handler or principal-typed push stream.`);
    if (role === 'controller' && operations > 1) say(door, `This SSE controller declares ${operations} \`@Sse\` methods. One door has exactly one stream.`);
    for (const node of decorated) for (const decorator of decoratorsOf(context, node)) {
      for (const [from, names] of spec.foreign) {
        const hit = names.find((entry) => isImportedFrom(context, calleeOf(context, decorator), [from], [entry]));
        if (hit) say(decorator, `\`@${hit}\` has no place in a realtime ${role} door.`);
      }
    }
  }
  for (const node of classes) {
    if (!ts.isClassDeclaration(node)) continue;
    let services = 0;
    for (const member of injectedOf(judge, node, false)) {
      const type = member.type;
      const what = member.getText(source.sourceFile);
      if (type && declaredBy(judge, type, 'RealtimeHub', 'realtime')) continue;
      if (place.slot === SSE_SLOT && type && isStreamReadService(judge, type)) {
        services += 1;
        if (services > 1) report('BE_REALTIME_WRITES', 'realtime-read-only', member, `\`${what}\` is a second stream read service in this realtime door. A door makes one read call.`);
        continue;
      }
      report('BE_REALTIME_WRITES', 'realtime-read-only', member, `\`${what}\` is injected into a realtime door. A realtime door reads and pushes only: the \`RealtimeHub\`, or in an SSE door one stream read service.`);
    }
  }
}

/** no-use-case: the application layer holds no use-case file and no `*UseCase` class. */
function judgeUseCase({ place, base, report }: Judge, classes: readonly Class[]): void {
  if (!APPLICATION_LAYER.includes(place.slot ?? '')) return;
  if (base.endsWith('.use-case.ts')) report('BE_CQRS_SHAPE', 'no-use-case', null, `\`${base}\` is a use-case file. The application layer is CQRS: a message and its handler.`);
  for (const node of classes) if (node.name?.text.endsWith('UseCase')) report('BE_CQRS_SHAPE', 'no-use-case', node.name, `\`${node.name.text}\` is a use-case class. The application layer is CQRS.`);
}

export function checkDoorClasses({ config, context: checked }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; files: number } } {
  const context = checked as TypeContext;
  const { ts } = context;
  const violations: ArchitectureViolation[] = [];
  const sources = doorSources(config, context);
  for (const source of sources) {
    const judge: Judge = { config, context, source, place: placeOf(config, source.rel), base: path.posix.basename(source.rel), report: reporter(violations, source) };
    const relevant = APPLICATION_LAYER.includes(judge.place.slot ?? '') || DOOR_SLOTS.includes(judge.place.slot ?? '') || source.sourceFile.text.includes(COMMANDER);
    if (!relevant) continue;
    const classes: Class[] = [];
    const decorated: Node[] = [];
    walkFile(context, source.sourceFile, (node) => {
      if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) classes.push(node);
      if (ts.canHaveDecorators(node) && ts.getDecorators(node)) decorated.push(node);
    });
    for (const node of classes) {
      judgeHandler(judge, node);
      judgeMessage(judge, node);
    }
    judgeCommands(judge, classes);
    judgeRealtime(judge, classes, decorated);
    judgeUseCase(judge, classes);
  }
  return { violations, coverage: { status: 'checked', files: sources.length } };
}
