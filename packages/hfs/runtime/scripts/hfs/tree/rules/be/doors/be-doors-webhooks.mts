// be-doors-webhooks.mts - the mold of a webhook door (BE_WEBHOOK_SHAPE) and where signed metadata and public webhook, callback and events routes stand
// (BE_WEBHOOK_SCOPE). What a door or an intake does in its body is lint's.
import { calledName } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import type { Class, Decorator, Member, Value } from '../../../skeleton.mjs';
import {
  declaredClasses, decoratedBy, decoratorsIn, enumMember, FILE_AT, follow, injectedOf, isDecoratorOf, isOwner, isPackage, isSpec, lastName, propertyOf, slotName,
} from './be-doors-shared.mjs';

const SLOT = 'be.feature.webhooks.http';
const NEST = '@nestjs/common';
const HTTP_VERBS: readonly string[] = ['Get', 'Post', 'Put', 'Patch', 'Delete', 'All', 'Options', 'Head'];

const isDoorFile = (file: TreeFile): boolean => slotName(file) === SLOT && file.rel.endsWith('.webhook.ts');
const verbsOf = ({ ask }: Judging, rel: string, member: Member): string[] => (member.decorators ?? []).flatMap((decorator) => {
  const origin = ask.origin(rel, decorator.name);
  return origin?.module === NEST && HTTP_VERBS.includes(origin.name) ? [origin.name] : [];
});
/** A static method is no handler: Nest routes the instance's methods. */
const routesOf = (judging: Judging, rel: string, item: Class): Member[] => item.members.filter(member => member.form === 'method' && !member.static && verbsOf(judging, rel, member).length > 0);

/** Whether a route carries `@Public({ reason: PublicReason.SignedWebhook })` through an imported decorator, its options written at the route. */
const isSigned = ({ tree, ask }: Judging, rel: string, member: Member): boolean => (member.decorators ?? []).some((decorator) => {
  if (decorator.name.includes('.')) return false;
  const origin = ask.origin(rel, decorator.name);
  const [options] = decorator.args ?? [];
  if (!origin || (origin.module === null && origin.file === rel) || options?.is !== 'object') return false;
  const found = enumMember(tree, rel, options.entries.find(entry => entry.name === 'reason')?.value);
  return found?.name === 'PublicReason' && found.member === 'SignedWebhook';
});

const shape: TreeRule = {
  codes: ['BE_WEBHOOK_SHAPE'], sides: ['be'],
  judge(judging) {
    const { ask, tree } = judging;
    for (const file of tree.sources.values()) {
      if (isPackage(file.rel) || !isDoorFile(file)) continue;
      const say = (at: number, message: string): void => { judging.report('BE_WEBHOOK_SHAPE', file.rel, at, message); };
      const doors = declaredClasses(file.skeleton).filter(({ item }) => decoratedBy(ask, file.rel, item.decorators, NEST, 'Controller'));
      const [first] = doors;
      if (doors.length !== 1 || !first) {
        say(FILE_AT, 'A webhook file declares one `@Controller` class: the provider door. Its own exported literal `PROVIDER_ACK` may accompany it in `<provider>.webhook.ts`.');
        continue;
      }
      const door = first.item;
      for (const given of injectedOf(ask, file.rel, door, false)) {
        const origins = ask.origins(file.rel, given.type);
        const isAllowed = ask.isPlatform(origins, 'WebhookSignatureService', 'http-security')
          || origins.some(origin => origin.file !== null && ask.tierOf(origin.file) === 'domain' && origin.file.endsWith('.service.ts'));
        if (!isAllowed) say(given.at, `\`${given.name}\` is injected into a webhook door. A webhook injects only the \`WebhookSignatureService\` of \`platform/http-security\` and services of \`modules/domain\`; a bus, a repository, an \`EntityManager\` or a queue never reaches it.`);
      }
      const routes = routesOf(judging, file.rel, door);
      const verbs = routes.flatMap(route => verbsOf(judging, file.rel, route));
      const count = (verb: string): number => verbs.filter(entry => entry === verb).length;
      if (verbs.length !== routes.length || count('Post') !== 1 || count('Get') > 1 || count('Post') + count('Get') !== verbs.length) {
        const listed = routes.length > 0 ? ` (${routes.map(route => verbsOf(judging, file.rel, route).join('+')).join(', ')})` : '';
        say(door.at, `A webhook door has exactly one \`@Post\` delivery handler and at most one \`@Get\` subscription challenge (this class has ${routes.length} route methods${listed}).`);
        continue;
      }
      for (const route of routes.filter(entry => !isSigned(judging, file.rel, entry))) {
        say(route.at, `\`${route.name ?? 'the handler'}\` is not \`@Public({ reason: PublicReason.SignedWebhook })\`. The signature is the authentication of a webhook: it is public by that declaration and no other.`);
      }
    }
  },
};

