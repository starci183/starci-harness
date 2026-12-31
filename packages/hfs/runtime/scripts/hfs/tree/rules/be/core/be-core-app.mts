// be-core-app.mts - the files of an app's composition: what `app.module.ts` lists, what a `compose/<area>.ts` group exports, what `<app>.env.ts` and
// `<app>.options.ts` may not compose, and the typed env reader.
import path from 'node:path';
import { decoratorNamed, lastName, type Ask } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import { atOf, nameAtOf, type At, type Class, type Decorator, type Declaration, type Member, type Skeleton, type Value, type Written } from '../../../skeleton.mjs';
import { below } from '../contracts/be-contracts-shared.mjs';
import { slotAdmitsFile } from '../../../../slot/allows.mjs';
import { firstStatement, isDeclarationPath, judgedFiles, walkValues } from './be-core-shared.mjs';

const ENV_ROLE = '<app>.env.ts';
const OPTIONS_ROLE = '<app>.options.ts';
const GROUP_ROLE = 'compose/<area>.ts';
const COMPOSITION_KEYS: ReadonlySet<string> = new Set(['imports', 'modules', 'schedulers', 'processors']);
const REGISTRATION_CALLS: ReadonlySet<string> = new Set(['register', 'registerAsync', 'forRoot', 'forRootAsync', 'forFeature', 'forFeatureAsync', 'registerQueue', 'registerQueueAsync', 'registerFlowProducer']);
const PROVIDER_KEYS: readonly string[] = ['useClass', 'useFactory', 'useValue', 'useExisting'];
const SCHEDULE_KEYS: readonly string[] = ['cron', 'everyMs', 'pattern', 'repeat'];
const NEST_TYPES: ReadonlySet<string> = new Set(['DynamicModule', 'Type', 'Provider']);
const BASIC_GLOBALS: ReadonlySet<string> = new Set(['Object', 'String', 'Number', 'Boolean', 'Date', 'Function', 'Symbol', 'Map', 'Set', 'RegExp']);

type Composition = 'module' | 'registration' | 'scheduler' | 'list';
const LABEL: Readonly<Record<Composition, string>> = { module: 'Nest module', registration: 'module or queue registration', scheduler: 'scheduler or queue entry', list: 'spread of a module, queue or scheduler list' };

const nameOf = (value: Value): string | null => (value.is === 'name' ? lastName(value.name) : value.is === 'member' ? value.name : null);

/** What an array element composes, or null when it is plain options data. */
const compositionOf = (element: Value): Composition | null => {
  if (element.is === 'spread') {
    const spread = nameOf(element.of.is === 'call' ? element.of.of : element.of);
    return spread !== null && (/(?:Modules|Queues|Schedulers|Processors)$/u.test(spread) || /Module$/u.test(spread)) ? 'list' : null;
  }
  if (element.is === 'call') {
    const called = element.of.is === 'name' ? element.of.name.split('.') : [];
    if (called.length > 1 && REGISTRATION_CALLS.has(called.at(-1) as string)) return 'registration';
    const name = nameOf(element.of);
    return name !== null && /(?:Scheduler|Queue)(?:Of)?$/u.test(name) ? 'scheduler' : null;
  }
  const name = nameOf(element);
  return name !== null && /Module$/u.test(name) ? 'module' : null;
};

// -- `<app>.env.ts` and `<app>.options.ts` compose nothing -------------------------------------------------------

const judgeOptions = ({ report }: Judging, { rel, skeleton }: TreeFile, role: string): void => {
  const code = 'BE_APP_OPTIONS_COMPOSITION';
  const listed = new Set<Value>();
  const elements = new Set<Value>();
  walkValues(skeleton, ({ value, entry }) => {
    if (value.is === 'array') for (const item of value.items) elements.add(item);
    if (value.is === 'call' && role === ENV_ROLE && !elements.has(value)) {
      const what = compositionOf(value);
      if (what === 'registration' || what === 'scheduler') report(code, rel, value.at, `This ${what === 'registration' ? 'registration call' : 'scheduler or queue call'} composes modules, queues or schedulers in \`<app>.env.ts\`. Keep typed, fail-fast environment parsing here and move composition into \`apps/<app>/src/compose/<area>.ts\`, which \`app.module.ts\` spreads.`);
    }
    if (entry?.name && value.is === 'array' && COMPOSITION_KEYS.has(entry.name)) {
      listed.add(value);
      report(code, rel, entry.at, `\`${entry.name}\` is a composition list in ${role}. \`<app>.env.ts\` holds typed, fail-fast environment parsing only and \`<app>.options.ts\` holds options types and port bindings; move this list into \`apps/<app>/src/compose/<area>.ts\` (one group per area) and spread the group in \`app.module.ts\`.`);
    }
    if (value.is === 'array' && !listed.has(value)) {
      const what = value.items.map(compositionOf).find(Boolean);
      if (what) report(code, rel, value.at, `This array lists a ${LABEL[what]} in ${role}. \`<app>.env.ts\` holds environment parsing only and \`<app>.options.ts\` holds options types and port bindings; module lists, queue registrations and scheduler entries live in \`apps/<app>/src/compose/<area>.ts\`, which \`app.module.ts\` spreads.`);
    }
  });
};

