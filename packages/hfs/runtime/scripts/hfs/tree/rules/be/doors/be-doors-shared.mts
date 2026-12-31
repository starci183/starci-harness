// be-doors-shared.mts - what the door rules ask of a skeleton and of the tree: every decorator and written value of a file, what a name or a constant holds,
// which owner a file is of, and what a class is given by injection.
import path from 'node:path';
import { lastName, type Ask } from '../../../ask.mjs';
import type { Finding, Judging, TreeRule } from '../../../rule.mjs';
import type { SideTree, TreeFile } from '../../../side-tree.mjs';
import { atOf, type At, type Class, type Declaration, type Decorator, type Member, type Skeleton, type Value, type Written } from '../../../skeleton.mjs';

/** The place of a finding about a whole file. */
export const FILE_AT: At = atOf(1, 1);

export const DOOR_SLOTS: readonly string[] = ['be.feature.realtime.graphql', 'be.feature.realtime.websocket', 'be.feature.realtime.sse'];
export const KIND_DOOR_SLOTS: readonly string[] = ['be.feature.webhooks.http', ...DOOR_SLOTS];

/** A file of a root package stands in no slot of the side. */
export const isPackage = (rel: string): boolean => rel.startsWith('../');
export const slotName = (file: TreeFile): string | null => (isPackage(file.rel) ? null : file.slot);
export const isSpec = (rel: string): boolean => /\.(?:spec|test)\.[cm]?[jt]sx?$|-spec\.[cm]?[jt]sx?$/u.test(rel);

/** The capability or feature a file is bound to by its slot, else the folder of its owner. */
export const ownerName = (ask: Ask, rel: string): string | null => {
  const { bindings = {} } = ask.classify(rel);
  return bindings['capability'] ?? bindings['feature'] ?? ask.ownerOf(rel)?.split('/').pop() ?? null;
};
export const isOwner = (ask: Ask, rel: string, tier: string, name: string): boolean => !isPackage(rel) && ask.tierOf(rel) === tier && ownerName(ask, rel) === name;

/** Every class of a file with the decorators written on it, its members and their parameters, and those of its functions. */
export const decoratorsIn = (skeleton: Skeleton): readonly Decorator[] => skeleton.declarations.flatMap((item) => {
  if (item.is === 'function') return item.parameters.flatMap(parameter => parameter.decorators ?? []);
  const found = item.is === 'class' ? item.class : item.is === 'variable' && item.value?.is === 'class' ? item.value.class : null;
  return found === null ? [] : [...found.decorators ?? [], ...found.members.flatMap(member => [...member.decorators ?? [], ...(member.parameters ?? []).flatMap(parameter => parameter.decorators ?? [])])];
});

/** A value and every value written inside it, a function's body left out. */
export function* valuesOf(value: Value): Generator<Value> {
  yield value;
  if (value.is === 'call' || value.is === 'new') for (const item of [value.of, ...value.args]) yield* valuesOf(item);
  else if (value.is === 'object') for (const item of [...value.entries.map(entry => entry.value), ...value.spreads ?? []]) yield* valuesOf(item);
  else if (value.is === 'array') for (const item of value.items) yield* valuesOf(item);
  else if (value.is === 'spread' || value.is === 'await' || value.is === 'member') yield* valuesOf(value.of);
}

/** The values written at the top of a file, in class fields, in defaults of parameters and as arguments of decorators. */
export const writtenValues = (skeleton: Skeleton): readonly Value[] => {
  const roots: Value[] = decoratorsIn(skeleton).flatMap(item => item.args ?? []);
  const ofClass = (item: Class): void => {
    for (const member of item.members) {
      if (member.value) roots.push(member.value);
      for (const parameter of member.parameters ?? []) if (parameter.value) roots.push(parameter.value);
    }
  };
  for (const item of skeleton.declarations) {
    if (item.is === 'variable' && item.value) roots.push(item.value);
    if (item.is === 'class') ofClass(item.class);
  }
  for (const item of skeleton.declarations) if (item.is === 'variable' && item.value?.is === 'class') ofClass(item.value.class);
  if (skeleton.gives) roots.push(skeleton.gives);
  return roots.flatMap(root => [...valuesOf(root)]);
};

/** A value with the file it is written in. */
interface Held { readonly rel: string; readonly value: Value }

/** What a written value is: a name of a constant is followed to what the constant holds, a property of a constant object included. */
export const follow = (tree: SideTree, rel: string, value: Value, seen: ReadonlySet<Value> = new Set()): Held => {
  if (value.is !== 'name' || seen.has(value)) return { rel, value };
  const answer = tree.names.written(rel, value.name);
  if (answer?.found.is !== 'declared') return { rel, value };
  const declared = answer.found.declarations.find(item => item.is === 'variable');
  if (declared?.is !== 'variable' || !declared.value) return { rel, value };
  let held = follow(tree, answer.found.file, declared.value, new Set([...seen, value]));
  for (const key of answer.rest) {
    const next = propertyOf(tree, held.rel, held.value, key);
    if (!next) return { rel, value };
    held = follow(tree, next.rel, next.value);
  }
  return held;
};

