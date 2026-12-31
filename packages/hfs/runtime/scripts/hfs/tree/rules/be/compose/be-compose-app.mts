// be-compose-app.mts - what a composed app holds: its guards in order (BE_DEFAULT_DENY), one masking filter and a masked GraphQL
// error (BE_ERROR_MASKED), its health routes (BE_HEALTH_SIGNALS) and no process started outside `main.ts`
// (BE_ENTRYPOINT_ONLY_IN_APPS).
import path from 'node:path';
import { isHttpApp } from '../../../../slot/slots.mjs';
import { isTestWorldSlot } from '../../../../slot/test-world-slot.mjs';
import { calledName, classesIn, decoratorNamed, type Origin } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import { atOf, type Class, type Decorator, type Skeleton, type Value } from '../../../skeleton.mjs';
import { declaredAt, entryNamed, isFrom, providersOf, rootModuleOf, walkFile, walkValue, type Provider } from './be-compose-shared.mjs';

const nameOfOwner = (judging: Judging, rel: string): string => path.posix.basename(judging.ask.ownerOf(rel) ?? '');

/** The role a guard has in the order, by the name of the class and the capability that declares it. */
const ORDER = ['throttler', 'csrf', 'credential', 'auth'] as const;
type Role = typeof ORDER[number];
const LABEL: Record<Role, string> = { throttler: 'the throttler guard', csrf: 'the CSRF origin guard of platform/http-security', credential: 'CredentialGuard of domain/identity', auth: 'AuthGuard of domain/identity' };
const AUTH_OWNERS: ReadonlySet<string> = new Set(['domain/identity', 'domain/staff-access', 'platform/auth', 'platform/http-security']);
const THROTTLER = '@nestjs/throttler';

const roleOf = (judging: Judging, { rel, used }: Provider): Role | null => {
  const { ask } = judging;
  const origin: Origin | null = declaredAt(judging, rel, used);
  if (!origin) return null;
  if (origin.module === THROTTLER) return 'throttler';
  const { file, name } = origin;
  if (file === null) return null;
  if (origin.declarations.some(item => item.is === 'class' && ask.bases(file, item.class).some(base => base.module === THROTTLER && base.name === 'ThrottlerGuard'))) return 'throttler';
  const owner = `${ask.tierOf(file) ?? ''}/${nameOfOwner(judging, file)}`;
  if (owner === 'platform/http-security' && name === 'RateLimitGuard') return 'throttler';
  if (owner === 'platform/http-security' && name === 'OriginGuard') return 'csrf';
  if (!AUTH_OWNERS.has(owner)) return null;
  if (name === 'AuthGuard') return 'auth';
  return name === 'CredentialGuard' ? 'credential' : null;
};

/** The http apps whose root the side holds. */
const httpRoots = (judging: Judging): { app: string; root: TreeFile }[] => judging.tree.config.apps.filter(isHttpApp).flatMap((app) => {
  const root = judging.tree.files.get(rootModuleOf(app.name));
  return root ? [{ app: app.name, root }] : [];
});

const DEFAULT_DENY: TreeRule = {
  codes: ['BE_DEFAULT_DENY'], sides: ['be'],
  judge(judging) {
    for (const { app, root } of httpRoots(judging)) {
      const provided = providersOf(judging, root.rel, 'APP_GUARD', '@nestjs/core');
      const guards = provided.found.map(provider => ({ provider, role: roleOf(judging, provider) }));
      // A guard whose class is not known, or a list that could not be read whole, may hold the one that seems to be missing.
      const isWhole = provided.whole && provided.found.every(({ rel, used }) => declaredAt(judging, rel, used) !== null);
      const anchor = guards[0]?.provider.at ?? root.skeleton.start;
      const say = (at: number, message: string): void => { judging.report('BE_DEFAULT_DENY', root.rel, at, message); };
      for (const role of ORDER) {
        const entries = guards.filter(item => item.role === role);
        if (entries.length === 0) {
          if (isWhole) say(anchor, `App ${app} does not provide ${LABEL[role]} as an APP_GUARD; an api app is denied by default: throttler, then CSRF origin guard, then CredentialGuard, then AuthGuard.`);
        } else if (entries[1]) say(entries[1].provider.at, `App ${app} provides ${LABEL[role]} more than once as an APP_GUARD.`);
      }
      const places = ORDER.map(role => guards.findIndex(item => item.role === role));
      if (places.some(place => place < 0)) continue;
      for (let next = 1; next < ORDER.length; next += 1) {
        const entry = guards[places[next] ?? 0];
        if (entry && (places[next] ?? 0) < (places[next - 1] ?? 0)) say(entry.provider.at, `App ${app} provides ${LABEL[ORDER[next] as Role]} before ${LABEL[ORDER[next - 1] as Role]}; the APP_GUARD order is throttler, CSRF origin guard, CredentialGuard, AuthGuard.`);
      }
    }
  },
};

