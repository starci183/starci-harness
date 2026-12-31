// symbols.mts - one name, one declaration: a name an owner hands out is declared once in the app, and no export gives a declaration a second name.
import type { Judging, TreeRule } from '../rule.mjs';
import type { SideTree } from '../side-tree.mjs';
import { atOf, placeOf } from '../skeleton.mjs';
import type { At, Declaration, Value, Written } from '../skeleton.mjs';

const PACKAGE_ENTRIES = ['src/index.ts', 'src/index.tsx', 'index.ts', 'index.tsx'];
const OWNER_ENTRIES = ['index.ts', 'index.tsx'];
type OwnerRoot = SideTree['ownerRoots'] extends ReadonlyMap<string, infer Root> ? Root : never;

/** The entry of an owner, or null when none is part of the source. */
const entryOf = (tree: SideTree, unit: string, owner: OwnerRoot): string | null => {
  const declared = tree.config.owners.find(item => item.id === unit)?.entry;
  if (declared !== undefined && tree.files.has(declared)) return declared;
  return (owner.tier === 'package' ? PACKAGE_ENTRIES : OWNER_ENTRIES).map(name => (owner.root ? `${owner.root}/${name}` : name)).find(rel => tree.files.has(rel)) ?? null;
};

type Kind = Declaration['is'];
const VALUES: ReadonlySet<Kind> = new Set<Kind>(['function', 'class', 'variable', 'enum']);
const TYPES: ReadonlySet<Kind> = new Set<Kind>(['interface', 'type', 'class', 'enum']);
const BASES: ReadonlySet<Kind> = new Set<Kind>(['interface', 'type', 'class']);

/** The name a declaration is known by over the files: one exported as the default has no other. */
const ownName = (declarations: readonly Declaration[], name: string): string => (declarations.some(item => item.exported === 'default') ? 'default' : name);

/** Every file that declares and exports a name, with the place of the declaration. */
const declaredOver = (tree: SideTree): ReadonlyMap<string, ReadonlyMap<string, At>> => {
  const all = new Map<string, Map<string, At>>();
  for (const { rel, skeleton } of tree.files.values()) {
    const add = (name: string, at: At): void => {
      if (!all.has(name)) all.set(name, new Map());
      all.get(name)?.set(rel, at);
    };
    const own = new Map<string, At>();
    for (const item of skeleton.declarations) {
      if (item.is === 'namespace') continue;
      if (item.exported === 'named') add(item.name, item.at); else own.set(item.name, item.at);
    }
    for (const item of skeleton.lists ?? []) if (own.has(item.name) && item.as !== 'default') add(item.as, own.get(item.name) ?? item.at);
  }
  return all;
};

const judgeDuplicates = ({ tree, report }: Judging): void => {
  const all = declaredOver(tree);
  const seen = new Set<string>();
  const judgeExport = (entry: string, exported: string): void => {
    const found = tree.names.exported(entry, exported);
    if (found?.is !== 'declared' || !tree.files.has(found.file)) return;
    const name = ownName(found.declarations, found.name);
    const others = name === 'default' ? [] : [...all.get(name) ?? []].filter(([rel]) => rel !== found.file);
    if (others.length === 0 || seen.has(`${found.file}\0${name}`)) return;
    seen.add(`${found.file}\0${name}`);
    const where = others.map(([rel, at]) => `${rel}:${String(placeOf(at).line)}`).join(', ');
    report('HFS_DUPLICATE_SYMBOL', found.file, atOf(placeOf(all.get(name)?.get(found.file) ?? atOf(1, 1)).line, 1),
      `${name} is exported through the public entry ${entry} (declared in ${found.file}) and also declared and exported in ${where}; one name, one declaration: rename or delete the copy.`);
  };
  for (const [unit, owner] of tree.ownerRoots) {
    const entry = owner.tier === 'app' ? null : entryOf(tree, unit, owner);
    if (entry !== null) for (const exported of tree.names.exportsOf(entry)) judgeExport(entry, exported);
  }
};

// -- a second name ------------------------------------------------------------------------------------

