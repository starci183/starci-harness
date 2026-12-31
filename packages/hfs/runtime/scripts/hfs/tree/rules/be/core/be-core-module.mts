// be-core-module.mts - `BE_MODULE_SHAPE`: the app root decides what is global, a module imports only modules of its own owner, its definition is one typed
// builder of its kind, its one factory is `static register`, and a file holds one module.
import { decoratorNamed, entryOf, type Ask } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import type { At, Class, Member, Skeleton, Use, Value } from '../../../skeleton.mjs';
import { allClasses, decoratorsIn, FIRST, inTestWorld, isDeclarationPath, isSpecPath, judgedFiles, walkValues } from './be-core-shared.mjs';

const CODE = 'BE_MODULE_SHAPE';
/** The tiers whose capabilities have a representative module. */
const CAPABILITY_TIERS: ReadonlySet<string | null> = new Set(['domain', 'platform', 'integrations', 'projections']);
/** The tiers whose `<x>.module.ts` files are modules of the product. */
const MODULE_TIERS: ReadonlySet<string | null> = new Set(['feature', 'domain', 'platform', 'integrations', 'projections', 'queues', 'events']);
const OTHER_FACTORIES: ReadonlySet<string> = new Set(['registerAsync', 'forRoot', 'forRootAsync', 'forFeature', 'forFeatureAsync']);
const NEST_KIT = '@starci/nest-kit';
const BUILDER = 'ConfigurableModuleBuilder';

/** The classes of a file that carry `@Module`. */
const modulesOf = (skeleton: Skeleton): readonly Class[] => skeleton.declarations.flatMap(item => (item.is === 'class' && decoratorNamed(item.class.decorators, 'Module') ? [item.class] : []));

/** The local names an import binds, each with the name it has in its module. */
const importedNames = (uses: readonly Use[], matches: (specifier: string) => boolean = () => true): ReadonlyMap<string, string> => new Map(uses
  .filter(use => use.form === 'import' && matches(use.specifier)).flatMap(use => (use.names ?? []).map(item => [item.as, item.name] as const)));

const judgeGlobalDecorators = ({ report }: Judging, { rel, skeleton }: TreeFile): void => {
  const aliases = importedNames(skeleton.uses);
  for (const { decorator } of decoratorsIn(skeleton)) {
    const [first = '', second, third] = decorator.name.split('.');
    const isGlobal = second === undefined ? first === 'Global' || aliases.get(first) === 'Global' : second === 'Global' && third === undefined && aliases.get(first) === '*';
    if (isGlobal) report(CODE, rel, decorator.at, '`@Global()` makes a module global from inside itself. Globality is a composition decision: the app registers the capability once with `X.register({ isGlobal: true, ...options })` in `app.module.ts`.');
  }
};

const globalMessage = (key: string): string =>
  `\`${key}: true\` outside \`apps/<app>/src/app.module.ts\` and its \`compose/<area>.ts\` groups makes a module global from the wrong place. Only the app registers a capability, once, with \`isGlobal: true\`; here keep the module's own default.`;

const judgeGlobalOption = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const role = ask.appRole(rel)?.entry;
  if (role === 'app.module.ts' || role === 'compose/<area>.ts' || inTestWorld(ask, rel)) return;
  walkValues(skeleton, ({ value, entry, object }) => {
    if (!entry || value.is !== 'literal' || value.value !== true) return;
    if (entry.name === 'isGlobal') report(CODE, rel, entry.at, globalMessage(entry.name));
    // a dynamic module literal `{ module: X, global: true }` is the same global registration
    else if (entry.name === 'global' && object?.entries.some(item => item.name === 'module')) report(CODE, rel, entry.at, globalMessage(entry.name));
  });
};

/** The class a `@Module` import entry names: `X` itself, or the `X` of `X.register(...)`. */
const moduleReference = (entry: Value): string | null => {
  if (entry.is === 'name') return entry.name.includes('.') ? null : entry.name;
  const called = entry.is === 'call' && entry.of.is === 'name' ? entry.of.name.split('.') : [];
  return called.length === 2 ? called[0] as string : null;
};

const judgeForeignModules = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  if ((ask.slotOf(rel) ?? '').startsWith('be.app.')) return;
  const here = ask.ownerOf(rel);
  for (const item of allClasses(skeleton)) {
    const written = entryOf((item.decorators ?? []).find(decorator => decorator.name === 'Module')?.args?.[0], 'imports');
    for (const entry of written?.is === 'array' ? written.items : []) {
      const name = moduleReference(entry);
      const file = name === null ? null : ask.origin(rel, name)?.file ?? null;
      const there = file === null ? null : ask.ownerOf(file);
      // a package module is `be-infra-owner`'s concern; the same owner is one owner
      if (there !== null && there !== here) report(CODE, rel, entry.at, `\`${name ?? ''}\` is a module of another owner. A capability's representative module is registered once in \`app.module.ts\` and consumed through its \`Inject*()\` decorators; only a transport module may import its own feature's application module, and a representative its own sub-modules.`);
    }
  }
};

