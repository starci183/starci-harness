// be-doors-classes.mts - what a handler is given, what a message holds, where a command line's commands sit, what a realtime door is, and no use case.
// The base and the members of a handler and of a message are molds of the application slot; what stays here is what a mold cannot say.
import path from 'node:path';
import { calledName, type Ask } from '../../../ask.mjs';
import type { TreeRule } from '../../../rule.mjs';
import type { Class, Decorator, Member, Written } from '../../../skeleton.mjs';
import {
  declaredClasses, decoratedBy, decoratorsIn, DOOR_SLOTS, FILE_AT, fileRule, injectedOf, isDecoratorOf, lastName, slotName, type FileJudging,
} from './be-doors-shared.mjs';

const APPLICATION = 'be.feature.application';
const APPLICATION_LAYER = [APPLICATION, 'be.feature.application.support'];
const CQRS = '@nestjs/cqrs';
const COMMANDER = 'nest-commander';
const SSE_SLOT = 'be.feature.realtime.sse';

/** A handler holds services or projections, and the template's Logger. */
const handlerDependencies = fileRule('BE_CQRS_SHAPE', ({ ask, file, say }) => {
  if (slotName(file) !== APPLICATION) return;
  for (const { item } of declaredClasses(file.skeleton)) {
    if (!decoratedBy(ask, file.rel, item.decorators, CQRS, ['CommandHandler', 'QueryHandler'])) continue;
    for (const given of injectedOf(ask, file.rel, item, true)) {
      const origins = ask.origins(file.rel, given.type);
      const isCollaborator = origins.some(origin => origin.file !== null && ((origin.name.endsWith('Service') && origin.file.endsWith('.service.ts'))
        || (origin.file.endsWith('.projection.ts') && ask.slotOf(origin.file) === 'be.projections')));
      if (!isCollaborator && !ask.isPlatform(origins, 'Logger', 'logging')) say(given.at, `\`${given.name}\` is injected into a handler. A handler holds services or projections (and the template's Logger) and nothing else.`);
    }
  }
});

/** A command or a query holds its `params` and computes nothing. */
const messageShape = fileRule('BE_CQRS_SHAPE', ({ ask, file, say }) => {
  const kind = file.rel.endsWith('.command.ts') ? 'Command' : file.rel.endsWith('.query.ts') ? 'Query' : null;
  if (kind === null || slotName(file) !== APPLICATION) return;
  for (const { item } of declaredClasses(file.skeleton)) {
    const name = item.name ?? 'this message';
    const constructor = item.members.find(member => member.form === 'constructor' && member.body);
    for (const member of item.members) if (member !== constructor) say(member.at, `\`${name}\` declares \`${member.name ?? 'a member'}\`. A message holds its \`params\` and computes nothing.`);
    const base = item.extends ? calledName(item.extends.value) : null;
    const origin = base === null ? null : ask.origin(file.rel, base);
    const isDirect = origin?.module === CQRS && origin.name === kind;
    // A chain that never reaches the base is the mold's finding; a base in between is not one the mold sees.
    if (item.extends && !isDirect && ask.bases(file.rel, item).some(found => found.module === CQRS && found.name === kind)) say(item.at, `\`${name}\` must extend \`${kind}<Result>\` imported from \`@nestjs/cqrs\`.`);
    else if (isDirect && item.extends?.args?.length !== 1) say(item.extends?.value.at ?? item.at, `\`${name}\` extends \`${kind}\` without its result type.`);
    const [first, ...others] = constructor?.parameters ?? [];
    const isParams = first?.name === 'params' && others.length === 0;
    if (!constructor || !isParams) say(constructor?.at ?? item.at, `\`${name}\` does not carry exactly one constructor parameter named \`params\`.`);
    if (!constructor) continue;
    if (!(isParams && first.readonly && first.access !== 'private' && first.access !== 'protected' && !first.optional && !first.value)) {
      say(first?.at ?? constructor.at, `\`${name}\` must declare its only constructor parameter as \`readonly params: ExecuteParams<...>\`.`);
    }
  }
});

