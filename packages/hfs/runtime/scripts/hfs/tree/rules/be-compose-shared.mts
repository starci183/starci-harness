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

/** Every value written at the top level of a file, in decorators, in class fields and at the end of a function or of a static method of a module. */
export const rootsOf = (skeleton: Skeleton): readonly Root[] => [
  ...skeleton.declarations.flatMap((item): Root[] => {
    if (item.is === 'class') return classRoots(item.class);
    if (item.is === 'function') return item.gives ? [{ value: item.gives }] : [];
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

/** What a name of the app stands for as a value: a constant holds it, a function or a method of a module gives it. */
export const heldBy = (origin: Origin | null): Value | undefined => {
  for (const item of origin?.declarations ?? []) {
    if (item.is === 'function') return item.gives;
    if (item.is === 'variable') return item.value?.is === 'function' ? item.value.gives : item.value;
  }
  return undefined;
};

/** An item of a list: the file it is written in, and where the list that was asked for holds it. */
export interface Item { readonly rel: string; readonly value: Value; readonly at: At }
/** The items of a list; `whole` is false when a part of it could not be read, and then nothing may be said to be missing. */
export interface Items { readonly items: readonly Item[]; readonly whole: boolean }

const HELPER_DEPTH = 6;

/** The items of a list as the code composes it: spreads, constants and functions of the app are followed. */
export const itemsOf = (judging: Judging, rel: string, list: Value): Items => {
  const items: Item[] = [];
  let whole = true;
  const read = (file: string, value: Value, anchor: At | null, depth: number): void => {
    if (value.is === 'array') {
      for (const item of value.items) {
        if (item.is === 'spread') read(file, item.of, anchor ?? item.at, depth);
        else if (item.is === 'other') whole = false;
        else if (item.is === 'name') {
          // An item written by name is a class of the app or of a package, or a constant that holds the provider.
          const origin = declaredAt(judging, file, item);
          const held = heldBy(origin);
          if (!origin) whole = false;
          items.push(held && origin?.file ? { rel: origin.file, value: held, at: anchor ?? item.at } : { rel: file, value: item, at: anchor ?? item.at });
        } else items.push({ rel: file, value: item, at: anchor ?? item.at });
      }
      return;
    }
    const origin = value.is === 'name' || value.is === 'call' ? declaredAt(judging, file, value) : null;
    const held = heldBy(origin);
    if (held && origin?.file && depth < HELPER_DEPTH) read(origin.file, held, anchor ?? value.at, depth + 1);
    else whole = false;
  };
  read(rel, list, null, 0);
  return { items, whole };
};

/** A `{ provide: <token>, … }` of an app root: where it is provided, and what `useClass` names. */
export interface Provider { readonly at: At; readonly used: Value | undefined; readonly rel: string }

/** The providers of `name` of `module` in the `providers` lists an app root writes, in the order of its text. */
export const providersOf = (judging: Judging, root: string, name: string, module: string): { readonly found: readonly Provider[]; readonly whole: boolean } => {
  const found: Provider[] = [];
  let whole = true;
  const file = judging.tree.files.get(root);
  if (file) {
    walkFile(file.skeleton, (value) => {
      if (value.is === 'object' && value.spreads) whole = false;
      const list = entryNamed(value, 'providers')?.value;
      if (!list) return;
      const read = itemsOf(judging, root, list);
      whole &&= read.whole;
      for (const item of read.items) {
        const provide = entryNamed(item.value, 'provide')?.value;
        if (provide?.is === 'name' && isFrom(judging, item.rel, provide.name, name, module)) found.push({ at: item.at, used: entryNamed(item.value, 'useClass')?.value, rel: item.rel });
        else if (item.value.is !== 'object' && item.value.is !== 'name') whole = false;
      }
    });
  }
  return { found: found.sort((a, b) => a.at - b.at), whole };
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
