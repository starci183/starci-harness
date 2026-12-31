// fe-kit.mts - what the front-end rules of the tree share: every file of a side with the place the slot manifest gives it, the
// references of a skeleton, and where a specifier or a path lands. Nothing here reports a finding.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { relativePath } from '../../../architecture/typescript.mjs';
import { openPackagesHfsView } from '../../../slot/view.mjs';
import { lastName } from '../../ask.mjs';
import type { Judging } from '../../rule.mjs';
import type { SideTree, TreeFile } from '../../side-tree.mjs';
import { atOf, placeOf, type At, type Declaration, type Skeleton, type Use, type Value } from '../../skeleton.mjs';

/** Where the slot manifest puts a path. */
interface Placed {
  readonly slot?: string | null;
  readonly kind?: string | null;
  readonly role?: string | null;
  readonly root?: string | null;
  readonly status?: string;
  readonly bindings?: Readonly<Record<string, string | undefined>>;
  readonly nearest?: { readonly slot?: string | null; readonly matchedPrefix?: string } | null;
}

export interface FeFile {
  readonly rel: string;
  readonly skeleton: Skeleton;
  readonly slot: string | null;
  /** The folder kind of the slot (a component layer, a feature kind). */
  readonly kind: string | null;
  readonly role: string | null;
  readonly tier: string | null;
  /** The owner folder of the slot instance, when a slot owns the file. */
  readonly root: string;
  readonly bindings: Readonly<Record<string, string | undefined>>;
}

export interface FeTree {
  /** Every script file the molds judge: specs, test world and root packages included. */
  readonly sources: readonly FeFile[];
  /** The production files of the projects, generated folders left out. */
  readonly files: ReadonlyMap<string, FeFile>;
  /** The place of a path, whether or not a file lies there. */
  place(rel: string): Placed;
}

const RUNTIME_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const GENERATED = /(?:^|\/)__generated__\//u;
const known = new WeakMap<SideTree, FeTree>();

const buildFeTree = (tree: SideTree): FeTree => {
  const { config } = tree;
  let packages: ReturnType<typeof openPackagesHfsView> | null = null;
  const place = (rel: string): Placed => {
    // A root package file is placed by the view of the root packages, as its lint places it.
    if (rel.startsWith('../')) {
      packages ??= openPackagesHfsView({ runtimeRoot: RUNTIME_ROOT, repoRoot: config.packageRoot, side: 'fe' });
      return packages.classify(relativePath(config.packageRoot, path.join(config.root, rel))) as unknown as Placed; // reason: the view's place carries the fields named above
    }
    return config.hfs.classifyPath(rel) as unknown as Placed; // reason: the resolver's place carries the fields named above
  };
  const fileOf = (source: TreeFile): FeFile => {
    const found = place(source.rel);
    return {
      rel: source.rel, skeleton: source.skeleton, slot: found.slot ?? null, kind: found.kind ?? null, role: found.role ?? null,
      tier: source.rel.startsWith('../') ? 'package' : config.hfs.tierOf(source.rel) ?? null, root: found.root ?? '', bindings: found.bindings ?? {},
    };
  };
  return {
    place,
    sources: [...tree.sources.values()].map(fileOf),
    files: new Map([...tree.files.values()].filter(file => !GENERATED.test(file.rel)).map(file => [file.rel, fileOf(file)])),
  };
};

export const feTreeOf = (tree: SideTree): FeTree => {
  let found = known.get(tree);
  if (!found) known.set(tree, found = buildFeTree(tree));
  return found;
};

/** The place of a finding about a whole file, where the old judges named line 1 column 1. */
export const TOP: At = atOf(1, 1);
/** Column 1 of the line a node stands on: where a top-level statement of formatted code starts. */
export const lineStart = (at: At): At => atOf(placeOf(at).line, 1);

export const HOOK_NAME = /^use[A-Z0-9]/u;

/** Every module reference of a file that reaches a binding or a module at run or build time; a written `import('x').T` is none. */
export const referencesOf = (skeleton: Skeleton): readonly Use[] => skeleton.uses.filter(use => use.form !== 'import-type');
export const importsOf = (skeleton: Skeleton): readonly Use[] => skeleton.uses.filter(use => use.form === 'import');
export const isClient = (skeleton: Skeleton): boolean => skeleton.directives?.includes('use client') === true;

/** The tiers a slot places product source in. */
const PRODUCT_TIERS = new Set<string | null>(['route', 'feature', 'components', 'hooks', 'foundation', 'modules', 'transport', 'package']);
export const isProductSource = (file: FeFile): boolean => PRODUCT_TIERS.has(file.tier);
export const inSlot = (file: FeFile, ...ids: readonly string[]): boolean => file.slot !== null && ids.includes(file.slot);
/** A file of a component layer of the app or of the shared UI package. */
export const isComponentFile = (file: FeFile): boolean => inSlot(file, 'fe.components', 'fe.package.ui') && file.kind !== null;
/** The path of a file below the owner folder of its slot. */
export const belowRoot = (file: FeFile): string => file.rel.slice(file.root.length + 1);