/** Where a command sits under a cli feature root, one to a file, and the base of a sub-command. */
const cliCommands = fileRule('BE_CLI_COMMAND_SHAPE', ({ ask, file, say }) => {
  const slot = slotName(file);
  const relative = file.owner && slot !== null ? file.rel.slice(file.owner.root.length + 1) : file.rel;
  const parts = relative.split('/');
  const leaf = parts[2];
  const role = parts.length === 2 && parts[1] === `${String(parts[0])}.cli.ts` ? 'Command'
    : parts.length === 3 && parts[1] === 'subs' && leaf?.endsWith('.cli.ts') && !leaf.endsWith('.spec.ts') ? 'SubCommand' : null;
  let commands = 0;
  for (const { item } of declaredClasses(file.skeleton)) {
    let found: { readonly decorator: Decorator; readonly kind: string } | null = null;
    for (const decorator of item.decorators ?? []) {
      const origin = ask.origin(file.rel, decorator.name);
      if (origin?.module === COMMANDER && (origin.name === 'Command' || origin.name === 'SubCommand')) { found = { decorator, kind: origin.name }; break; }
    }
    if (!found) continue;
    commands += 1;
    const { decorator, kind } = found;
    const base = item.extends ? calledName(item.extends.value) : null;
    const origin = base === null ? null : ask.origin(file.rel, base);
    if (slot !== 'be.cli' && slot !== 'be.client-cli') say(decorator.at, `\`@${kind}\` declares a command outside a cli feature root (this file is in slot \`${slot ?? 'none'}\`).`);
    else if (role !== kind) say(decorator.at, `\`@${kind}\` sits in \`${relative}\`. A group \`@Command\` lives in \`<group>/<group>.cli.ts\` and a \`@SubCommand\` in \`<group>/subs/<name>.cli.ts\`.`);
    else if (commands > 1) say(decorator.at, 'This file declares a second command. One command per file.');
    else if (kind === 'SubCommand' && !(origin?.module === COMMANDER && origin.name === 'CommandRunner')) say(item.at, `\`@SubCommand\` class \`${item.name ?? 'anonymous'}\` does not extend \`CommandRunner\` of nest-commander.`);
  }
});

const HTTP_ROUTES = ['Get', 'Post', 'Put', 'Patch', 'Delete', 'All', 'Options', 'Head'];
type Names = readonly (readonly [string, readonly string[]])[];
interface Role { readonly door: readonly [string, string]; readonly operation: readonly [string, string]; readonly foreign: Names }
const ROLES: Readonly<Record<'gateway' | 'subscription' | 'controller', Role>> = {
  gateway: { door: ['@nestjs/websockets', 'WebSocketGateway'], operation: ['@nestjs/websockets', 'SubscribeMessage'], foreign: [['@nestjs/graphql', ['Query', 'Mutation', 'ResolveField', 'Subscription']], ['@nestjs/common', ['Controller']]] },
  subscription: { door: ['@nestjs/graphql', 'Resolver'], operation: ['@nestjs/graphql', 'Subscription'], foreign: [['@nestjs/graphql', ['Query', 'Mutation', 'ResolveField']], ['@nestjs/websockets', ['WebSocketGateway', 'SubscribeMessage']], ['@nestjs/common', ['Controller']]] },
  controller: { door: ['@nestjs/common', 'Controller'], operation: ['@nestjs/common', 'Sse'], foreign: [['@nestjs/graphql', ['Query', 'Mutation', 'ResolveField', 'Subscription', 'Resolver']], ['@nestjs/websockets', ['WebSocketGateway', 'SubscribeMessage']], ['@nestjs/common', HTTP_ROUTES]] },
};
const roleOf = (rel: string): keyof typeof ROLES | null => (/\.(gateway|subscription|controller)\.ts$/u.exec(path.posix.basename(rel))?.[1] as keyof typeof ROLES | undefined) ?? null;

/** A push-only gateway holds the socket server and has a method that takes the server's principal. That it opens a hub stream is said by its body. */
const isPushDoor = ({ ask, file }: FileJudging, item: Class): boolean => item.members.some(member => member.form === 'property' && decoratedBy(ask, file.rel, member.decorators, '@nestjs/websockets', 'WebSocketServer'))
  && item.members.some(member => member.form === 'method' && !member.static && (member.parameters ?? []).some(parameter => ask.isPlatform(ask.origins(file.rel, parameter.type), 'Principal', 'cqrs')));

/** One door of its role to a file, with its handler, and no decorator of another door. */
const realtimeShape = fileRule('BE_REALTIME_SHAPE', (judging) => {
  const { ask, file, say } = judging;
  const role = roleOf(file.rel);
  if (!DOOR_SLOTS.includes(slotName(file) ?? '') || role === null) return;
  const { door, operation, foreign } = ROLES[role];
  const doors = declaredClasses(file.skeleton).filter(({ item }) => decoratedBy(ask, file.rel, item.decorators, door[0], door[1]));
  const [first] = doors;
  if (doors.length !== 1 || !first) { say(FILE_AT, `A \`<channel>.${role}.ts\` file declares exactly one \`@${door[1]}\` class (this one declares ${doors.length}).`); return; }
  const { item } = first;
  const operations = item.members.filter(member => member.form === 'method' && !member.static && decoratedBy(ask, file.rel, member.decorators, operation[0], operation[1])).length;
  if (operations === 0 && !(role === 'gateway' && isPushDoor(judging, item))) say(item.at, `This ${role} door has no \`@${operation[1]}\` handler or principal-typed push stream.`);
  if (role === 'controller' && operations > 1) say(item.at, `This SSE controller declares ${operations} \`@Sse\` methods. One door has exactly one stream.`);
  for (const decorator of decoratorsIn(file.skeleton)) {
    for (const [from, names] of foreign) {
      const hit = names.find(name => isDecoratorOf(ask, file.rel, decorator, from, name));
      if (hit) say(decorator.at, `\`@${hit}\` has no place in a realtime ${role} door.`);
    }
  }
});

