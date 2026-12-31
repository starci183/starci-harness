// ask.mts - the questions the rules put to a tree: where a file stands, and what a written name is declared as.
import type { ArchitectureConfig } from '../architecture/config.mjs';
import { allowsFile } from '../slot/allows.mjs';
import type { Found } from './names.mjs';
import type { SideTree } from './side-tree.mjs';
import type { Class, Declaration, Decorator, Path, Skeleton, Value, Written } from './skeleton.mjs';

/** Where a name is declared: its name there, the file of the app that declares it, or the package it is imported from. */
export interface Origin {
  readonly name: string;
  readonly file: string | null;
  readonly module: string | null;
  /** Of a name the app declares. */
  readonly declarations: readonly Declaration[];
}

interface Classified { readonly slot?: string; readonly root?: string; readonly kind?: string; readonly status: string; readonly bindings?: Readonly<Record<string, string | undefined>> }

export interface Ask {
  readonly params: ReturnType<ArchitectureConfig['hfs']['ruleParams']>;
  readonly connections: readonly { readonly name: string; readonly envPrefix: string }[];
  classify(rel: string): Classified;
  /** The id of the slot of a path, whether or not a file lies there. */
  slotOf(rel: string): string | null;
  tierOf(rel: string): string | null;
  /** The folder of the owner a path belongs to. */
  ownerOf(rel: string): string | null;
  /** The entry of an app slot a file is (`main.ts`, `app.module.ts`, `compose/<area>.ts`), else null. */
  appRole(rel: string): { readonly slot: string; readonly entry: string } | null;
  slot(id: string): ReturnType<ArchitectureConfig['hfs']['slot']>;
  /** What a name written at the top of a file is declared as, aliases of imports and re-exports followed; null for a global and for a member of something. */
  origin(rel: string, written: Path): Origin | null;
  /** `origin` for a type: an alias of a named type gives the alias and what it names, a union each of its parts. A type that is no name has none. */
  origins(rel: string, type: Written | undefined): readonly Origin[];
  /** What a class stands on, the nearest first: each class of the app on the way, and the package or value its chain ends at. */
  bases(rel: string, item: Class): readonly Origin[];
  /** Whether one of the origins is `name` of `platform/<capability>`: the app's own, or the package that carries it. */
  isPlatform(origins: readonly (Origin | null)[], name: string, capability: string): boolean;
}

const PACKAGE = 'package';
/** The packages that carry platform capabilities whole. */
const CAPABILITY_PACKAGES: ReadonlyMap<string, readonly string[]> = new Map([['@starci/jobs', ['jobs', 'queue', 'effects']]]);

/** `@nestjs/common` of `@nestjs/common/decorators`. */
export const packageOf = (specifier: string): string => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');

/** The classes a file writes at its top level, `const X = class {}` included. */
export const classesIn = (skeleton: Skeleton): readonly Class[] => skeleton.declarations.flatMap((item) => {
  if (item.is === 'class') return [item.class];
  return item.is === 'variable' && item.value?.is === 'class' ? [item.value.class] : [];
});

/** The last part of a dotted name: `Module` of `nest.Module`. */
export const lastName = (written: Path): string => written.slice(written.lastIndexOf('.') + 1);

/** The decorator written under this name, a namespace before it allowed. */
export const decoratorNamed = (decorators: readonly Decorator[] | undefined, name: string): Decorator | undefined => decorators?.find(item => lastName(item.name) === name);

/** The value of a key of an object literal. */
export const entryOf = (value: Value | undefined, name: string): Value | undefined => (value?.is === 'object' ? value.entries.find(item => item.name === name)?.value : undefined);

/** The dotted name a value is or calls: `Module.register` of `Module.register({…})`. */
export const calledName = (value: Value | undefined): Path | null => {
  if (value?.is === 'name') return value.name;
  return value?.is === 'call' || value?.is === 'new' ? calledName(value.of) : null;
};