const judgeTypedBuilder = ({ report }: Judging, { rel, skeleton }: TreeFile): void => {
  walkValues(skeleton, ({ value }) => {
    if (value.is === 'new' && value.of.is === 'name' && value.of.name === BUILDER && !value.types?.length) report(CODE, rel, value.at, '`ConfigurableModuleBuilder` has no options type. Write `new ConfigurableModuleBuilder<CapabilityOptions>()` so `register` is checked.');
  });
};

const judgeFactories = ({ report }: Judging, { rel, skeleton }: TreeFile): void => {
  for (const item of modulesOf(skeleton)) {
    for (const member of item.members) {
      const { name } = member;
      if (name === null || name.startsWith('#') || member.abstract || !['method', 'getter', 'setter', 'property'].includes(member.form)) continue;
      if (OTHER_FACTORIES.has(name)) report(CODE, rel, member.at, `\`${name}\` is not a module factory of this codebase. The only factory is \`static register(options)\`: options are parsed once in \`main.ts\`, so there is no \`forRoot\`, \`forFeature\` or \`registerAsync\`.`);
      else if (member.form !== 'property' && name === 'register' && !member.static) report(CODE, rel, member.at, '`register` builds a dynamic module and must be `static`; an instance method cannot be called from `imports`.');
    }
  }
};

const judgeOneModule = ({ report }: Judging, { rel, skeleton }: TreeFile): void => {
  for (const item of modulesOf(skeleton).slice(1)) report(CODE, rel, item.at, 'This file declares a second `@Module` class. One transport or application module has one file; split this one out.');
};

/** `{ kind, name, representative }` of a `<x>.module.ts` or `<x>.module-definition.ts` of a product tier, else null. */
interface ModuleFile { readonly kind: 'module' | 'definition'; readonly name: string; readonly representative: boolean }
const moduleFileOf = (ask: Ask, rel: string): ModuleFile | null => {
  const base = rel.slice(rel.lastIndexOf('/') + 1);
  const suffix = ['.module-definition.ts', '.module.ts'].find(item => base.endsWith(item));
  const tier = ask.tierOf(rel);
  if (!suffix || !MODULE_TIERS.has(tier)) return null;
  const root = ask.ownerOf(rel);
  const representative = CAPABILITY_TIERS.has(tier) && root !== null && rel.slice(root.length + 1) === `${root.split('/').at(-1) ?? ''}${suffix}`;
  return { kind: suffix === '.module.ts' ? 'module' : 'definition', name: base.slice(0, -suffix.length), representative };
};

interface Call { readonly name: string; readonly args: readonly Value[] | null }

/** The calls written on a `new ConfigurableModuleBuilder<...>()`, from it outward, and that `new`; null for any other value. */
const builderChain = (value: Value): { start: Value; calls: readonly Call[] } | null => {
  const layers: Call[] = [];
  let current = value;
  for (;;) {
    if (current.is === 'call' && current.of.is === 'member') { layers.unshift({ name: current.of.name, args: current.args }); current = current.of.of; }
    else if (current.is === 'member') { layers.unshift({ name: current.name, args: null }); current = current.of; }
    else break;
  }
  if (current.is !== 'new' || current.of.is !== 'name' || current.of.name !== BUILDER) return null;
  const end = layers.findIndex(item => item.args === null);
  return { start: current, calls: end < 0 ? layers : layers.slice(0, end) };
};

const isLiteral = (value: Value | undefined, wanted: string | boolean): boolean => value?.is === 'literal' && value.value === wanted;

const chainFaults = (calls: readonly Call[], representative: boolean): string[] => {
  const missing: string[] = [];
  const extras = calls.find(item => item.name === 'setExtras');
  const named = calls.find(item => item.name === 'setClassMethodName');
  if (representative) {
    if (!isLiteral(entryOf(extras?.args?.[0], 'isGlobal'), false)) missing.push('`.setExtras({ isGlobal: false }, ...)` is missing or does not default `isGlobal` to a literal `false`');
    if (named && !isLiteral(named.args?.[0], 'register')) missing.push('`.setClassMethodName(...)` names a factory other than "register"');
  } else {
    if (extras) missing.push('a sub-module, feature or transport module is never global, so it has no `.setExtras(...)`');
    if (!named || !isLiteral(named.args?.[0], 'register')) missing.push('`.setClassMethodName("register")` is missing');
  }
  if (calls.at(-1)?.name !== 'build') missing.push('the chain does not end in `.build()`');
  return missing;
};

