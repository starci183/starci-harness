// be-contracts-shared.mts - what the rules of the back-end contracts and names all ask of a skeleton.
import path from 'node:path';
import { classesIn, type Ask } from '../../../ask.mjs';
import type { SideTree, TreeFile } from '../../../side-tree.mjs';
import type { Class, Declaration, Skeleton } from '../../../skeleton.mjs';

const SOURCE_EXTENSION = /\.[cm]?[jt]sx?$/iu;

/** The name of a file without its extension. */
export const stemOf = (rel: string): string => path.posix.basename(rel).replace(SOURCE_EXTENSION, '');

/** The path below the first of these folders that holds the file, or null. */
export const below = (rel: string, roots: readonly string[]): string | null => {
  const root = roots.find(item => rel.startsWith(`${item}/`));
  return root === undefined ? null : rel.slice(root.length + 1);
};

/** The name written under a decorator or a type, when it comes from this package and is one of these. */
export const fromPackage = (ask: Ask, rel: string, written: string, module: string, names: ReadonlySet<string>): string | null => {
  const origin = ask.origin(rel, written);
  return origin?.module === module && names.has(origin.name) ? origin.name : null;
};

/** The names declared at the top of a file that it exports, by `export` or by a list. */
export const exportedHere = (skeleton: Skeleton): ReadonlySet<string> => new Set([
  ...skeleton.declarations.flatMap(item => (item.exported ? [item.name] : [])),
  ...(skeleton.lists ?? []).map(item => item.name),
]);

/** A class of the app, with the file that writes it. */
export interface PlacedClass { readonly rel: string; readonly item: Class }

/** The class a name of a file is declared as in the app, or null. */
export const classNamed = (ask: Ask, tree: SideTree, rel: string, written: string): PlacedClass | null => {
  const origin = ask.origin(rel, written);
  if (origin?.file == null || !tree.files.has(origin.file)) return null;
  const [item] = classesIn({ declarations: origin.declarations } as Skeleton);
  return item ? { rel: origin.file, item } : null;
};

/** The class of the app a class extends, or null: a package, a call, nothing. */
export const baseOf = (ask: Ask, tree: SideTree, { rel, item }: PlacedClass): PlacedClass | null => {
  const value = item.extends?.value;
  if (value?.is === 'name') return classNamed(ask, tree, rel, value.name);
  return value?.is === 'call' && value.of.is === 'name' ? classNamed(ask, tree, rel, value.of.name) : null;
};

/** A class and the classes of the app it stands on, the nearest first. */
export const chainOf = (ask: Ask, tree: SideTree, first: PlacedClass): readonly PlacedClass[] => {
  const chain: PlacedClass[] = [first];
  let next = baseOf(ask, tree, first);
  while (next && !chain.some(known => known.item === next?.item)) {
    chain.push(next);
    next = baseOf(ask, tree, next);
  }
  return chain;
};

/** The judged files of the side with their classes. */
export const classesOfFiles = (files: Iterable<TreeFile>): readonly PlacedClass[] => [...files].flatMap(({ rel, skeleton }) => classesIn(skeleton).map(item => ({ rel, item })));

/** The declarations of a list that are of one kind. */
export const ofKind = <K extends Declaration['is']>(declarations: readonly Declaration[], kind: K): readonly Extract<Declaration, { is: K }>[] =>
  declarations.filter((item): item is Extract<Declaration, { is: K }> => item.is === kind);