const inErrors = (judging: Judging, rel: string, value: Value | undefined): boolean => {
  const file = declaredAt(judging, rel, value)?.file;
  return Boolean(file && judging.ask.tierOf(file) === 'platform' && nameOfOwner(judging, file) === 'errors');
};

/** The function a `formatError` names: the value itself, or what an arrow that only calls it calls. */
const formatterOf = (value: Value): Value => (value.is === 'function' && value.gives?.is === 'call' ? value.gives.of : value);

/** Whether the options show their errors: false too when they are not all written here, or name a function that cannot be followed. */
const isUnmasked = (judging: Judging, rel: string, args: readonly Value[]): boolean => {
  const formats: Value[] = [];
  let whole = args.length > 0;
  for (const argument of args) {
    if (argument.is !== 'object') whole = false;
    walkValue(argument, (inner) => {
      if (inner.is === 'object' && inner.spreads) whole = false;
      const factory = entryNamed(inner, 'useFactory')?.value;
      if (entryNamed(inner, 'useClass') || entryNamed(inner, 'useExisting') || (factory && !(factory.is === 'function' && factory.gives?.is === 'object'))) whole = false;
      const format = entryNamed(inner, 'formatError')?.value;
      if (format) formats.push(formatterOf(format));
    });
  }
  if (formats.length === 0) return whole;
  return formats.every(format => declaredAt(judging, rel, format) !== null && !inErrors(judging, rel, format));
};

const GRAPHQL = /^(.+)\.(forRoot|forRootAsync)$/u;

const ERROR_MASKED: TreeRule = {
  codes: ['BE_ERROR_MASKED'], sides: ['be'],
  judge(judging) {
    for (const { app, root } of httpRoots(judging)) {
      const { found: filters, whole } = providersOf(judging, root.rel, 'APP_FILTER', '@nestjs/core');
      if (filters.length > 1 || (filters.length === 0 && whole)) judging.report('BE_ERROR_MASKED', root.rel, filters[0]?.at ?? root.skeleton.start, `App ${app} provides ${String(filters.length)} APP_FILTER entries; an api app provides exactly one, the ExceptionFilter of platform/errors.`);
      for (const filter of filters) {
        if (declaredAt(judging, filter.rel, filter.used) && !inErrors(judging, filter.rel, filter.used)) judging.report('BE_ERROR_MASKED', root.rel, filter.at, 'The APP_FILTER must be `useClass` of the filter declared in platform/errors; any other filter can let an undeclared error reach the client unmasked.');
      }
    }
    for (const { rel, skeleton } of judging.tree.files.values()) {
      walkFile(skeleton, (value) => {
        const registration = value.is === 'call' && value.of.is === 'name' ? GRAPHQL.exec(value.of.name) : null;
        if (value.is !== 'call' || !registration || !isFrom(judging, rel, registration[1] as string, 'GraphQLModule', '@nestjs/graphql')) return;
        if (isUnmasked(judging, rel, value.args)) judging.report('BE_ERROR_MASKED', rel, value.at, `GraphQLModule.${registration[2] as string} must pass the \`formatError\` exported by platform/errors; without it a resolver error reaches the client with its internal message.`);
      });
    }
  },
};

