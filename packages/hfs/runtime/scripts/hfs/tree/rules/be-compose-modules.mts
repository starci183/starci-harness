// be-compose-modules.mts - the module graph: an app lists a capability once and app-wide, a sub-module has one importer
// (BE_MODULE_SHAPE register-once), a feature has one module per transport (BE_MODULE_SHAPE module-per-transport), and every module
// is built from a definition and imported through `register` (BE_MODULE_DEFINITION_MISSING).
import fs from 'node:fs';
import path from 'node:path';
import { treeOf } from '../../architecture/required-files.mjs';
import { appAllowsProtocol, type AppRef } from '../../slots.mjs';
import { isTestWorldSlot } from '../../test-world-slot.mjs';
import { trimTrailingSlashes } from '../../trailing-slashes.mjs';
import { byCodeUnit } from '../../../lib/list.mjs';
import { classesIn, lastName } from '../ask.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import type { TreeFile } from '../side-tree.mjs';
import { atOf, type At, type Class, type Value } from '../skeleton.mjs';
import { compositionOf, declaredAt, entryNamed, groupBy, isComposeGroup, isFrom, isModuleClass, rootModuleOf, rootsOf, walkFile, walkValue } from './be-compose-shared.mjs';

const SHAPE = 'BE_MODULE_SHAPE';
const CAPABILITY_TIERS: ReadonlySet<string> = new Set(['domain', 'platform', 'integrations']);

interface Module { readonly name: string; readonly file: TreeFile; readonly at: At; readonly item: Class }
type Modules = ReadonlyMap<string, Module>;

/** The `@Module` classes a file declares at its top level, each with the place of its statement. */
const declaredModules = (judging: Judging, file: TreeFile): Module[] => file.skeleton.declarations.flatMap(declaration => (declaration.is === 'class' && declaration.class.name !== null && isModuleClass(judging, file.rel, declaration.class)
  ? [{ name: declaration.class.name, file, at: declaration.at, item: declaration.class }] : []));

const modulesOf = (judging: Judging): Modules => new Map([...judging.tree.files.values()].flatMap(file => declaredModules(judging, file).map(module => [`${file.rel}#${module.name}`, module] as const)));

/** The module a value names. A name a statement of a body binds is unknown, unless the file declares or imports a module of it. */
const targetOf = (judging: Judging, modules: Modules, rel: string, value: Value): { key: string; module: Module } | null => {
  const origin = declaredAt(judging, rel, value);
  if (!origin?.file) return null;
  const key = `${origin.file}#${origin.name}`;
  const module = modules.get(key);
  return module ? { key, module } : null;
};

const isRegister = (value: Value): value is Extract<Value, { is: 'call' | 'new' }> => value.is === 'call' && value.of.is === 'name' && value.of.name.endsWith('.register');
const isTrue = (value: Value | undefined): boolean => value?.is === 'literal' && value.value === true;

/** One place that imports or registers a module. */
interface Reference {
  readonly rel: string;
  readonly at: At;
  readonly key: string;
  readonly target: Module;
  readonly isRegister: boolean;
  readonly viaImports: boolean;
  /** The module class it is written in, else the file. */
  readonly importer: string;
  readonly importerOwner: string | null;
  readonly options: Value | undefined;
  readonly isRoot: boolean;
}

const isAppRoot = (file: TreeFile): boolean => Boolean(file.slot?.startsWith('be.app.')) && (path.posix.basename(file.rel) === 'app.module.ts' || isComposeGroup(file.rel));

