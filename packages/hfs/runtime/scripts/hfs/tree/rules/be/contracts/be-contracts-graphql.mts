// be-contracts-graphql.mts - which features use a GraphQL type of `modules/platform/graphql/`: counted by the symbol imported, never by the barrel,
// straight or through another type or a mapper of that folder.
import type { Ask } from '../../../ask.mjs';
import type { SideTree } from '../../../side-tree.mjs';
import type { Class, Written } from '../../../skeleton.mjs';
import { below, ofKind } from './be-contracts-shared.mjs';

const TYPE_FILE = /^platform\/graphql\/[^/]+\.type\.ts$/u;
const REFERRER_FILE = /^platform\/graphql\/[^/]+\.(?:type|mapper)\.ts$/u;

export interface SharedUsers {
  /** Whether the file is a `<name>.type.ts` of the shared folder. */
  isShared(rel: string): boolean;
  /** The folders of the features that use a name of a shared type file, sorted. */
  of(rel: string, name: string): readonly string[];
}

/** The names written in a type. */
const namesIn = (type: Written | undefined): readonly string[] => {
  if (!type) return [];
  if (type.is === 'name') return [type.name, ...(type.args ?? []).flatMap(namesIn)];
  if (type.is === 'array') return namesIn(type.of);
  return type.is === 'union' || type.is === 'intersection' || type.is === 'tuple' || type.is === 'other' ? type.parts.flatMap(namesIn) : [];
};

/** The names a class is built of: what it extends and the types of its members. */
const partsOf = (item: Class): readonly string[] => [
  ...(item.extends?.value.is === 'name' ? [item.extends.value.name] : []),
  ...(item.extends?.args ?? []).flatMap(namesIn),
  ...item.members.flatMap(member => namesIn(member.type)),
];

const keyOf = (rel: string, name: string): string => `${rel}\0${name}`;

const add = (map: Map<string, Set<string>>, key: string, value: string): void => {
  const known = map.get(key);
  if (known) known.add(value); else map.set(key, new Set([value]));
};

export const sharedTypeUsers = (tree: SideTree, ask: Ask): SharedUsers => {
  const inModules = (rel: string, shape: RegExp): boolean => shape.test(below(rel, tree.config.backend.modules) ?? '');
  /** The features that import a name, and the names of the folder that are built on it. */
  const read = (): { direct: Map<string, Set<string>>; through: Map<string, Set<string>> } => {
    const direct = new Map<string, Set<string>>();
    const through = new Map<string, Set<string>>();
    for (const { rel, skeleton } of tree.files.values()) {
      const feature = ask.tierOf(rel) === 'feature' ? ask.ownerOf(rel) : null;
      const isReferrer = inModules(rel, REFERRER_FILE);
      if (feature === null && !isReferrer) continue;
      for (const use of skeleton.uses) {
        if (use.form !== 'import') continue;
        for (const binding of use.names ?? []) {
          const origin = ask.origin(rel, binding.as);
          if (origin?.file == null || !inModules(origin.file, REFERRER_FILE)) continue;
          const key = keyOf(origin.file, origin.name);
          if (feature !== null) add(direct, key, feature);
          else for (const declaration of skeleton.declarations) add(through, key, keyOf(rel, declaration.name));
        }
      }
      if (!isReferrer) continue;
      for (const declaration of ofKind(skeleton.declarations, 'class')) {
        for (const part of partsOf(declaration.class)) add(through, keyOf(rel, part), keyOf(rel, declaration.name));
      }
    }
    return { direct, through };
  };
  let known: ReturnType<typeof read> | undefined;
  return {
    isShared: rel => inModules(rel, TYPE_FILE),
    of(rel, name) {
      const { direct, through } = known ??= read();
      const features = new Set<string>();
      const queue = new Set([keyOf(rel, name)]);
      // A set is walked in the order it grows, so a cycle of types ends.
      for (const key of queue) {
        for (const feature of direct.get(key) ?? []) features.add(feature);
        for (const next of through.get(key) ?? []) queue.add(next);
      }
      return [...features].sort();
    },
  };
};