// -- `app.module.ts` spreads the groups --------------------------------------------------------------------------

const INLINE = '[BE_APP_MODULE_LIST_INLINE] Move module, provider, queue or schedule entries into typed `compose/<area>.ts` groups and spread those groups here. Only app-wide guards and filters may be inline.';

/** Whether a value is `...group` or `...group()` of a `compose/<area>.ts` of this app. */
const isGroupSpread = (ask: Ask, rel: string, value: Value): boolean => {
  if (value.is !== 'spread') return false;
  const target = value.of.is === 'call' ? value.of.of : value.of;
  const file = target.is === 'name' ? ask.origin(rel, target.name)?.file : null;
  return Boolean(file && file.startsWith(`${path.posix.dirname(rel)}/compose/`) && ask.appRole(file)?.entry === GROUP_ROLE);
};

/** An app-wide guard or filter: `{ provide: APP_GUARD, ... }` of `@nestjs/core`. */
const isGlobalProvider = (ask: Ask, rel: string, value: Value): boolean => {
  const provided = value.is === 'object' ? value.entries.find(item => item.name === 'provide')?.value : undefined;
  const found = provided?.is === 'name' ? ask.origin(rel, provided.name) : null;
  return (found?.name === 'APP_GUARD' || found?.name === 'APP_FILTER') && found.module === '@nestjs/core';
};

const judgeModuleLists = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  walkValues(skeleton, ({ value, entry }) => {
    if (value.is !== 'array') return;
    const key = entry?.name ?? null;
    const isListed = key !== null && (COMPOSITION_KEYS.has(key) || key === 'providers');
    const composes = (item: Value): boolean => compositionOf(item) !== null || isGroupSpread(ask, rel, item)
      || (item.is === 'object' && item.entries.some(part => part.name === 'provide') && item.entries.some(part => PROVIDER_KEYS.includes(part.name ?? '')));
    if (!isListed && !value.items.some(composes)) return;
    const violation = value.items.find(item => (item.is === 'other' && item.syntax === 'OmittedExpression') || (!isGroupSpread(ask, rel, item) && !(key === 'providers' && isGlobalProvider(ask, rel, item))));
    if (violation) report('BE_APP_MODULE_LIST_INLINE', rel, violation.is === 'other' && violation.syntax === 'OmittedExpression' ? value.at : violation.at, INLINE);
  });
};

// -- the written type of an exported group -----------------------------------------------------------------------

const UNTYPED_GROUP = "[BE_COMPOSITION_UNTYPED] Declare this composition group's array type or return type explicitly (for example `Array<DynamicModule | Type<unknown>>`); every element must be a module, provider, queue or scheduler entry.";
const BUSINESS = '[BE_APP_BUSINESS_ROLE] Composition groups only wire modules, providers, queues and schedules. Move business functions and branching into their owning feature or module.';

interface Reading { readonly ask: Ask; readonly rel: string; readonly seen: ReadonlySet<Declaration> }

/** A provider or a schedule by its member names. */
const hasShape = (members: readonly Member[]): boolean => {
  const names = new Set(members.map(item => item.name ?? ''));
  return (names.has('provide') && PROVIDER_KEYS.some(key => names.has(key))) || (names.has('queue') && SCHEDULE_KEYS.some(key => names.has(key)));
};

/** Whether a written type says its values are modules, providers, queue or schedule entries, or the catalogs an area carries. */
const composes = (reading: Reading, type: Written | undefined): boolean => {
  if (!type) return false;
  if (type.is === 'union' || type.is === 'intersection' || type.is === 'tuple') return type.parts.some(part => composes(reading, part));
  if (type.is === 'array') return composes(reading, type.of);
  if (type.is === 'function') return composes(reading, type.result);
  if (type.is === 'object') return hasShape(type.members) || type.members.some(item => composes(reading, item.type));
  if (type.is === 'typeof') return true;
  if (type.is !== 'name' && type.is !== 'import') return false;
  const origins = reading.ask.origins(reading.rel, type);
  const [first] = origins;
  if (!first) return !BASIC_GLOBALS.has(type.name) && (type.args ?? []).some(item => composes(reading, item));
  if (first.module !== null) {
    // `ErrorKind` tables are catalogs; a type of another package cannot be opened here and is taken to compose
    return first.module === '@nestjs/common' ? NEST_TYPES.has(first.name) : true;
  }
  if (first.file !== null && reading.ask.isPlatform([first], 'MessageBundle', 'i18n')) return true;
  return first.declarations.some(item => {
    if (reading.seen.has(item) || first.file === null) return false;
    const inner: Reading = { ask: reading.ask, rel: first.file, seen: new Set([...reading.seen, item]) };
    if (item.is === 'type') return composes(inner, item.type);
    if (item.is === 'interface') return hasShape(item.members) || item.members.some(member => composes(inner, member.type)) || (item.extends ?? []).some(base => composes(inner, base));
    return item.is === 'class' && Boolean(decoratorNamed(item.class.decorators, 'Module'));
  });
};

