// be-compose-shared.mts - what the composition rules share: the values a file writes outside a function body, what a value
// names, and where an app is composed.
import { calledName, lastName, type Origin } from '../ask.mjs';
import type { Judging } from '../rule.mjs';
import { atOf, placeOf, type At, type Class, type Decorator, type Entry, type Skeleton, type Value } from '../skeleton.mjs';

/** A value and the class it is written in: in its decorators or in its members. */
export interface Root { readonly value: Value; readonly of?: Class }

const decoratorValues = (decorators: readonly Decorator[] | undefined): readonly Value[] => (decorators ?? []).flatMap(item => item.args ?? []);

const classRoots = (item: Class): Root[] => [
  ...decoratorValues(item.decorators),
  ...item.members.flatMap(member => [
    ...decoratorValues(member.decorators), ...(member.value ? [member.value] : []), ...(member.gives ? [member.gives] : []),
    ...(member.parameters ?? []).flatMap(parameter => [...decoratorValues(parameter.decorators), ...(parameter.value ? [parameter.value] : [])]),
  ]),
].map(value => ({ value, of: item }));

/** Every value written at the top level of a file, in decorators, in class fields and at the end of a static method of a module. */
export const rootsOf = (skeleton: Skeleton): readonly Root[] => [
  ...skeleton.declarations.flatMap((item): Root[] => {
    if (item.is === 'class') return classRoots(item.class);
    if (item.is !== 'variable' || !item.value) return [];
    return item.value.is === 'class' ? classRoots(item.value.class) : [{ value: item.value }];
  }),
  ...(skeleton.gives ? [{ value: skeleton.gives }] : []),
];

const childrenOf = (value: Value): readonly Value[] => {
  if (value.is === 'call' || value.is === 'new') return [value.of, ...value.args];
  if (value.is === 'object') return [...value.entries.map(item => item.value), ...(value.spreads ?? [])];
  if (value.is === 'array') return value.items;
  if (value.is === 'spread' || value.is === 'await' || value.is === 'member') return [value.of];
  if (value.is === 'function') return value.gives ? [value.gives] : [];
  return value.is === 'class' ? classRoots(value.class).map(item => item.value) : [];
};

/** Visits a value and what is written in it, in the order of the text; `false` leaves the inside out. */
export const walkValue = (value: Value, visit: (inner: Value) => boolean | void): void => {
  if (visit(value) === false) return;
  for (const child of childrenOf(value)) walkValue(child, visit);
};

/** `walkValue` over every value of a file; a value two declarations share (a destructuring) is visited once. */
export const walkFile = (skeleton: Skeleton, visit: (inner: Value, root: Root) => boolean | void): void => {
  const seen = new Set<Value>();
  for (const root of rootsOf(skeleton)) {
    walkValue(root.value, (inner) => {
      if (seen.has(inner)) return false;
      seen.add(inner);
      return visit(inner, root);
    });
  }
};

export const entryNamed = (value: Value | undefined, name: string): Entry | undefined => (value?.is === 'object' ? value.entries.find(item => item.name === name) : undefined);

/** Where a name a file writes is declared, when the file of the app that declares it is known. */
export const declaredAt = (judging: Judging, rel: string, value: Value | undefined): Origin | null => {
  const written = calledName(value);
  return written === null ? null : judging.ask.origin(rel, written);
};

/** The classes an origin declares. */
export const classesOfOrigin = (origin: Origin | null): readonly { readonly item: Class; readonly at: At }[] => (origin?.declarations ?? [])
  .flatMap(item => (item.is === 'class' ? [{ item: item.class, at: item.at }] : []));

/** Whether a written name is `name` imported from the package `module`. */
export const isFrom = (judging: Judging, rel: string, written: string, name: string, module: string): boolean => {
  const origin = judging.ask.origin(rel, written);
  return origin?.module === module && origin.name === name;
};

/** The decorator of a class that is `name` of the package `module`. */
export const decoratorFrom = (judging: Judging, rel: string, decorators: readonly Decorator[] | undefined, name: string, module: string): Decorator | undefined =>
  (decorators ?? []).find(item => isFrom(judging, rel, item.name, name, module));

/** The call a decorator is written with starts after its `@`. */
export const afterAt = (at: At): At => {
  const { line, column } = placeOf(at);
  return atOf(line, column + 1);
};