const isIdentity = ({ ask }: Judging, rel: string): boolean => isOwner(ask, rel, 'domain', 'identity');
/** `@Public` of the domain identity owner, however it is imported. */
const isPublic = (judging: Judging, rel: string, decorator: Decorator): boolean => {
  const origin = judging.ask.origin(rel, decorator.name);
  return origin?.name === 'Public' && origin.file !== null && isIdentity(judging, origin.file);
};
/** The `reason` of a decorator's options, when it is the identity owner's `PublicReason.<member>`. */
const hasReason = (judging: Judging, rel: string, decorator: Decorator, member: string): boolean => {
  const reason = propertyOf(judging.tree, rel, decorator.args?.[0], 'reason');
  const found = reason && enumMember(judging.tree, reason.rel, reason.value);
  return found?.name === 'PublicReason' && found.member === member && isIdentity(judging, found.file);
};

/** The literal paths a route decorator gives: strings, lists, `{ path }` and constants. A concatenation or a template is not kept. */
const routePaths = ({ tree }: Judging, rel: string, value: Value, seen: ReadonlySet<Value> = new Set()): string[] => {
  const held = follow(tree, rel, value);
  if (seen.has(held.value)) return [];
  const known = new Set([...seen, held.value]);
  const read = (from: string, next: Value): string[] => routePaths({ tree } as Judging, from, next, known);
  if (held.value.is === 'literal') return typeof held.value.value === 'string' ? [held.value.value] : [];
  if (held.value.is === 'array') return held.value.items.flatMap(item => read(held.rel, item));
  if (held.value.is === 'spread') return read(held.rel, held.value.of);
  const at = held.value.is === 'object' ? propertyOf(tree, held.rel, held.value, 'path') : null;
  return at ? read(at.rel, at.value) : [];
};
const pathsOf = (judging: Judging, rel: string, decorator: Decorator): string[] => (decorator.args ?? []).flatMap(value => routePaths(judging, rel, value));

/** The class of the app that declares a method, over the bases of the named one. */
const methodKey = (judging: Judging, rel: string, written: string, method: string, seen: Set<string> = new Set()): string | null => {
  const origin = judging.ask.origin(rel, written);
  const declaration = origin?.declarations.find(item => item.is === 'class');
  if (!origin?.file || declaration?.is !== 'class' || seen.has(`${origin.file}\0${origin.name}`)) return null;
  seen.add(`${origin.file}\0${origin.name}`);
  if (declaration.class.members.some(member => member.name === method)) return `${origin.file}\0${origin.name}\0${method}`;
  const base = calledName(declaration.class.extends?.value);
  return base === null ? null : methodKey(judging, origin.file, base, method, seen);
};