/** The elements of a written list type, aliases followed; null for what is no list. */
const elementsOf = (reading: Reading, type: Written | undefined): { reading: Reading; parts: readonly Written[] } | null => {
  if (!type) return null;
  if (type.is === 'array') return { reading, parts: type.of.is === 'union' ? type.of.parts : [type.of] };
  if (type.is === 'tuple') return { reading, parts: type.parts };
  if (type.is !== 'name') return null;
  const [element] = type.args ?? [];
  if ((type.name === 'Array' || type.name === 'ReadonlyArray') && element) return { reading, parts: element.is === 'union' ? element.parts : [element] };
  const found = reading.ask.origin(reading.rel, type.name);
  const alias = found?.declarations.find(item => item.is === 'type');
  if (alias?.is !== 'type' || !found?.file || reading.seen.has(alias)) return null;
  return elementsOf({ ask: reading.ask, rel: found.file, seen: new Set([...reading.seen, alias]) }, alias.type);
};

/** What an exported name of a group is written to be: its type, or what its function is written to give. */
interface Group { readonly type?: Written | undefined; readonly isFunction: boolean }

const groupOf = (ask: Ask, rel: string, item: Declaration, seen: ReadonlySet<Declaration>): Group => {
  if (item.is === 'function') return { type: item.result, isFunction: true };
  if (item.is !== 'variable') return { isFunction: false };
  if (item.type) return item.type.is === 'function' ? { type: item.type.result, isFunction: true } : { type: item.type, isFunction: false };
  if (item.value?.is === 'function') return { type: item.value.result, isFunction: true };
  const found = item.value?.is === 'name' ? ask.origin(rel, item.value.name) : null;
  const next = found?.declarations.find(entry => !seen.has(entry));
  return next && found?.file ? groupOf(ask, found.file, next, new Set([...seen, next])) : { isFunction: false };
};