/** The names Next.js reads from the file of a route segment: the framework fixes them. */
const SEGMENT_EXPORTS: ReadonlySet<string> = new Set([
  'generateMetadata', 'metadata', 'generateViewport', 'viewport', 'generateStaticParams', 'generateImageMetadata', 'generateSitemaps',
  'dynamic', 'dynamicParams', 'revalidate', 'fetchCache', 'runtime', 'preferredRegion', 'maxDuration',
]);

const isBareName = (value: Value | undefined): value is Value & { is: 'name' } => value?.is === 'name' && !value.cast && !/^(?:this|super)(?:\.|$)/u.test(value.name);
const isBareType = (type: Written | undefined): type is Written & { is: 'name' } => type?.is === 'name' && !type.args;

/** What a declaration only renames: the name it is written by, the kinds it may be of, and the words of the rename. */
const renames = (item: Declaration): { readonly written: string; readonly kinds: ReadonlySet<Kind>; readonly words: string } | null => {
  if (item.exported !== 'named') return null;
  if (item.is === 'variable' && item.of === undefined && isBareName(item.value)) return { written: item.value.name, kinds: VALUES, words: `export const ${item.name} = ${item.value.name}` };
  if (item.is === 'type' && !item.types && isBareType(item.type)) return { written: item.type.name, kinds: TYPES, words: `export type ${item.name} = ${item.type.name}` };
  const base = item.is === 'interface' && !item.types && item.members.length === 0 && item.extends?.length === 1 ? item.extends[0] : undefined;
  return isBareType(base) ? { written: base.name, kinds: BASES, words: `export interface ${item.name} extends ${base.name} {}` } : null;
};

/** The name of the declaration of the app a written name ends at, when it is of one of the kinds. */
const renamed = (tree: SideTree, rel: string, written: string, kinds: ReadonlySet<Kind>): string | null => {
  const answer = tree.names.written(rel, written);
  if (!answer || answer.rest.length > 0 || answer.found.is !== 'declared' || !tree.files.has(answer.found.file)) return null;
  const { declarations, name } = answer.found;
  return declarations.some(item => kinds.has(item.is) && !(item.is === 'variable' && item.of !== undefined)) ? ownName(declarations, name) : null;
};

const judgeAliases = ({ tree, report }: Judging): void => {
  for (const { rel, slot, skeleton } of tree.files.values()) {
    const isFixed = (name: string): boolean => slot === 'fe.route' && SEGMENT_EXPORTS.has(name);
    for (const item of skeleton.declarations) {
      const alias = isFixed(item.name) ? null : renames(item);
      const of = alias && renamed(tree, rel, alias.written, alias.kinds);
      if (alias && of !== null && of !== item.name) report('HFS_ALIAS_REEXPORT', rel, item.at, `${alias.words} in ${rel} gives the declaration ${of} a second name: use ${of} where ${item.name} is used and delete ${item.name}.`);
    }
    const passed = skeleton.uses.filter(use => use.form === 'export').flatMap(use => (use.names ?? []).map(item => ({ ...item, from: use.from })));
    for (const item of passed) if (item.name === '*') report('HFS_ALIAS_REEXPORT', rel, item.from, `export * as ${item.as} in ${rel} publishes a whole module under a second name: export the declarations it holds by their own names.`);
    for (const item of [...(skeleton.lists ?? []).filter(listed => !listed.whole), ...passed]) {
      if (item.name === '*' || item.name === item.as || isFixed(item.as)) continue;
      report('HFS_ALIAS_REEXPORT', rel, item.at, `export { ${item.name} as ${item.as} } in ${rel} gives one declaration a second name: rename the declaration to ${item.as}, or import and export it as ${item.name}.`);
    }
  }
};

export const SYMBOL_RULES: readonly TreeRule[] = [
  { codes: ['HFS_DUPLICATE_SYMBOL'], sides: ['be', 'fe'], judge: judgeDuplicates },
  { codes: ['HFS_ALIAS_REEXPORT'], sides: ['be', 'fe'], judge: judgeAliases },
];