/** The names a file is followed for; `undefined` follows every one. */
type Wanted = ReadonlySet<string> | undefined;
const WIRING = ['imports', 'controllers'];

/** The names a file wires into its modules, its own constants and functions followed once each; `whole` is false when a part of it could not be read. */
const wiredNames = (skeleton: Skeleton, wanted: Wanted): { readonly used: ReadonlySet<string>; readonly whole: boolean } => {
  const bindings = new Map(skeleton.declarations.flatMap((item) => {
    const value = item.is === 'variable' ? item.value : item.is === 'function' ? item.gives : undefined;
    return value ? [[item.name, value] as const] : [];
  }));
  const known = new Set([...skeleton.declarations.map(item => item.name), ...skeleton.uses.flatMap(use => (use.names ?? []).map(item => item.as))]);
  let whole = true;
  const used = new Set<string>();
  const expanded = new Set<string>();
  const collect = (value: Value | undefined): void => {
    if (!value) return;
    walkValue(value, (inner) => {
      if (inner.is === 'other') whole = false;
      if (inner.is !== 'name') return;
      const name = inner.name.split('.')[0] as string;
      used.add(name);
      if (expanded.has(name)) return;
      expanded.add(name);
      collect(bindings.get(name));
    });
  };
  const wire = (value: Value | undefined): void => {
    for (const field of WIRING) {
      const list = entryNamed(value, field)?.value;
      collect(list);
      // A list that a statement of the body binds is a name nobody declares.
      for (const item of list?.is === 'array' ? list.items : list ? [list] : []) {
        const name = calledName(item.is === 'spread' ? item.of : item)?.split('.')[0];
        if (name === undefined || !known.has(name)) whole = false;
      }
    }
    if (value?.is === 'object' && value.spreads) whole = false;
  };
  const isWanted = (name: string | null): boolean => wanted === undefined || (name !== null && wanted.has(name));
  for (const item of classesIn(skeleton)) {
    if (!isWanted(item.name)) continue;
    wire(decoratorNamed(item.decorators, 'Module')?.args?.[0]);
    for (const member of item.members) if (member.static && entryNamed(member.gives, 'module')) wire(member.gives);
  }
  if (wanted) for (const [name, value] of bindings) if (wanted.has(name)) collect(value);
  for (const item of skeleton.lists ?? []) if (isWanted(item.as)) used.add(item.name);
  return { used, whole };
};

const textOf = (value: Value | undefined): string | null => (value?.is === 'literal' && typeof value.value === 'string' ? value.value : null);

/** The GET routes a `@Controller` class serves. */
const routesOf = (controller: Class): string[] => {
  const decorator: Decorator | undefined = decoratorNamed(controller.decorators, 'Controller');
  if (!decorator) return [];
  const prefix = textOf(decorator.args?.[0]) ?? '';
  return controller.members.filter(member => member.form === 'method').flatMap(method => (method.decorators ?? []).flatMap((entry) => {
    if (!decoratorNamed([entry], 'Get')) return [];
    const argument = entry.args?.[0];
    const paths = argument?.is === 'array' ? argument.items.map(textOf) : [textOf(argument) ?? ''];
    return paths.flatMap(route => (route === null ? [] : [`/${prefix}/${route}`.replace(/\/+/gu, '/').replace(/\/$/u, '')]));
  }));
};

interface Target { readonly file: string; readonly wanted: Wanted }

/** The files the wiring of a file goes on in: the imports it uses and what it re-exports. */
const targetsOf = ({ tree }: Judging, rel: string, skeleton: Skeleton, used: ReadonlySet<string>, wanted: Wanted): Target[] => skeleton.uses.flatMap((use) => {
  if (!use.runtime || (use.form !== 'import' && use.form !== 'export')) return [];
  let names: Wanted;
  if (use.form === 'import') names = new Set((use.names ?? []).filter(item => used.has(item.as)).map(item => (item.name === 'default' || item.name === '*' ? item.as : item.name)));
  else names = use.names ? new Set(use.names.filter(item => !wanted || wanted.has(item.as)).map(item => item.name)) : wanted;
  const file = names === undefined || names.size > 0 ? tree.lead(rel, use.specifier) : null;
  return file === null ? [] : [{ file, wanted: names }];
});