const API_LAYER = ['fe.modules.api', 'fe.transport.client', 'fe.transport.stream', 'fe.transport.outcome', 'fe.package.api', 'fe.package.api.client', 'fe.package.api.outcome'];
export const isApiLayer = (file: FeFile): boolean => inSlot(file, ...API_LAYER);

/** The package a module specifier names, or null for a relative, aliased or node-builtin specifier. */
export const packageNameOf = (text: string): string | null => {
  if (text === '' || text.startsWith('.') || text.startsWith('/') || text.startsWith('@/') || text.startsWith('~/') || text.startsWith('node:')) return null;
  const parts = text.split('/');
  if (!text.startsWith('@')) return parts[0] ?? null;
  return parts.length >= 2 && parts[1] !== '' ? `${parts[0]}/${parts[1]}` : null;
};

const GRAMMAR_ENTRIES = new Set(['@starci/grammar', '@starci/grammar/common', '@starci/grammar/core', '@starci/grammar/offset-pop']);
/**
 * Whether a file imports the Grammar's `Fragment`, the escape hatch inside which looks and libraries are not judged. Which of the
 * file's imports are used inside it only is written in bodies, so a rule that honours the hatch leaves such a file alone.
 */
export const usesGrammarFragment = (skeleton: Skeleton): boolean => importsOf(skeleton)
  .some(use => GRAMMAR_ENTRIES.has(use.specifier) && use.names?.some(name => name.name === 'Fragment' || name.name === '*') === true);

const SPECIFIER_CANDIDATES = ['.ts', '.tsx', '/index.ts', '/index.tsx', ''];
const isFile = (file: string): boolean => fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true;

/**
 * The place a relative or `@/` specifier lands in: that of the file it resolves to on disk, else what the path alone says (the file
 * that would be written there). Null for a package.
 */
export const placeOfSpecifier = (judging: Judging, file: FeFile, specifier: string): Placed | null => {
  let target: string;
  if (specifier.startsWith('.')) target = path.posix.join(path.posix.dirname(file.rel), specifier);
  else if (specifier.startsWith('@/') && file.bindings['app'] !== undefined) target = `apps/${file.bindings['app']}/src/${specifier.slice(2)}`;
  else return null;
  const { place } = feTreeOf(judging.tree);
  const candidates = SPECIFIER_CANDIDATES.map(suffix => `${target}${suffix}`);
  const existing = [target, ...candidates].find(rel => isFile(path.join(judging.tree.config.root, ...rel.split('/'))));
  if (existing !== undefined) {
    const found = place(existing);
    return found.slot && found.status === 'owned' ? found : null;
  }
  const owned = candidates.map(place).filter(found => found.slot && found.status === 'owned');
  return owned.find(found => found.role) ?? owned[0] ?? null;
};

/** Whether what is declared is a function written here, or a name of one declared in the same file. */
export const isFunctionHere = (skeleton: Skeleton, declaration: Declaration, seen: ReadonlySet<Declaration> = new Set()): boolean => {
  if (declaration.is === 'function') return declaration.body === true;
  if (declaration.is !== 'variable') return false;
  const { value } = declaration;
  if (value?.is === 'function') return true;
  if (value?.is !== 'name') return false;
  const next = skeleton.declarations.find(item => item.name === value.name);
  return next !== undefined && !seen.has(next) && isFunctionHere(skeleton, next, new Set([...seen, declaration]));
};

/** Every value written outside a function body: the values of the declarations and of `export default`, and what stands inside them. */
export const topValues = (skeleton: Skeleton): readonly Value[] => {
  const found: Value[] = [];
  const visit = (value: Value): void => {
    found.push(value);
    if (value.is === 'call' || value.is === 'new') [value.of, ...value.args].forEach(visit);
    else if (value.is === 'object') [...value.entries.map(entry => entry.value), ...value.spreads ?? []].forEach(visit);
    else if (value.is === 'array') value.items.forEach(visit);
    else if (value.is === 'spread' || value.is === 'await' || value.is === 'member') visit(value.of);
    else if (value.is === 'function' && value.gives) visit(value.gives);
  };
  for (const item of skeleton.declarations) if (item.is === 'variable' && item.value) visit(item.value);
  if (skeleton.gives) visit(skeleton.gives);
  return found;
};

/** The export of a module a written callee comes from: `createNavigation`, or `nav.createNavigation` of a namespace import. */
export const importedFrom = (skeleton: Skeleton, written: string): { readonly specifier: string; readonly name: string } | null => {
  const first = written.split('.')[0] ?? '';
  for (const use of importsOf(skeleton)) {
    const binding = use.names?.find(item => item.as === first && !item.typeOnly);
    if (!binding) continue;
    if (first === written) return { specifier: use.specifier, name: binding.name };
    return binding.name === '*' ? { specifier: use.specifier, name: lastName(written) } : null;
  }
  return null;
};