/** The string a value says: a literal, or the name of a constant or an enum member that holds one, without a type wider than it. */
export const stringOf = (judging: Judging, rel: string, value: Value | undefined, depth = 0): string | null => {
  if (value?.is === 'literal') return typeof value.value === 'string' ? value.value : null;
  if (value?.is !== 'name' || depth > 5) return null;
  const answer = judging.tree.names.written(rel, value.name);
  if (answer?.found.is !== 'declared') return null;
  const { file, declarations } = answer.found;
  const [member, ...more] = answer.rest;
  if (more.length > 0) return null;
  for (const item of declarations) {
    if (item.is === 'enum' && member !== undefined) {
      const found = item.members.find(entry => entry.name === member)?.value;
      return typeof found === 'string' ? found : null;
    }
    if (item.is !== 'variable' || item.type?.is === 'basic') continue;
    const held = member === undefined ? item.value : entryNamed(item.value, member)?.value;
    return stringOf(judging, file, held, depth + 1);
  }
  return null;
};

/** `apps/<app>/src/compose/<area>.ts`: the module list of one area, which the root of the app spreads. */
export const isComposeGroup = (rel: string): boolean => /^apps\/[^/]+\/src\/compose\/[^/]+\.ts$/u.test(rel) && !/\.(?:spec|d)\.ts$/u.test(rel);

export const rootModuleOf = (app: string): string => `apps/${app}/src/app.module.ts`;

/** The root and the composition groups of an app, the root first; none when the side holds no root. */
export const compositionOf = ({ tree }: Judging, app: string): readonly string[] => {
  const root = rootModuleOf(app);
  if (!tree.files.has(root)) return [];
  const prefix = `apps/${app}/src/compose/`;
  return [root, ...[...tree.files.keys()].filter(rel => rel.startsWith(prefix) && isComposeGroup(rel)).sort()];
};

/** A `{ provide: <token>, … }` literal of an app root: where it is provided, and what `useClass` names. */
export interface Provider { readonly at: At; readonly used: Value | undefined; readonly rel: string }

const HELPER_DEPTH = 4;

/**
 * The providers of `name` of `module` an app root writes, in the order of its text. A call or a spread of a function or a constant
 * of the app is followed; its providers stand where the root calls it.
 */
export const providersOf = (judging: Judging, root: string, name: string, module: string): Provider[] => {
  const found: Provider[] = [];
  const seen = new Set<string>();
  const scan = (rel: string, value: Value, anchor: At | null, depth: number): void => {
    walkValue(value, (inner) => {
      if (inner.is === 'object') {
        const provide = entryNamed(inner, 'provide')?.value;
        if (provide?.is === 'name' && isFrom(judging, rel, provide.name, name, module)) found.push({ at: anchor ?? inner.at, used: entryNamed(inner, 'useClass')?.value, rel });
        return;
      }
      if (inner.is !== 'call' && inner.is !== 'spread') return;
      const helper = declaredAt(judging, rel, inner.of);
      if (!helper?.file || depth >= HELPER_DEPTH) return;
      const key = `${helper.file}\0${helper.name}`;
      if (seen.has(key)) return;
      seen.add(key);
      for (const item of helper.declarations) if (item.is === 'variable' && item.value) scan(helper.file, item.value, anchor ?? inner.at, depth + 1);
    });
  };
  const file = judging.tree.files.get(root);
  if (file) for (const item of rootsOf(file.skeleton)) scan(root, item.value, null, 0);
  return found.sort((a, b) => a.at - b.at);
};

/** Whether a class carries a decorator of the last name `Module` of `@nestjs/common`. */
export const isModuleClass = (judging: Judging, rel: string, item: Class): boolean => (item.decorators ?? [])
  .some(entry => lastName(entry.name) === 'Module' && isFrom(judging, rel, entry.name, 'Module', '@nestjs/common'));

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null;

/** One of the rule params of the catalog, unread. */
export const paramOf = ({ ask }: Judging, name: string): unknown => {
  const params: unknown = ask.params;
  return isRecord(params) ? params[name] : undefined;
};

/** The items under each key, in the order they come. */
export const groupBy = <Item, Key>(items: readonly Item[], keyOf: (item: Item) => Key): ReadonlyMap<Key, readonly Item[]> => {
  const groups = new Map<Key, Item[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item); else groups.set(keyOf(item), [item]);
  }
  return groups;
};
