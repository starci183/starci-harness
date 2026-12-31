// be-compose-registration.mts - a CQRS handler is one provider of one module (BE_MODULE_HANDLER_REGISTRATION), and a class a module
// provides and exports is not provided again in the same application (BE_MODULE_PROVIDER_REREGISTRATION). Read from `@Module` alone.
import { byCodeUnit } from '../../../lib/list.mjs';
import { classesIn, lastName } from '../ask.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import type { At, Class, Value } from '../skeleton.mjs';
import { declaredAt, decoratorFrom, entryNamed, groupBy, rootModuleOf } from './be-compose-shared.mjs';

interface ModuleRecord {
  readonly name: string;
  readonly path: string;
  /** Class token to the places of this module that list it. */
  readonly providers: ReadonlyMap<string, readonly At[]>;
  readonly exports: ReadonlyMap<string, readonly At[]>;
}

interface Handler { readonly key: string | null; readonly name: string; readonly kind: string; readonly path: string; readonly at: At }

const declaredItems = (judging: Judging): { rel: string; item: Class; at: At }[] => [...judging.tree.files.values()]
  .flatMap(({ rel, skeleton }) => {
    const places = new Map(skeleton.declarations.flatMap(declaration => (declaration.is === 'class' ? [[declaration.class, declaration.at] as const] : [])));
    return classesIn(skeleton).map(item => ({ rel, item, at: places.get(item) ?? item.at }));
  });

/** The class of the app a value names, as `file#name`. */
const tokenOf = (judging: Judging, rel: string, value: Value): string | null => {
  const origin = declaredAt(judging, rel, value);
  return origin?.file && origin.declarations.some(item => item.is === 'class') ? `${origin.file}#${origin.name}` : null;
};

/** The class tokens a `providers` or `exports` list writes: a class, or what `provide` of a provider object names. */
const tokensOf = (judging: Judging, rel: string, list: Value | undefined): ReadonlyMap<string, At[]> => {
  const tokens = new Map<string, At[]>();
  for (const element of list?.is === 'array' ? list.items : []) {
    if (element.is === 'spread' || (element.is === 'object' && element.spreads)) continue;
    const written = element.is === 'object' ? entryNamed(element, 'provide')?.value : element;
    const key = written?.is === 'name' ? tokenOf(judging, rel, written) : null;
    if (!written || key === null) continue;
    const places = tokens.get(key);
    if (places) places.push(written.at); else tokens.set(key, [written.at]);
  }
  return tokens;
};

const HANDLERS = ['CommandHandler', 'QueryHandler'];

const discover = (judging: Judging): { modules: ModuleRecord[]; handlers: Handler[] } => {
  const modules: ModuleRecord[] = [];
  const handlers: Handler[] = [];
  for (const { rel, item, at } of declaredItems(judging)) {
    const module = decoratorFrom(judging, rel, item.decorators, 'Module', '@nestjs/common');
    const options = module?.args?.length === 1 ? module.args[0] : undefined;
    if (module) modules.push({ name: item.name ?? '(anonymous)', path: rel, providers: tokensOf(judging, rel, entryNamed(options, 'providers')?.value), exports: tokensOf(judging, rel, entryNamed(options, 'exports')?.value) });
    const kinds = HANDLERS.filter(kind => decoratorFrom(judging, rel, item.decorators, kind, '@nestjs/cqrs') !== undefined);
    const [kind] = kinds;
    if (kind !== undefined && kinds.length === 1) handlers.push({ key: item.name === null ? null : `${rel}#${lastName(item.name)}`, name: item.name ?? '(anonymous)', kind, path: rel, at });
  }
  return { modules, handlers };
};

/** The modules the runtime imports of each app root reach; a module no root reaches stands alone. */
const applications = ({ tree }: Judging, modules: readonly ModuleRecord[]): ModuleRecord[][] => {
  const roots = tree.config.apps.map(app => rootModuleOf(app.name)).filter(rel => modules.some(item => item.path === rel)).sort(byCodeUnit);
  if (roots.length === 0) return [[...modules]];
  const byFile = groupBy(modules, item => item.path);
  const bound = new Set<ModuleRecord>();
  const graphs = roots.map((root) => {
    const queue = [root];
    const seen = new Set<string>();
    const reachable: ModuleRecord[] = [];
    for (const file of queue) {
      if (seen.has(file)) continue;
      seen.add(file);
      for (const module of byFile.get(file) ?? []) { reachable.push(module); bound.add(module); }
      for (const link of tree.from.get(file) ?? []) if (link.runtime && !seen.has(link.to)) queue.push(link.to);
    }
    return reachable;
  });
  return [...graphs, ...modules.filter(item => !bound.has(item)).map(item => [item])];
};

const byPath = (a: { path: string }, b: { path: string }): number => a.path.localeCompare(b.path);

const judgeAgain = (judging: Judging, modules: readonly ModuleRecord[]): void => {
  const exported = new Set(modules.flatMap(module => [...module.providers.keys()].filter(key => module.exports.has(key))));
  const reported = new Set<string>();
  for (const graph of applications(judging, modules)) {
    for (const key of exported) {
      const [owner] = graph.filter(module => module.providers.has(key) && module.exports.has(key)).sort(byPath);
      if (!owner) continue;
      const registrations = graph.flatMap(module => (module.providers.get(key) ?? []).map(at => ({ module, path: module.path, at })))
        .sort((a, b) => byPath(a, b) || a.at - b.at);
      let isKept = false;
      for (const { module, at } of registrations) {
        if (module === owner && !isKept) { isKept = true; continue; }
        const identity = `${key}\0${module.path}\0${at}`;
        if (reported.has(identity)) continue;
        reported.add(identity);
        judging.report('BE_MODULE_PROVIDER_REREGISTRATION', module.path, at, `Class-token provider exported by ${owner.name} is registered again by ${module.name} in one application graph; import the owning module and preserve one class-token registration.`);
      }
    }
  }
};

export const COMPOSE_REGISTRATION_RULES: readonly TreeRule[] = [{
  codes: ['BE_MODULE_HANDLER_REGISTRATION', 'BE_MODULE_PROVIDER_REREGISTRATION'], sides: ['be'],
  judge(judging) {
    const selected = judging.tree.config.backend.moduleRegistration;
    if (!selected) return;
    const { modules, handlers } = discover(judging);
    judgeAgain(judging, modules);
    for (const handler of handlers) {
      const { key } = handler;
      if (key === null || !selected.handlerDecorators.includes(handler.kind)) continue;
      const count = modules.reduce((sum, module) => sum + (module.providers.get(key)?.length ?? 0), 0);
      if (count !== 1) judging.report('BE_MODULE_HANDLER_REGISTRATION', handler.path, handler.at, count === 0
        ? `${handler.kind} ${handler.name} is not registered as a direct class-token provider in a resolved Nest module.`
        : `${handler.kind} ${handler.name} has multiple direct module registrations; one owner must preserve its handler identity.`);
    }
  },
}];