/** The references of one file, and its `isGlobal: true` where no app is composed. */
const referencesOf = (judging: Judging, modules: Modules, file: TreeFile): Reference[] => {
  const found: Reference[] = [];
  const seen = new Set<Value>();
  const isRoot = isAppRoot(file);
  const note = (value: Value, viaImports: boolean, of: Class | undefined): void => {
    if (seen.has(value) || (value.is === 'call' && !isRegister(value))) return;
    const target = isRegister(value) ? targetOf(judging, modules, file.rel, { is: 'name', name: (value.of as { name: string }).name.slice(0, -'.register'.length), at: value.at }) : targetOf(judging, modules, file.rel, value);
    if (!target) return;
    seen.add(value);
    const enclosing = of && isModuleClass(judging, file.rel, of) ? `${file.rel}#${of.name ?? ''}` : file.rel;
    found.push({ rel: file.rel, at: value.at, key: target.key, target: target.module, isRegister: isRegister(value), viaImports, importer: enclosing,
      importerOwner: file.owner?.root ?? null, options: value.is === 'call' ? value.args[0] : undefined, isRoot });
  };
  walkFile(file.skeleton, (value, root) => {
    const imports = entryNamed(value, 'imports')?.value;
    if (imports?.is === 'array') for (const element of imports.items) note(element, true, root.of);
    else if (value.is === 'array' && isComposeGroup(file.rel)) for (const element of value.items) note(element, true, root.of);
    else if (isRegister(value)) note(value, false, root.of);
    const global = entryNamed(value, 'isGlobal');
    if (global && isTrue(global.value) && !isRoot) judging.report(SHAPE, file.rel, global.at, '`isGlobal: true` appears only in the app root (apps/<app>/src/app.module.ts or a group of apps/<app>/src/compose/), where the representative module of a capability is registered; a module never decides its own globality.');
  });
  return found;
};

const appOfRoot = ({ tree }: Judging, rel: string): string | null => tree.config.apps
  .find(app => rel === rootModuleOf(app.name) || (isComposeGroup(rel) && rel.startsWith(`apps/${app.name}/src/compose/`)))?.name ?? null;

const judgeRoots = (judging: Judging, references: readonly Reference[]): void => {
  for (const app of judging.tree.config.apps) {
    const listed = new Set<string>();
    for (const item of references.filter(entry => appOfRoot(judging, entry.rel) === app.name)) {
      if (listed.has(item.key)) judging.report(SHAPE, item.rel, item.at, `${item.target.name} is registered more than once in the root of app ${app.name}; a module is listed once in the composition a process loads.`);
      listed.add(item.key);
    }
  }
  for (const item of references) {
    if (!CAPABILITY_TIERS.has(item.target.file.tier ?? '') || (!item.viaImports && !item.isRegister)) continue;
    const { name } = item.target;
    if (!item.isRegister) judging.report(SHAPE, item.rel, item.at, `${name} is listed in imports as a bare class; the representative module of a capability is registered in the app root as ${name}.register({ isGlobal: true, ...options }).`);
    else if (!isTrue(entryNamed(item.options, 'isGlobal')?.value)) judging.report(SHAPE, item.rel, item.at, `${name} is registered in the app root without the literal \`isGlobal: true\`; write ${name}.register({ isGlobal: true, ...options }).`);
  }
};

const judgeImporters = (judging: Judging, references: readonly Reference[], inApps: ReadonlyMap<string, ReadonlySet<string>>): void => {
  for (const [key, list] of groupBy(references.filter(item => !item.isRoot && item.viaImports), item => item.key)) {
    const [first] = list;
    if (!first) continue;
    const { target } = first;
    const apps = inApps.get(key);
    if (apps) {
      for (const item of list) judging.report(SHAPE, item.rel, item.at, `${target.name} is registered in the root of app ${[...apps].sort(byCodeUnit).join(', ')}, so no other module imports it; consume it through its Inject*() decorators.`);
      continue;
    }
    const importers = new Set(list.map(item => item.importer));
    const owner = target.file.owner?.root;
    const isFeatureCase = target.file.tier === 'feature' && owner !== undefined && list.every(item => item.importerOwner === owner);
    if (importers.size <= 1 || isFeatureCase) continue;
    for (const item of list.filter(entry => entry.importer !== first.importer)) judging.report(SHAPE, item.rel, item.at, `${target.name} is imported by ${importers.size} modules; a sub-module has exactly one importer, its parent. Another capability's module is consumed through its Inject*() decorators, never imported.`);
  }
};

const REGISTER_ONCE: TreeRule = {
  codes: [SHAPE], sides: ['be'],
  judge(judging) {
    const modules = modulesOf(judging);
    // The test world composes apps the way an app root does: it is no importer of a module.
    const references = [...judging.tree.files.values()].filter(file => !isTestWorldSlot(file.slot)).flatMap(file => referencesOf(judging, modules, file));
    const roots = references.filter(item => item.isRoot);
    const inApps = new Map<string, Set<string>>();
    for (const item of roots) {
      const apps = inApps.get(item.key) ?? new Set<string>();
      inApps.set(item.key, apps.add(appOfRoot(judging, item.rel) ?? item.rel));
    }
    judgeRoots(judging, roots);
    judgeImporters(judging, references, inApps);
  },
};

