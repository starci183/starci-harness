// be-contracts-readonly.mts - what a class takes in is readonly: the injected members and constructor parameters, and the fields of a handled message.
import type { Ask } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import { nameAtOf, type At, type Decorator, type Member, type Parameter } from '../../../skeleton.mjs';
import { chainOf, classNamed, classesOfFiles, fromPackage, type PlacedClass } from './be-contracts-shared.mjs';

const RULE = 'BE_READONLY_BOUNDARY';
/** The decorators whose classes Nest builds, by the package that carries them. */
const CREATED: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['@nestjs/common', new Set(['Controller', 'Injectable'])],
  ['@nestjs/cqrs', new Set(['CommandHandler', 'QueryHandler'])],
  ['@nestjs/graphql', new Set(['Resolver'])],
]);
const HANDLERS: ReadonlySet<string> = new Set(['CommandHandler', 'QueryHandler']);
const INJECT: ReadonlySet<string> = new Set(['Inject']);

const isCreated = (ask: Ask, rel: string, decorator: Decorator): boolean => [...CREATED].some(([module, names]) => fromPackage(ask, rel, decorator.name, module, names) !== null);
const isInjected = (ask: Ask, rel: string, item: Member | Parameter): boolean => (item.decorators ?? []).some(entry => fromPackage(ask, rel, entry.name, '@nestjs/common', INJECT) !== null);
/** A constructor parameter that declares a member. */
const isMember = (item: Parameter): boolean => item.access !== undefined || item.readonly === true;
const constructorOf = (members: readonly Member[]): readonly Parameter[] => members.find(member => member.form === 'constructor')?.parameters ?? [];

type Demand = (rel: string, at: At, label: string) => void;

const demandOf = (judging: Judging): Demand => {
  const said = new Set<string>();
  return (rel, at, message) => {
    // A base class is reached from each of its subclasses.
    const key = `${rel}\0${at}\0${message}`;
    if (said.has(key)) return;
    said.add(key);
    judging.report(RULE, rel, at, message);
  };
};
const mustBeReadonly = (label: string): string => `${label} must be readonly; execution state must not mutate an injected dependency or received message.`;

/** The injected members of one class; of a class Nest builds every constructor parameter is injected. */
const judgeInjected = (ask: Ask, demand: Demand, { rel, item }: PlacedClass, isBuilt: boolean): void => {
  for (const member of item.members) {
    if (member.form === 'property' && !member.readonly && isInjected(ask, rel, member)) demand(rel, nameAtOf(member), mustBeReadonly(`Injected property ${member.name ?? '(computed)'}`));
  }
  for (const parameter of constructorOf(item.members)) {
    if ((isBuilt || isInjected(ask, rel, parameter)) && isMember(parameter) && !parameter.readonly) demand(rel, nameAtOf(parameter), mustBeReadonly(`Injected dependency ${parameter.name ?? '(computed)'}`));
  }
};

/** The fields of one class of a message. */
const judgeFields = (demand: Demand, { rel, item }: PlacedClass): void => {
  for (const member of item.members) {
    const name = member.name ?? '(computed)';
    if (member.form === 'property' && !member.static && !member.readonly) demand(rel, nameAtOf(member), mustBeReadonly(`Message field ${name}`));
    if (member.form === 'setter') demand(rel, nameAtOf(member), `Message field ${name} cannot expose a setter.`);
  }
  for (const parameter of constructorOf(item.members)) {
    if (isMember(parameter) && !parameter.readonly) demand(rel, nameAtOf(parameter), mustBeReadonly(`Message field ${parameter.name ?? '(computed)'}`));
  }
};

export const READONLY_RULES: readonly TreeRule[] = [{
  codes: [RULE], sides: ['be'],
  judge(judging) {
    const { tree, ask } = judging;
    const demand = demandOf(judging);
    for (const placed of classesOfFiles(tree.files.values())) {
      const { rel, item } = placed;
      const decorators = item.decorators ?? [];
      const isBuilt = decorators.some(entry => isCreated(ask, rel, entry));
      if (isBuilt || item.members.some(member => isInjected(ask, rel, member) || (member.form === 'constructor' && (member.parameters ?? []).some(entry => isInjected(ask, rel, entry))))) {
        // What a built class inherits from the app is injected the same way.
        for (const link of isBuilt ? chainOf(ask, tree, placed) : [placed]) judgeInjected(ask, demand, link, isBuilt);
      }
      for (const decorator of decorators) {
        if (fromPackage(ask, rel, decorator.name, '@nestjs/cqrs', HANDLERS) === null) continue;
        const [argument] = decorator.args ?? [];
        const message = argument?.is === 'name' ? classNamed(ask, tree, rel, argument.name) : null;
        if (message) for (const link of chainOf(ask, tree, message)) judgeFields(demand, link);
      }
    }
  },
}];