/** The domain methods a webhook HTTP module names in its exported `webhookVerifiers`. */
const declaredVerifiers = (judging: Judging): Set<string> => {
  const found = new Set<string>();
  for (const file of judging.tree.sources.values()) {
    if (slotName(file) !== SLOT || !file.rel.endsWith('.module.ts')) continue;
    for (const item of file.skeleton.declarations) {
      if (item.is !== 'variable' || item.keyword !== 'const' || item.exported === undefined || item.name !== 'webhookVerifiers' || item.value?.is !== 'array') continue;
      for (const element of item.value.items) {
        if (element.is !== 'name' || !element.name.includes('.')) continue;
        const owner = element.name.slice(0, element.name.lastIndexOf('.')).replace(/\.prototype$/u, '');
        const key = methodKey(judging, file.rel, owner, lastName(element.name));
        if (key !== null) found.add(key);
      }
    }
  }
  return found;
};

const SCOPE_MESSAGE = 'SignedWebhook metadata is allowed only on a `<provider>.webhook.ts` door in the webhook HTTP slot or an exact domain method declared in its HTTP module\'s exported `webhookVerifiers`. Move public webhook, callback and events routes into that door so signature verification and inbox handoff are enforced. A third-party OAuth redirect is exempt only as a GET with @Public({ reason: PublicReason.AuthHandshake }) on a path that is not a webhook or events route.';

const scope: TreeRule = {
  codes: ['BE_WEBHOOK_SCOPE'], sides: ['be'],
  judge(judging) {
    const { ask, tree } = judging;
    let verifiers: Set<string> | null = null;
    for (const file of tree.sources.values()) {
      if (isSpec(file.rel) || slotName(file)?.startsWith('be.tests.') || isDoorFile(file)) continue;
      const report = (at: number): void => { judging.report('BE_WEBHOOK_SCOPE', file.rel, at, SCOPE_MESSAGE); };
      const isSignedMetadata = (decorator: Decorator): boolean => isPublic(judging, file.rel, decorator) && hasReason(judging, file.rel, decorator, 'SignedWebhook');
      const isDomainService = ask.tierOf(file.rel) === 'domain' && file.rel.endsWith('.service.ts');
      const declared = new Set<Decorator>();
      for (const { item } of declaredClasses(file.skeleton)) {
        if (!isDomainService) break;
        for (const member of item.members) {
          if (member.form !== 'method' || !(member.decorators ?? []).some(isSignedMetadata)) continue;
          if ((verifiers ??= declaredVerifiers(judging)).has(`${file.rel}\0${item.name ?? ''}\0${member.name ?? ''}`)) for (const decorator of member.decorators ?? []) declared.add(decorator);
        }
      }
      for (const decorator of decoratorsIn(file.skeleton)) if (!declared.has(decorator) && isSignedMetadata(decorator)) report(decorator.at);
      for (const { item, declaration } of declaredClasses(file.skeleton)) {
        if (declaration.is !== 'class' || !decoratedBy(ask, file.rel, item.decorators, NEST, 'Controller')) continue;
        const classPublic = (item.decorators ?? []).filter(decorator => isPublic(judging, file.rel, decorator));
        const prefix = (item.decorators ?? []).filter(decorator => isDecoratorOf(ask, file.rel, decorator, NEST, 'Controller')).flatMap(decorator => pathsOf(judging, file.rel, decorator));
        for (const method of routesOf(judging, file.rel, item)) {
          const metadata = [...classPublic, ...(method.decorators ?? []).filter(decorator => isPublic(judging, file.rel, decorator))];
          if (metadata.length === 0 || metadata.some(decorator => hasReason(judging, file.rel, decorator, 'SignedWebhook'))) continue;
          const paths = [...prefix, ...(method.decorators ?? []).filter(decorator => isDecoratorOf(ask, file.rel, decorator, NEST, HTTP_VERBS)).flatMap(decorator => pathsOf(judging, file.rel, decorator))];
          const isRedirect = verbsOf(judging, file.rel, method).every(verb => verb === 'Get') && metadata.some(decorator => hasReason(judging, file.rel, decorator, 'AuthHandshake'))
            && !paths.some(route => /webhook|events/iu.test(route));
          if (!isRedirect && paths.some(route => /webhook|callback|events/iu.test(route))) report(method.at);
        }
      }
    }
  },
};

export const DOOR_WEBHOOK_RULES: readonly TreeRule[] = [shape, scope];