/** Where a feature file sits: its owner root, feature name, transport protocol, the path below the owner and, for a composed root (be.cli), who composes it. */
interface Place {
  readonly root: string;
  readonly feature: string;
  readonly protocol: string | null;
  readonly below: readonly string[];
  readonly slot: string | null;
  readonly composedBy: readonly string[] | null;
}

const placeOfFeature = ({ tree, ask }: Judging, rel: string): Place | null => {
  const { hfs } = tree.config;
  const owner = rel.startsWith('../') ? null : hfs.ownerOf(rel);
  if (!owner || hfs.slot(owner.slot)?.tier !== 'feature') return null;
  const composedBy = hfs.slot(owner.slot)?.composedBy ?? null;
  const below = rel.slice(owner.root.length + 1).split('/');
  const protocol = !composedBy && below[0] === 'transport' && below.length > 2 ? below[1] ?? null : null;
  return { root: owner.root, feature: path.posix.basename(owner.root), protocol, below, slot: ask.slotOf(rel), composedBy };
};

/** The module a feature file may declare: of its transport folder, of the feature, or of its folder in a composed root. */
const ownModuleOf = (place: Place, rel: string): string => {
  const folder = path.posix.dirname(rel);
  if (place.composedBy) return `${folder}/${path.posix.basename(folder)}.module.ts`;
  return place.protocol === null ? `${place.root}/${place.feature}.module.ts` : `${place.root}/transport/${place.protocol}/${place.feature}-${place.protocol}.module.ts`;
};

const DEFINITION_FILE = /\.module-definition\.[cm]?tsx?$/u;
const definitionOf = (module: string): string => module.replace(/\.module\.([cm]?tsx?)$/u, '.module-definition.$1');
const HELPERS = ['defineConfigurableModule', 'defineCapabilityModule'];

const judgeFileShapes = (judging: Judging): void => {
  for (const rel of [...treeOf(judging.tree.config.root).files].sort(byCodeUnit)) {
    const place = placeOfFeature(judging, rel);
    if (!place) continue;
    const base = path.posix.basename(rel);
    const own = definitionOf(ownModuleOf(place, rel));
    if (DEFINITION_FILE.test(base) && rel !== own) judging.report(SHAPE, rel, atOf(1, 1), `${rel} is a module-definition that is not beside a module of feature ${place.feature}; the definition of a module is its sibling ${path.posix.basename(own)}, one per application module, transport module or cli folder.`);
    if (!place.protocol || !/\.module\.[cm]?tsx?$/u.test(base)) continue;
    const expected = `${place.feature}-${place.protocol}.module.ts`;
    if (place.below.length !== 3 || base !== expected) judging.report(SHAPE, rel, atOf(1, 1), `${rel} is a second module of the ${place.protocol} transport of ${place.feature}; a transport folder has exactly one module, transport/${place.protocol}/${expected}, never one module per operation. List the operation's providers in that module and delete this file.`);
  }
};

/** A module class, a definition builder or a configurable base in a feature file that is not the module or definition it belongs to. */
const judgeFeatureFile = (judging: Judging, file: TreeFile, place: Place): void => {
  const own = ownModuleOf(place, file.rel);
  const isDefinition = file.rel === definitionOf(own);
  const say = (at: At, message: string): void => { judging.report(SHAPE, file.rel, at, message); };
  for (const module of declaredModules(judging, file)) {
    if (file.rel === own) continue;
    if (place.composedBy) say(module.at, `${module.name} is a Nest module declared in ${file.rel}; every folder of ${place.root} holds exactly one static module named after it (${own}), never a module per command.`);
    else say(module.at, `${module.name} is a Nest module declared in ${file.rel}; a feature declares exactly its application module (${place.feature}.module.ts) and one module per transport folder (${place.feature}-<protocol>.module.ts), never a module per operation.`);
  }
  if (!isDefinition) {
    walkFile(file.skeleton, (value) => {
      if ((value.is !== 'new' && value.is !== 'call') || value.of.is !== 'name') return;
      const written = value.of.name;
      if (value.is === 'new' && isFrom(judging, file.rel, written, 'ConfigurableModuleBuilder', '@nestjs/common')) {
        say(value.at, `ConfigurableModuleBuilder builds the module definition of one module; in feature ${place.feature} it is written only in ${path.posix.basename(definitionOf(own))}, beside ${path.posix.basename(own)}.`);
      } else if (value.is === 'call' && HELPERS.some(name => isFrom(judging, file.rel, written, name, '@starci/nest-kit'))) {
        say(value.at, `${written} builds the module definition of one module; in feature ${place.feature} it is written only in ${path.posix.basename(definitionOf(own))}, beside ${path.posix.basename(own)}.`);
      }
    });
  }
  if (file.rel === own) return;
  for (const item of classesIn(file.skeleton)) {
    const base = item.extends?.value;
    if (base?.is === 'name' && isFrom(judging, file.rel, base.name, 'ConfigurableModuleClass', '@nestjs/common')) say(base.at, `ConfigurableModuleClass is extended by the module of its own definition only (${path.posix.basename(own)}); feature ${place.feature} declares no other configurable module.`);
  }
};

