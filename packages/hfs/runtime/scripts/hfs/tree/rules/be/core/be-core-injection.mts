// be-core-injection.mts - `BE_RAW_INJECT`: an injector decorates a constructor parameter, infrastructure is received through one, and the service locator and
// `forwardRef` of Nest are banned imports.
import path from 'node:path';
import type { Ask, Origin } from '../../../ask.mjs';
import { packageOf } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import type { Binding, Decorator, Parameter, Use, Written } from '../../../skeleton.mjs';
import { allClasses, decoratorsIn, isRelative, judgedFiles } from './be-core-shared.mjs';

const CODE = 'BE_RAW_INJECT';
const RAW_NAMES: ReadonlySet<string> = new Set(['Inject', 'InjectEntityManager', 'InjectDataSource', 'InjectQueue']);
/** A repository is not injected at all: that is BE_UNNAMED_DATA_ACCESS's line, not a choice of injector. */
const NOT_AN_INJECTOR_CHOICE = 'InjectRepository';
const DATABASE_RAW: ReadonlySet<string> = new Set(['InjectEntityManager', 'InjectDataSource']);
const INJECT_NAME = /^Inject(?:[A-Z][A-Za-z0-9]*)?$/u;

/** The name a decorator reaches and the package it comes from; a name nobody imports or declares is ambient. */
interface Callee { readonly name: string; readonly module: string | null; readonly ambient: boolean }

const calleeOf = (ask: Ask, rel: string, uses: readonly Use[], written: string): Callee => {
  const found = ask.origin(rel, written);
  if (found) return { name: found.name === '*' ? written : found.name, module: found.module, ambient: false };
  const [first = ''] = written.split('.');
  const isImported = uses.some(use => (use.names ?? []).some(item => item.as === first));
  return { name: written, module: null, ambient: !isImported };
};

const isRawInject = ({ name, module, ambient }: Callee): boolean => (module !== null ? INJECT_NAME.test(name) : ambient && RAW_NAMES.has(name));

const judgeDecorators = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  for (const { decorator, on, member } of decoratorsIn(skeleton)) {
    const callee = calleeOf(ask, rel, skeleton.uses, decorator.name);
    if (callee.name === NOT_AN_INJECTOR_CHOICE) continue;
    if (isRawInject(callee)) {
      const way = DATABASE_RAW.has(callee.name) ? '`@InjectEntityManagerOf("<database>")`' : "the owner's `Inject<Thing>()`";
      report(CODE, rel, decorator.at, `\`@${callee.name}(...)\` is a raw injection decorator. Decorate the constructor parameter with ${way} instead; the raw call belongs inside that injector in \`<owner>.decorators.ts\`.`);
    } else if (INJECT_NAME.test(callee.name) && on === 'member') {
      report(CODE, rel, decorator.at, `\`@${callee.name}()\` decorates a class property. Injectors decorate constructor parameters only; move the dependency to a constructor parameter.`);
    } else if (INJECT_NAME.test(callee.name) && on === 'parameter' && member?.form !== 'constructor') {
      report(CODE, rel, decorator.at, `\`@${callee.name}()\` decorates a parameter that is not a constructor parameter. Injectors decorate constructor parameters only.`);
    }
  }
};

// -- infrastructure needs an injector ----------------------------------------------------------------------------

/** A written type as its finding names it. */
const writtenName = (type: Written): string => (type.is === 'name' || type.is === 'import' ? type.name : type.is);

const infraOrigin = (ask: Ask, rel: string, own: string | null, type: Written): Origin | null => ask.origins(rel, type).find(origin => {
  if (origin.module !== null) return true;
  if (origin.file === null || (own !== null && ask.ownerOf(origin.file) === own)) return false;
  const tier = ask.tierOf(origin.file);
  return tier === 'platform' || tier === 'integrations';
}) ?? null;