/** Every GET route the composition of an app module reaches, or null when a part of it could not be read. */
const appRoutes = (judging: Judging, entry: string): ReadonlySet<string> | null => {
  let isWhole = true;
  const routes = new Set<string>();
  const pending: Target[] = [{ file: entry, wanted: new Set(['AppModule']) }];
  const visited = new Set<string>();
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { file, wanted } = next;
    const identity = `${file}:${wanted ? [...wanted].join(',') : '*'}`;
    const skeleton = (judging.tree.files.get(file) ?? judging.tree.sources.get(file))?.skeleton;
    if (visited.has(identity) || !skeleton) continue;
    visited.add(identity);
    const { used, whole } = wiredNames(skeleton, wanted);
    isWhole &&= whole;
    for (const item of classesIn(skeleton)) {
      const name = item.name ?? '';
      if (!wanted || wanted.has(name) || used.has(name)) for (const route of routesOf(item)) routes.add(route);
    }
    pending.push(...targetsOf(judging, file, skeleton, used, wanted));
  }
  return isWhole || (routes.has('/health/live') && routes.has('/health/ready')) ? routes : null;
};

const HEALTH_SIGNALS: TreeRule = {
  codes: ['BE_HEALTH_SIGNALS'], sides: ['be'],
  judge(judging) {
    for (const app of judging.tree.config.apps.filter(isHttpApp)) {
      const main = `apps/${app.name}/src/main.ts`;
      if (!judging.tree.sources.has(main)) continue;
      const routes = appRoutes(judging, rootModuleOf(app.name));
      const missing = routes === null ? [] : ['/health/live', '/health/ready'].filter(route => !routes.has(route));
      if (missing.length > 0) judging.report('BE_HEALTH_SIGNALS', main, atOf(1, 1), `API ${app.name} must register both /health/live and /health/ready in its module composition (missing ${missing.join(', ')}).`);
    }
  },
};

const isEntrypoint = (file: TreeFile): boolean => (Boolean(file.slot?.startsWith('be.app.')) && path.posix.basename(file.rel) === 'main.ts') || isTestWorldSlot(file.slot);

/** Only `main.ts` of an app and the test world bring in `NestFactory`, the one way to start a process. */
const ENTRYPOINT: TreeRule = {
  codes: ['BE_ENTRYPOINT_ONLY_IN_APPS'], sides: ['be'],
  judge(judging) {
    const declared = new Set(judging.tree.config.hfs.repo.apps.map(app => app.name));
    const unknown = new Set<string>();
    for (const file of judging.tree.files.values()) {
      const app = /^apps\/([^/]+)\//u.exec(file.rel)?.[1];
      if (app !== undefined && !declared.has(app)) {
        if (!unknown.has(app)) judging.report('BE_ENTRYPOINT_ONLY_IN_APPS', `apps/${app}/`, null, `${app} is not in sides.be.apps of hfs.json; declare it.`);
        unknown.add(app);
        continue;
      }
      if (isEntrypoint(file)) continue;
      for (const use of file.skeleton.uses) {
        if (use.specifier !== '@nestjs/core' || !use.runtime) continue;
        for (const binding of use.names ?? []) {
          const isFactory = binding.name === 'NestFactory' || (binding.name === '*' && (use.members?.includes('NestFactory') ?? false));
          if (isFactory && !binding.typeOnly) judging.report('BE_ENTRYPOINT_ONLY_IN_APPS', file.rel, binding.at, 'NestFactory.create*() starts a process outside apps/<app>/src/main.ts; entrypoints live in an app\'s main.ts only.');
        }
      }
    }
  },
};

export const COMPOSE_APP_RULES: readonly TreeRule[] = [DEFAULT_DENY, ERROR_MASKED, HEALTH_SIGNALS, ENTRYPOINT];