/** What an app lists of a feature: the transport modules of its kind, or the root module of a composed root. */
const judgeListed = (judging: Judging, rel: string, at: At, app: AppRef, module: Module, place: Place, composedBy: ReadonlyMap<string, readonly string[]>): void => {
  const say = (message: string): void => { judging.report(SHAPE, rel, at, message); };
  if (place.composedBy) {
    const rootModule = `${place.root}/${place.feature}.module.ts`;
    if (!place.composedBy.includes(app.kind)) say(`App ${app.name} is of kind ${app.kind} and lists ${module.name} from ${place.root}; only an app of kind ${place.composedBy.join(', ')} composes that root.`);
    else if (module.file.rel !== rootModule) say(`App ${app.name} lists ${module.name}, a group module inside ${place.root}; the app lists the root module (${rootModule}), which imports every group module.`);
  } else if (place.protocol === null) {
    say(`App ${app.name} lists ${module.name}, the application module of feature ${place.feature}; apps import only transport modules (${place.feature}-<protocol>.module.ts), which import the application module themselves.`);
  } else if (!appAllowsProtocol(app, place.protocol, composedBy, place.slot ?? undefined)) {
    const allowed = app.kind === 'server' ? [...(app.transports ?? [])].sort(byCodeUnit) : [...composedBy].filter(([, kinds]) => kinds.includes(app.kind)).map(([protocol]) => protocol).sort(byCodeUnit);
    say(`App ${app.name} is of kind ${app.kind} and lists ${module.name}, a ${place.protocol} transport module; an app of kind ${app.kind} composes ${allowed.length ? `${allowed.join(', ')} transports only` : 'no transport module'}.`);
  }
};

const judgeApps = (judging: Judging, modules: Modules): void => {
  const { hfs } = judging.tree.config;
  const composedBy = new Map(hfs.slots().flatMap(slot => (slot.composedBy && !slot.owner ? [[path.posix.basename(trimTrailingSlashes(slot.path)), slot.composedBy] as const] : [])));
  for (const app of hfs.repo.apps) {
    for (const rel of compositionOf(judging, app.name)) {
      const file = judging.tree.files.get(rel);
      if (!file) continue;
      const seen = new Set<Value>();
      const listed = (value: Value): void => {
        if (seen.has(value) || (value.is === 'call' && !isRegister(value))) return;
        const target = targetOf(judging, modules, rel, isRegister(value) ? { is: 'name', name: (value.of as { name: string }).name.slice(0, -'.register'.length), at: value.at } : value);
        const place = target ? placeOfFeature(judging, target.module.file.rel) : null;
        if (!target || !place) return;
        seen.add(value);
        judgeListed(judging, rel, value.at, app, target.module, place, composedBy);
      };
      for (const root of rootsOf(file.skeleton)) {
        walkValue(root.value, (value) => {
          const imports = entryNamed(value, 'imports')?.value;
          if (imports?.is === 'array') for (const element of imports.items) listed(element);
          else if (value.is === 'array' && isComposeGroup(rel)) for (const element of value.items) listed(element);
          else if (isRegister(value)) listed(value);
        });
      }
    }
  }
};

const PER_TRANSPORT: TreeRule = {
  codes: [SHAPE], sides: ['be'],
  judge(judging) {
    judgeFileShapes(judging);
    for (const file of judging.tree.files.values()) {
      const place = placeOfFeature(judging, file.rel);
      if (place) judgeFeatureFile(judging, file, place);
    }
    judgeApps(judging, modulesOf(judging));
  },
};