/** A property of an object that can be read from what is written, through constants and spreads; a written key outranks a spread. */
export const propertyOf = (tree: SideTree, rel: string, value: Value | undefined, name: string, seen: ReadonlySet<Value> = new Set()): Held | null => {
  if (!value || seen.has(value)) return null;
  const held = follow(tree, rel, value);
  if (held.value.is !== 'object') return null;
  const own = held.value.entries.findLast(entry => entry.name === name);
  if (own) return { rel: held.rel, value: own.value };
  for (const spread of [...held.value.spreads ?? []].reverse()) {
    const found = propertyOf(tree, held.rel, spread, name, new Set([...seen, value]));
    if (found) return found;
  }
  return null;
};

/** The enum member a written value names, `E.X` or a constant that holds it, with the file that declares the enum. */
export const enumMember = (tree: SideTree, rel: string, value: Value | undefined): { readonly file: string; readonly name: string; readonly member: string } | null => {
  if (value?.is !== 'name') return null;
  const answer = tree.names.written(rel, value.name);
  if (answer?.found.is !== 'declared') return null;
  const { file, name, declarations } = answer.found;
  if (declarations.some(item => item.is === 'enum')) return answer.rest.length === 1 ? { file, name, member: answer.rest[0] as string } : null;
  const held = follow(tree, rel, value);
  return held.value === value ? null : enumMember(tree, held.rel, held.value);
};

/** Whether a decorator injects: `Inject` of Nest, an injector of `@nestjs/typeorm`, or a function of a `*.decorators.ts` file. */
const isInjector = (ask: Ask, rel: string, decorator: Decorator): boolean => {
  if (decorator.name.includes('.')) return false;
  const origin = ask.origin(rel, decorator.name);
  if (!origin) return false;
  return (origin.module === '@nestjs/common' && origin.name === 'Inject') || origin.module === '@nestjs/typeorm' || origin.file?.endsWith('.decorators.ts') === true;
};

interface Injected { readonly name: string; readonly at: At; readonly type?: Written }

/** What a class is given: the parameters of its constructor, and the properties that carry a decorator of the kind asked. */
export const injectedOf = (ask: Ask, rel: string, item: Class, isAnyDecorator: boolean): readonly Injected[] => {
  const given = (name: string | null, at: At, type: Written | undefined): Injected => ({ name: name ?? '{…}', at, ...(type ? { type } : {}) });
  const parameters = item.members.find(member => member.form === 'constructor' && member.body)?.parameters ?? [];
  const injects = (member: Member): boolean => (member.decorators ?? []).some(decorator => isAnyDecorator || isInjector(ask, rel, decorator));
  return [
    ...parameters.map(parameter => given(parameter.name, parameter.at, parameter.type)),
    ...item.members.filter(member => member.form === 'property' && injects(member)).map(member => given(member.name, member.at, member.type)),
  ];
};

/** Whether a decorator is written as one of `names` of one of `modules`, renamed or through a namespace. */
export const isDecoratorOf = (ask: Ask, rel: string, decorator: Decorator, modules: string | readonly string[], names: string | readonly string[]): boolean => {
  const origin = ask.origin(rel, decorator.name);
  return origin?.module != null && [modules].flat().includes(origin.module) && [names].flat().includes(origin.name);
};
export const decoratedBy = (ask: Ask, rel: string, decorators: readonly Decorator[] | undefined, modules: string | readonly string[], names: string | readonly string[]): boolean =>
  (decorators ?? []).some(item => isDecoratorOf(ask, rel, item, modules, names));

/** The classes of a file, the declaration that names each with them. */
export const declaredClasses = (skeleton: Skeleton): readonly { readonly item: Class; readonly declaration: Declaration }[] => {
  const found: { item: Class; declaration: Declaration }[] = [];
  for (const declaration of skeleton.declarations) {
    if (declaration.is === 'class') found.push({ item: declaration.class, declaration });
    else if (declaration.is === 'variable' && declaration.value?.is === 'class') found.push({ item: declaration.value.class, declaration });
  }
  return found;
};

export { lastName };

/** The specifier a relative import spells, when nothing on disk answers it. */
export const spelled = (from: string, specifier: string): string | null => (specifier.startsWith('.') ? `${path.posix.join(path.posix.dirname(from), specifier)}.ts` : null);

export interface FileJudging extends Judging { readonly file: TreeFile; readonly say: (at: At, message: string) => void }

/** One rule of one code over every source of the back end. */
export const fileRule = (code: Finding['ruleId'], judge: (judging: FileJudging) => void, isJudged: (file: TreeFile) => boolean = () => true): TreeRule => ({
  codes: [code], sides: ['be'],
  judge(judging) {
    for (const file of judging.tree.sources.values()) if (isJudged(file)) judge({ ...judging, file, say: (at, message) => { judging.report(code, file.rel, at, message); } });
  },
});