/** The methods a class or interface of the app declares, over its bases. */
const methodsOf = (ask: Ask, rel: string, name: string, seen: Set<string> = new Set()): readonly { readonly rel: string; readonly member: Member }[] => {
  const origin = ask.origin(rel, name);
  if (!origin?.file || seen.has(`${origin.file}\0${origin.name}`)) return [];
  const home = origin.file;
  seen.add(`${home}\0${origin.name}`);
  return origin.declarations.flatMap((declaration) => {
    const members = declaration.is === 'class' ? declaration.class.members : declaration.is === 'interface' ? declaration.members : [];
    const bases = declaration.is === 'class' ? [declaration.class.extends ? calledName(declaration.class.extends.value) : null]
      : declaration.is === 'interface' ? (declaration.extends ?? []).map(type => (type.is === 'name' ? type.name : null)) : [];
    return [...members.filter(member => member.form === 'method').map(member => ({ rel: home, member })),
      ...bases.flatMap(base => (base === null ? [] : methodsOf(ask, home, base, seen)))];
  });
};

/** Whether a written return type, awaited, is an rxjs `Observable` in every member of a union. */
const answersStream = (judging: FileJudging, rel: string, type: Written): boolean => {
  if (type.is === 'union') return type.parts.every(part => answersStream(judging, rel, part));
  if (type.is === 'name' && type.name === 'Promise') return type.args?.[0] !== undefined && answersStream(judging, rel, type.args[0]);
  return judging.ask.origins(rel, type).some(origin => origin.module === 'rxjs' && origin.name === 'Observable');
};

/** A class of platform or domain whose public methods answer streams, as far as their return types are written; or the job follow service. */
const isStreamReadService = (judging: FileJudging, type: Written | undefined): boolean => {
  const { ask, file } = judging;
  const origins = ask.origins(file.rel, type);
  if (origins.some(origin => origin.name === 'JobFollow' && origin.module === '@starci/jobs')) return true;
  if (type?.is !== 'name' || !origins.some(origin => origin.file !== null && ['platform', 'domain'].includes(ask.tierOf(origin.file) ?? ''))) return false;
  const methods = methodsOf(ask, file.rel, type.name).filter(({ member }) => member.access !== 'private' && member.access !== 'protected' && !member.static && !member.name?.startsWith('#'));
  return methods.length > 0 && methods.every(({ rel, member }) => member.type === undefined || answersStream(judging, rel, member.type));
};

/** A realtime door reads and pushes: the hub, or in an SSE door one stream read service. */
const realtimeReadOnly = fileRule('BE_REALTIME_WRITES', (judging) => {
  const { ask, file, say } = judging;
  const slot = slotName(file) ?? '';
  if (!DOOR_SLOTS.includes(slot) || roleOf(file.rel) === null) return;
  for (const { item } of declaredClasses(file.skeleton)) {
    let services = 0;
    for (const given of injectedOf(ask, file.rel, item, false)) {
      if (ask.isPlatform(ask.origins(file.rel, given.type), 'RealtimeHub', 'realtime')) continue;
      if (slot === SSE_SLOT && isStreamReadService(judging, given.type)) {
        services += 1;
        if (services > 1) say(given.at, `\`${given.name}\` is a second stream read service in this realtime door. A door makes one read call.`);
        continue;
      }
      say(given.at, `\`${given.name}\` is injected into a realtime door. A realtime door reads and pushes only: the \`RealtimeHub\`, or in an SSE door one stream read service.`);
    }
  }
});

/** The application layer is CQRS: it holds no use-case file and no `*UseCase` class. */
const noUseCase = fileRule('BE_CQRS_SHAPE', ({ file, say }) => {
  if (!APPLICATION_LAYER.includes(slotName(file) ?? '')) return;
  const base = path.posix.basename(file.rel);
  if (base.endsWith('.use-case.ts')) say(FILE_AT, `\`${base}\` is a use-case file. The application layer is CQRS: a message and its handler.`);
  for (const { item } of declaredClasses(file.skeleton)) if (item.name?.endsWith('UseCase')) say(item.at, `\`${lastName(item.name)}\` is a use-case class. The application layer is CQRS.`);
});

export const DOOR_CLASS_RULES: readonly TreeRule[] = [handlerDependencies, messageShape, cliCommands, realtimeShape, realtimeReadOnly, noUseCase];
