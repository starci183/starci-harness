// names.mts - what a name ends at, followed over imports, re-export lists and `export *`, from skeletons alone.
import type { Declaration, Skeleton } from './skeleton.mjs';

/** What a name ends at. */
export type Found =
  /** The declarations of one name in one file; `name` is the name that file knows it by. */
  | { readonly is: 'declared'; readonly file: string; readonly name: string; readonly declarations: readonly Declaration[] }
  /** `export default <expression>`: `gives` of the file. */
  | { readonly is: 'value'; readonly file: string }
  /** A whole file, by a namespace import. */
  | { readonly is: 'module'; readonly file: string }
  /** A name of an installed package or of another package of the repository; `*` for the whole of it. */
  | { readonly is: 'package'; readonly specifier: string; readonly name: string };

export interface Names {
  /** What a name a file exports ends at; null when nothing exports it, or when its chain comes back to itself. */
  exported(file: string, name: string): Found | null;
  /** What a name written at the top of a file ends at; null for a global and for a name nobody declares. */
  local(file: string, name: string): Found | null;
  /** `local` for a dotted name, namespaces followed: `rest` is what is asked of the declaration. */
  written(file: string, dotted: string): { readonly found: Found; readonly rest: readonly string[] } | null;
  /** What a name of the module a specifier names ends at. */
  through(file: string, specifier: string, name: string): Found | null;
  /** The names a file exports, stars followed, each once. */
  exportsOf(file: string): readonly string[];
}

/** The parts of a skeleton by the names they are asked by. */
interface Index {
  readonly declared: ReadonlyMap<string, readonly Declaration[]>;
  readonly imported: ReadonlyMap<string, { readonly specifier: string; readonly name: string }>;
  readonly passed: ReadonlyMap<string, { readonly specifier: string; readonly name: string }>;
  readonly listed: ReadonlyMap<string, string>;
  readonly stars: readonly string[];
}

const indexOf = (skeleton: Skeleton): Index => {
  const declared = new Map<string, Declaration[]>();
  for (const item of skeleton.declarations) {
    const known = declared.get(item.name);
    if (known) known.push(item); else declared.set(item.name, [item]);
  }
  const bound = (form: 'import' | 'export') => new Map(skeleton.uses.flatMap(use => (use.form === form || (form === 'import' && use.form === 'import-equals') ? use.names ?? [] : [])
    .map(item => [item.as, { specifier: use.specifier, name: item.name }] as const)));
  return {
    declared, imported: bound('import'), passed: bound('export'), listed: new Map((skeleton.lists ?? []).map(item => [item.as, item.name])),
    stars: skeleton.uses.filter(use => use.form === 'export' && !use.names).map(use => use.specifier),
  };
};

export function joinNames(skeletonOf: (file: string) => Skeleton | undefined, lead: (from: string, specifier: string) => string | null): Names {
  const indexes = new Map<string, Index | null>();
  const answers = new Map<string, Found | null>();
  const index = (file: string): Index | null => {
    let known = indexes.get(file);
    if (known === undefined) {
      const skeleton = skeletonOf(file);
      indexes.set(file, known = skeleton ? indexOf(skeleton) : null);
    }
    return known;
  };

  const through = (file: string, specifier: string, name: string): Found | null => {
    const target = lead(file, specifier);
    if (target !== null && index(target)) return name === '*' ? { is: 'module', file: target } : exported(target, name);
    return target === null && !specifier.startsWith('.') ? { is: 'package', specifier, name } : null;
  };
  const local = (file: string, name: string): Found | null => {
    const here = index(file);
    const declarations = here?.declared.get(name);
    if (declarations) return { is: 'declared', file, name, declarations };
    const binding = here?.imported.get(name);
    return binding ? through(file, binding.specifier, binding.name) : null;
  };
  const findExport = (file: string, name: string): Found | null => {
    const here = index(file);
    if (!here) return null;
    const own = name === 'default' ? [...here.declared.values()].find(list => list.some(item => item.exported === 'default')) : here.declared.get(name)?.some(item => item.exported === 'named') ? here.declared.get(name) : undefined;
    if (own) return { is: 'declared', file, name: (own[0] as Declaration).name, declarations: own };
    const listed = here.listed.get(name);
    if (listed !== undefined) return local(file, listed);
    const passed = here.passed.get(name);
    if (passed) return through(file, passed.specifier, passed.name);
    if (name === 'default') return skeletonOf(file)?.gives ? { is: 'value', file } : null;
    let outside: Found | null = null;
    for (const star of here.stars) {
      const found = through(file, star, name);
      if (found?.is === 'package') outside ??= found;
      else if (found) return found;
    }
    return outside;
  };
  function exported(file: string, name: string): Found | null {
    const key = `${file}\0${name}`;
    const known = answers.get(key);
    if (known !== undefined) return known;
    answers.set(key, null); // a chain that comes back here finds nothing
    const found = findExport(file, name);
    answers.set(key, found);
    return found;
  }

  const collect = (file: string, names: Set<string>, seen: Set<string>): void => {
    const here = index(file);
    if (!here || seen.has(file)) return;
    seen.add(file);
    const isInner = seen.size > 1;
    for (const [name, list] of here.declared) {
      if (list.some(item => item.exported === 'named')) names.add(name);
      if (!isInner && list.some(item => item.exported === 'default')) names.add('default');
    }
    for (const name of [...here.listed.keys(), ...here.passed.keys()]) if (!isInner || name !== 'default') names.add(name);
    if (!isInner && skeletonOf(file)?.gives) names.add('default');
    for (const star of here.stars) {
      const target = lead(file, star);
      if (target !== null) collect(target, names, seen);
    }
  };

  return {
    exported, local, through,
    written(file, dotted) {
      const [first = '', ...rest] = dotted.split('.');
      let found = local(file, first);
      while (found?.is === 'module' && rest.length > 0) found = exported(found.file, rest.shift() as string);
      if (found?.is === 'package' && found.name === '*' && rest.length > 0) found = { ...found, name: rest.shift() as string };
      return found ? { found, rest } : null;
    },
    exportsOf(file) {
      const names = new Set<string>();
      collect(file, names, new Set());
      return [...names];
    },
  };
}