/** Whether a decorator injects: it is named `Inject...`, or its injector is written to give a `TypedParameterDecorator<T>`. */
const injects = (ask: Ask, rel: string, uses: readonly Use[], decorator: Decorator): boolean => {
  if (!decorator.args) return false;
  if (INJECT_NAME.test(calleeOf(ask, rel, uses, decorator.name).name)) return true;
  const found = ask.origin(rel, decorator.name);
  return Boolean(found?.declarations.some(item => {
    const result = item.is === 'function' ? item.result : item.is === 'variable' && item.value?.is === 'function' ? item.value.result : undefined;
    return result?.is === 'name' && result.name === 'TypedParameterDecorator' && result.args?.length === 1;
  }));
};

/** Whether the import of this class is refused by itself: a package no file may import (BE_INFRA_OWNER) or the in-process bus (BE_EVENT_IN_PROCESS). */
const refusedAtImport = (ask: Ask, { module, name }: Origin): boolean => {
  const params = ask.params as unknown as { infraOwners: Readonly<Record<string, readonly string[]>>; eventBus: { imports: Readonly<Record<string, readonly string[]>> } };
  return module !== null && (params.infraOwners[module]?.length === 0 || params.eventBus.imports[module]?.includes(name) === true);
};

const judgeInfra = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const own = ask.ownerOf(rel);
  for (const item of allClasses(skeleton)) {
    const isNest = (item.decorators ?? []).some(decorator => ask.origin(rel, decorator.name)?.module?.startsWith('@nestjs/'));
    for (const member of item.members.filter(entry => entry.form === 'constructor')) {
      const parameters: readonly Parameter[] = member.parameters ?? [];
      // a class the container cannot construct takes what its caller hands it
      if (!isNest && !parameters.some(parameter => parameter.decorators)) continue;
      for (const parameter of parameters) {
        const { type } = parameter;
        const infra = type ? infraOrigin(ask, rel, own, type) : null;
        if (!type || !infra || refusedAtImport(ask, infra) || (parameter.decorators ?? []).some(decorator => injects(ask, rel, skeleton.uses, decorator))) continue;
        const where = infra.module !== null ? `package ${infra.module}` : `${ask.tierOf(infra.file ?? '') ?? ''} ${path.posix.basename(ask.ownerOf(infra.file ?? '') ?? '')}`;
        report(CODE, rel, parameter.at, `\`${infra.name || writtenName(type)}\` is infrastructure (${where}) and is injected here without an injector. Decorate the parameter with the owner's \`Inject<Thing>()\`; only domain services and types of this owner are injected by class.`);
      }
    }
  }
};

// -- the banned imports ------------------------------------------------------------------------------------------

const MODULE_REF_MESSAGE = '`ModuleRef` is a service locator that bypasses every injection rule. Inject the dependency through its `Inject<Thing>()` in the constructor; to break a constructor cycle, take `@InjectLazy(Token) private readonly x: LazyRef<T>` from `@starci/nest-kit` (with `lazyProvider(Token)`) and call `this.x.get()` in a method.';

/** Whether a name an import or a re-export binds is `forwardRef` of a package. */
const isForwardRef = ({ tree }: Judging, rel: string, specifier: string, name: string): boolean => {
  if (name !== 'forwardRef') return false;
  const found = tree.names.through(rel, specifier, name);
  return found?.is === 'package' ? packageOf(found.specifier) !== '' : !isRelative(specifier) && found === null;
};

const judgeImports = (judging: Judging, { rel, skeleton }: TreeFile): void => {
  for (const use of skeleton.uses) {
    if (use.form !== 'import' && use.form !== 'export') continue;
    for (const item of (use.names ?? []) as readonly Binding[]) {
      if (use.specifier === '@nestjs/core' && item.name === 'ModuleRef') judging.report(CODE, rel, item.at, MODULE_REF_MESSAGE);
      if (isForwardRef(judging, rel, use.specifier, item.name)) judging.report(CODE, rel, item.at, '`forwardRef(...)` hides an import or provider cycle. Break the cycle (move the shared part to a lower owner); it is a layering finding, not an injection detail.');
    }
  }
};

export const BE_CORE_INJECTION_RULES: readonly TreeRule[] = [{
  codes: [CODE], sides: ['be'],
  judge(judging) {
    for (const file of judgedFiles(judging.tree)) for (const judge of [judgeDecorators, judgeInfra, judgeImports]) judge(judging, file);
  },
}];