const once = <T,>(read: (rel: string) => T): ((rel: string) => T) => {
  const known = new Map<string, T>();
  return (rel) => {
    if (!known.has(rel)) known.set(rel, read(rel));
    return known.get(rel) as T;
  };
};

const originOf = (found: Found | null): Origin | null => {
  if (found?.is === 'package') return { name: found.name, file: null, module: packageOf(found.specifier), declarations: [] };
  if (found?.is === 'declared') return { name: found.name, file: found.file, module: null, declarations: found.declarations };
  return found ? { name: '', file: found.file, module: null, declarations: [] } : null;
};

export const askOf = ({ config, names }: SideTree): Ask => {
  const { hfs } = config;
  const isPackageFile = (rel: string): boolean => rel.startsWith('../');
  const classify = once((rel): Classified => (isPackageFile(rel) ? { slot: 'app.packages', status: 'ok' } : hfs.classifyPath(rel) as unknown as Classified));
  const slotOf = (rel: string): string | null => classify(rel).slot ?? null;
  const ownerOf = once(rel => (isPackageFile(rel) ? null : hfs.ownerOf(rel)?.root ?? null));
  const tierOf = once(rel => (isPackageFile(rel) ? PACKAGE : hfs.tierOf(rel) ?? null));

  const origin = (rel: string, written: Path): Origin | null => {
    const answer = names.written(rel, written);
    return answer?.rest.length === 0 ? originOf(answer.found) : null;
  };
  const typeOrigins = (rel: string, type: Written | undefined, seen: ReadonlySet<string>): readonly Origin[] => {
    if (type?.is === 'union') return type.parts.flatMap(part => typeOrigins(rel, part, seen));
    if (type?.is === 'import') {
      const found = originOf(names.through(rel, type.specifier, type.name));
      return found ? [found] : [];
    }
    const found = type?.is === 'name' ? origin(rel, type.name) : null;
    if (!found) return [];
    const alias = found.declarations.find(item => item.is === 'type');
    const key = `${found.file ?? ''}\0${found.name}`;
    return alias?.is === 'type' && found.file !== null && !seen.has(key) ? [found, ...typeOrigins(found.file, alias.type, new Set([...seen, key]))] : [found];
  };

  const bases = (rel: string, item: Class): readonly Origin[] => {
    const chain: Origin[] = [];
    let at = rel;
    let current: Class | undefined = item;
    while (current?.extends) {
      const written = calledName(current.extends.value);
      const found = written === null ? null : origin(at, written);
      if (!found || chain.some(known => known.file === found.file && known.name === found.name && known.module === found.module)) break;
      chain.push(found);
      if (found.file === null) break;
      at = found.file;
      const next: Declaration | undefined = found.declarations.find(entry => entry.is === 'class');
      current = next?.is === 'class' ? next.class : undefined;
    }
    return chain;
  };

  const capabilityOf = (rel: string): string | undefined => classify(rel).bindings?.['capability'] ?? ownerOf(rel)?.split('/').pop();
  return {
    params: hfs.ruleParams(), connections: (hfs.repo as { connections?: Ask['connections'] }).connections ?? [],
    classify, slotOf, tierOf, ownerOf, origin, bases,
    appRole: once((rel) => {
      const slot = slotOf(rel) ?? '';
      if (!slot.startsWith('be.app.')) return null;
      const verdict = allowsFile(hfs, rel);
      return verdict?.allowed && verdict.entry ? { slot, entry: verdict.entry } : null;
    }),
    slot: id => hfs.slot(id),
    origins: (rel, type) => typeOrigins(rel, type, new Set()),
    isPlatform: (origins, name, capability) => origins.some((item) => {
      if (item?.name !== name) return false;
      if (item.module !== null) return CAPABILITY_PACKAGES.get(item.module)?.includes(capability) === true;
      return item.file !== null && tierOf(item.file) === 'platform' && capabilityOf(item.file) === capability;
    }),
  };
};