const DEFINITION = 'BE_MODULE_DEFINITION_MISSING';
/** The tiers whose `<x>.module.ts` files are modules of the product. */
const MODULE_TIERS: ReadonlySet<string> = new Set(['feature', 'domain', 'platform', 'integrations', 'projections', 'queues', 'events']);
const isSpec = (rel: string): boolean => /\.(?:spec|test)\.[cm]?[jt]sx?$|-spec\.[cm]?[jt]sx?$/u.test(rel);

/** `acme-pay-feed-http` gives `AcmePayFeedHttpOptions`. */
const optionsTypeOf = (name: string): string => `${name.replace(/(?:^|-)(\w)/gu, (_: string, letter: string) => letter.toUpperCase())}Options`;

const isModuleByName = (item: Class): boolean => (item.decorators ?? []).some(entry => entry.name === 'Module');

const judgeDefinition = (judging: Judging, file: TreeFile): void => {
  const { rel, skeleton } = file;
  const base = path.posix.basename(rel);
  const isModuleFile = base.endsWith('.module.ts') && MODULE_TIERS.has(judging.ask.tierOf(rel) ?? '');
  const name = base.slice(0, -'.module.ts'.length);
  const say = (at: At, message: string): void => { judging.report(DEFINITION, rel, at, message); };
  if (isModuleFile) {
    const folder = path.dirname(path.join(judging.tree.config.root, ...rel.split('/')));
    const type = optionsTypeOf(name);
    if (!fs.existsSync(path.join(folder, `${name}.module-definition.ts`))) say(atOf(1, 1), `\`${name}.module.ts\` has no sibling \`${name}.module-definition.ts\`. Every module builds its base class: \`export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN, OPTIONS_TYPE } = new ConfigurableModuleBuilder<${type}>().setClassMethodName("register").build()\`.`);
    if (!fs.existsSync(path.join(folder, `${name}.options.ts`))) say(atOf(1, 1), `\`${name}.module.ts\` has no sibling \`${name}.options.ts\`. Declare \`export type ${type} = EmptyOptions\` there (\`import type { EmptyOptions } from @starci/common\`, with a one-line doc saying the module takes no options yet), or its real options.`);
    const definition = skeleton.uses.filter(use => use.form === 'import' && use.specifier === `./${name}.module-definition`).flatMap(use => use.names ?? []);
    for (const declaration of skeleton.declarations) {
      const item = declaration.is === 'class' ? declaration.class : declaration.is === 'variable' && declaration.value?.is === 'class' ? declaration.value.class : null;
      if (!item || !isModuleByName(item)) continue;
      const extended = item.extends?.value.is === 'name' ? item.extends.value.name : null;
      if (definition.some(binding => binding.as === extended && binding.name === 'ConfigurableModuleClass')) continue;
      const label = item.name ?? 'This class';
      say(declaration.at, `\`${label}\` must be \`@Module({...}) export class ${label} extends ConfigurableModuleClass {}\` with \`ConfigurableModuleClass\` imported from \`./${name}.module-definition\`.`);
    }
  }
  walkFile(skeleton, (value) => {
    const imports = entryNamed(value, 'imports')?.value;
    for (const entry of imports?.is === 'array' ? imports.items : []) {
      if (entry.is !== 'name' || entry.name.includes('.')) continue;
      const origin = declaredAt(judging, rel, entry);
      if (origin?.file && origin.declarations.some(item => item.is === 'class' && isModuleByName(item.class))) say(entry.at, `\`${lastName(entry.name)}\` is imported as a bare class. Every module is registered through its definition: write \`${entry.name}.register({...})\` (\`{}\` when it takes no options).`);
    }
  });
};

const MODULE_DEFINITION: TreeRule = {
  codes: [DEFINITION], sides: ['be'],
  judge(judging) {
    for (const file of judging.tree.sources.values()) {
      if (!isSpec(file.rel) && !isTestWorldSlot(file.slot)) judgeDefinition(judging, file);
    }
  },
};

export const COMPOSE_MODULE_RULES: readonly TreeRule[] = [REGISTER_ONCE, PER_TRANSPORT, MODULE_DEFINITION];