const helperFaults = (imported: string, wanted: string, isTyped: boolean): string[] => {
  if (imported !== 'defineConfigurableModule' && imported !== 'defineCapabilityModule') return [`\`${imported}\` is not a module definition helper`];
  const missing: string[] = [];
  if (imported !== wanted) missing.push(wanted === 'defineCapabilityModule' ? 'the representative module of a capability defines itself with `defineCapabilityModule`, which adds the `isGlobal` extra defaulting to false' : 'a sub-module, feature, transport or cli group is never global, so it defines itself with `defineConfigurableModule`');
  if (!isTyped) missing.push('the call does not state its options type (`<XOptions>`)');
  return missing;
};

const HELPER_SHAPE = '`defineCapabilityModule<XOptions>()` of `@starci/nest-kit` (or `new ConfigurableModuleBuilder<XOptions>().setExtras({ isGlobal: false }, (d, e) => ({ ...d, global: e.isGlobal })).build()`)';
const PLAIN_SHAPE = '`defineConfigurableModule<XOptions>()` of `@starci/nest-kit` (or `new ConfigurableModuleBuilder<XOptions>().setClassMethodName("register").build()`)';

const judgeDefinition = ({ report }: Judging, { rel, skeleton }: TreeFile, { representative }: ModuleFile): void => {
  const helper = representative ? 'defineCapabilityModule' : 'defineConfigurableModule';
  const shape = representative ? HELPER_SHAPE : PLAIN_SHAPE;
  const say = (at: At, missing: readonly string[]): void => { if (missing.length > 0) report(CODE, rel, at, `The module definition of this kind must be ${shape}: ${missing.join('; ')}.`); };
  const kit = importedNames(skeleton.uses, specifier => specifier === NEST_KIT);
  const chained = new Set<Value>();
  let isDefined = false;
  walkValues(skeleton, ({ value }) => {
    const local = value.is === 'call' && value.of.is === 'name' ? value.of.name : null;
    if (value.is === 'call' && local !== null && kit.has(local)) {
      isDefined = true;
      say(value.at, helperFaults(kit.get(local) as string, helper, Boolean(value.types?.length)));
      return;
    }
    const chain = builderChain(value);
    if (!chain || chained.has(chain.start)) return;
    chained.add(chain.start);
    isDefined = true;
    say(chain.start.at, chainFaults(chain.calls, representative));
  });
  if (!isDefined) say(FIRST, [`no \`${helper}<XOptions>()\` is called here`]);
};

/** `static register(options: typeof OPTIONS_TYPE): DynamicModule`, the one allowed override. */
const isRegisterOverride = (member: Member): boolean => {
  const [parameter, ...rest] = member.parameters ?? [];
  if (member.form !== 'method' || !member.static || !parameter || rest.length > 0) return false;
  if (parameter.name === null || parameter.value || parameter.access || parameter.readonly || parameter.decorators) return false;
  return parameter.type?.is === 'typeof' && parameter.type.name === 'OPTIONS_TYPE' && member.type?.is === 'name' && member.type.name === 'DynamicModule';
};

const judgeRegister = ({ report }: Judging, { rel, skeleton }: TreeFile, { name, representative }: ModuleFile): void => {
  for (const item of modulesOf(skeleton)) {
    for (const member of item.members) {
      if (member.name !== 'register' || member.abstract || !['method', 'getter', 'setter'].includes(member.form)) continue;
      if (!representative) report(CODE, rel, member.at, `\`${item.name ?? 'This class'}\` is a sub-module, feature module, transport module or cli group: it declares its providers in \`@Module({...})\` and has no \`register\` of its own. Only the representative module of a capability may override \`register\`.`);
      else if (!isRegisterOverride(member)) report(CODE, rel, member.at, `The only \`register\` a capability module may declare is the override \`static register(options: typeof OPTIONS_TYPE): DynamicModule\`, with \`OPTIONS_TYPE\` from \`./${name}.module-definition\`.`);
    }
  }
};

export const BE_CORE_MODULE_RULES: readonly TreeRule[] = [{
  codes: [CODE], sides: ['be'],
  judge(judging) {
    for (const file of judgedFiles(judging.tree)) {
      if (isDeclarationPath(file.rel)) continue;
      for (const judge of [judgeGlobalDecorators, judgeGlobalOption, judgeForeignModules, judgeTypedBuilder, judgeFactories, judgeOneModule]) judge(judging, file);
      const scope = isSpecPath(file.rel) ? null : moduleFileOf(judging.ask, file.rel);
      if (scope?.kind === 'definition') judgeDefinition(judging, file, scope);
      else if (scope) judgeRegister(judging, file, scope);
    }
  },
}];