const judgeGroups = ({ ask, tree, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const check = (at: At, file: string, item: Declaration | undefined): void => {
    const { type, isFunction }: Group = item ? groupOf(ask, file, item, new Set([item])) : { isFunction: false };
    const reading: Reading = { ask, rel: file, seen: new Set() };
    const list = elementsOf(reading, type);
    // a file whose role the app folder judge already names says nothing more
    if (isFunction && type && !list && !composes(reading, type)) { if (!roleIn(skeleton)) report(ROLE, rel, at, BUSINESS); }
    else if (!list || !list.parts.every(part => composes(list.reading, part))) report('BE_COMPOSITION_UNTYPED', rel, at, UNTYPED_GROUP);
  };
  const named = (at: At, name: string): void => {
    const found = tree.names.local(rel, name);
    if (found?.is === 'declared') check(at, found.file, found.declarations[0]);
    else check(at, rel, undefined);
  };
  for (const item of skeleton.declarations) {
    const isDefault = item.exported === 'default' && (item.is === 'class' || item.is === 'interface');
    if (isDefault || (item.exported !== undefined && (item.is === 'function' || (item.is === 'variable' && item.value)))) check(item.at, rel, item);
  }
  for (const item of skeleton.lists ?? []) if (!item.typeOnly) named(item.at, item.name);
  for (const use of skeleton.uses) {
    if (use.form !== 'export' || !use.runtime) continue;
    for (const item of use.names ?? []) {
      const found = item.typeOnly ? null : tree.names.through(rel, use.specifier, item.name);
      if (found?.is === 'declared') check(item.at, found.file, found.declarations[0]);
    }
  }
  if (skeleton.gives) {
    if (skeleton.gives.is === 'name') named(skeleton.gives.at, skeleton.gives.name);
    else check(skeleton.gives.at, rel, undefined);
  }
};

// -- the app folder holds composition alone --------------------------------------------------------------------

const ROLE = 'BE_APP_BUSINESS_ROLE';
const COMPOSITION = 'BE_APP_COMPOSITION_ONLY';
const ROLE_FILE = /(?:^|\.)(?:service|provider|providers|resolver|controller|handler|repository|entity|use-case|command|query|listener|consumer|processor)\.[cm]?[jt]sx?$/iu;
const ROLE_NAME = /(?:Service|Provider|Resolver|Controller|Handler|Repository|Entity|UseCase|Command|Query|Listener|Consumer|Processor)$/u;
const ROLE_DECORATORS: ReadonlySet<string> = new Set(['Controller', 'Resolver', 'Injectable', 'Processor', 'WebSocketGateway']);

/** The first decorator or declared name of a file that says a business role, in the order of the text. */
const roleIn = (skeleton: Skeleton): { at: At; detail: string } | null => {
  const marked = (decorators: readonly Decorator[] | undefined): { at: At; detail: string } | null => {
    const found = decorators?.find(item => ROLE_DECORATORS.has(lastName(item.name)));
    return found ? { at: found.at, detail: `@${lastName(found.name)}` } : null;
  };
  const inClass = (item: Class, name: string | null, at: At): { at: At; detail: string } | null => marked(item.decorators)
    ?? (name !== null && ROLE_NAME.test(name) ? { at, detail: name } : null)
    ?? item.members.map(member => marked(member.decorators) ?? marked((member.parameters ?? []).flatMap(parameter => parameter.decorators ?? []))).find(Boolean) ?? null;
  for (const item of skeleton.declarations) {
    let found: { at: At; detail: string } | null = null;
    if (item.is === 'class') found = inClass(item.class, item.class.name, nameAtOf(item));
    else if (item.is === 'function') found = ROLE_NAME.test(item.name) ? { at: nameAtOf(item), detail: item.name } : null;
    else if (item.is === 'variable' && item.value?.is === 'class') found = inClass(item.value.class, null, item.value.at);
    if (found) return found;
  }
  return null;
};

const judgeApp = (judging: Judging, { rel, skeleton }: TreeFile): void => {
  const inApp = below(rel, judging.tree.config.backend.apps)?.split('/') ?? [];
  if (!inApp.includes('src')) return;
  const role = roleIn(skeleton);
  if (role) {
    judging.report(ROLE, rel, role.at, `Application composition source contains measurable business/provider role ${role.detail}. Move that role under src/features or src/modules.`);
    return;
  }
  if (slotAdmitsFile(judging.tree.config.hfs, rel) !== true) {
    judging.report(ROLE_FILE.test(path.posix.basename(rel)) ? ROLE : COMPOSITION, rel, atOf(1, 1), `Application source ${inApp.slice(inApp.indexOf('src') + 1).join('/')} is not a file its app slot requires or allows (main.ts, app.module.ts, <app>.env.ts, <app>.options.ts, compose/<area>.ts).`);
  }
};

// -- the typed env reader ----------------------------------------------------------------------------------------

const judgeEnvReader = ({ ask, tree, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const app = path.posix.basename(rel).slice(0, -'.env.ts'.length);
  const reader = `read${app.replace(/(?:^|[-_])([a-z\d])/gu, (_, letter: string) => letter.toUpperCase())}Env`;
  const exported = new Set(tree.names.exportsOf(rel));
  const found = exported.has(reader) ? tree.names.exported(rel, reader) : null;
  const holds = found?.is === 'declared' && found.declarations.some(item => {
    const written = item.is === 'function' ? item : item.is === 'variable' && item.value?.is === 'function' ? item.value : item.is === 'variable' && item.type?.is === 'function' ? item.type : null;
    if (!written) return false;
    const [parameter, ...rest] = written.parameters;
    const { result } = written;
    if (!parameter?.type || rest.length > 0 || result?.is !== 'name') return false;
    return ask.isPlatform(ask.origins(found.file, parameter.type), 'EnvSource', 'config')
      && skeleton.declarations.some(entry => entry.is === 'interface' && entry.name === result.name && exported.has(entry.name));
  });
  if (!holds) report('BE_APP_ENV_REQUIRED', rel, firstStatement(skeleton), `[BE_APP_ENV_REQUIRED] Export an environment interface and \`${reader}(env: EnvSource)\` returning that interface from the matching app env file.`);
};

export const BE_CORE_APP_RULES: readonly TreeRule[] = [{
  codes: ['BE_APP_OPTIONS_COMPOSITION', 'BE_APP_MODULE_LIST_INLINE', 'BE_APP_ENV_REQUIRED', 'BE_COMPOSITION_UNTYPED', ROLE, COMPOSITION], sides: ['be'],
  judge(judging) {
    for (const file of judging.tree.files.values()) judgeApp(judging, file);
    for (const file of judgedFiles(judging.tree)) {
      const role = isDeclarationPath(file.rel) ? undefined : judging.ask.appRole(file.rel)?.entry;
      if (role === OPTIONS_ROLE || role === ENV_ROLE) judgeOptions(judging, file, role);
      if (role === ENV_ROLE) judgeEnvReader(judging, file);
      if (role === 'app.module.ts') judgeModuleLists(judging, file);
      if (role === GROUP_ROLE) judgeGroups(judging, file);
    }
  },
}];
