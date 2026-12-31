// be-core-shared.mts - what the core rules of a back end read from a skeleton: every value, decorator and written type outside a function body, and the paths a
// specifier names without the disk.
import path from 'node:path';
import type { Ask } from '../ask.mjs';
import type { SideTree, TreeFile } from '../side-tree.mjs';
import type { At, Class, Decorator, Entry, Member, Parameter, Skeleton, Value, Written } from '../skeleton.mjs';
import { atOf } from '../skeleton.mjs';

const DECLARATION_FILE = /\.d\.[cm]?ts$/u;
const SPEC_FILE = /\.(?:spec|test)\.[cm]?[jt]sx?$|-spec\.[cm]?[jt]sx?$/u;
export const isDeclarationPath = (rel: string): boolean => DECLARATION_FILE.test(rel);
export const isSpecPath = (rel: string): boolean => SPEC_FILE.test(rel);

/** The place of a finding about a whole file that has no statement to stand on. */
export const FIRST: At = atOf(1, 1);
export const firstStatement = ({ start, uses, declarations, lists }: Skeleton): At => (uses.length + declarations.length + (lists?.length ?? 0) > 0 ? start : FIRST);

/** What the molds judge; `packages: false` leaves the root packages out. */
export const judgedFiles = (tree: SideTree, { packages = true }: { readonly packages?: boolean } = {}): readonly TreeFile[] => [...tree.sources.values()]
  .filter(file => packages || !file.package);

export const inTestWorld = (ask: Ask, rel: string): boolean => {
  const slot = ask.slotOf(rel);
  return slot === 'be.tests.world' || Boolean(slot?.startsWith('be.tests.world.'));
};

export const capabilityOf = (ask: Ask, rel: string): string | null => {
  const bindings = ask.classify(rel).bindings ?? {};
  return bindings['capability'] ?? bindings['feature'] ?? ask.ownerOf(rel)?.split('/').pop() ?? null;
};
export const inPlatform = (ask: Ask, rel: string, capability: string): boolean => {
  const found = ask.classify(rel);
  return found.slot === 'be.platform' && found.bindings?.['capability'] === capability;
};
export const inCli = (ask: Ask, rel: string): boolean => ask.slotOf(rel) === 'be.app.cli' || ask.slotOf(rel) === 'be.cli';

export const isRelative = (specifier: string): boolean => specifier === '.' || specifier === '..' || specifier.startsWith('./') || specifier.startsWith('../');
export const resolveRelative = (rel: string, specifier: string): string => path.posix.join(path.posix.dirname(rel), specifier);

/** The aliases the managed tsconfig of a back end declares (templates/be/tool-config/tsconfig.json). */
const ALIASES: readonly (readonly [string, string])[] = [['@features/', 'src/features/'], ['@modules/', 'src/modules/'], ['@tests/', 'src/tests/']];
/** The path of the side (no extension) an alias names, whether or not anything lies there. */
export const aliasTarget = (specifier: string): string | null => {
  const alias = ALIASES.find(([prefix]) => specifier.startsWith(prefix));
  return alias ? path.posix.join(alias[1], specifier.slice(alias[0].length)) : null;
};

/** The classes a file writes: declared, held by a constant, or written inside a value. */
export const allClasses = (skeleton: Skeleton): readonly Class[] => {
  const found = skeleton.declarations.flatMap(item => (item.is === 'class' ? [item.class] : []));
  walkValues(skeleton, ({ value }) => { if (value.is === 'class') found.push(value.class); });
  return found;
};

export interface Decorated {
  readonly decorator: Decorator;
  readonly on: 'class' | 'member' | 'parameter';
  /** Of a member the member, of a parameter the member that takes it. */
  readonly member?: Member;
}

/** Every decorator of the classes of a file: on the class, on its members and on their parameters. */
export const decoratorsIn = (skeleton: Skeleton): readonly Decorated[] => allClasses(skeleton).flatMap(item => [
  ...(item.decorators ?? []).map(decorator => ({ decorator, on: 'class' as const })),
  ...item.members.flatMap(member => [
    ...(member.decorators ?? []).map(decorator => ({ decorator, on: 'member' as const, member })),
    ...(member.parameters ?? []).flatMap(parameter => (parameter.decorators ?? []).map(decorator => ({ decorator, on: 'parameter' as const, member }))),
  ]),
]);

export interface Visited {
  readonly value: Value;
  /** Set where the value is that of an object entry. */
  readonly entry?: Entry;
  readonly object?: Value & { readonly is: 'object' };
}

const parameterValues = (list: readonly Parameter[] | undefined): readonly Value[] => (list ?? []).flatMap(item => [
  ...(item.value ? [item.value] : []), ...(item.decorators ?? []).flatMap(decorator => decorator.args ?? []),
]);

const classValues = (item: Class): readonly Value[] => [
  ...(item.extends ? [item.extends.value] : []),
  ...(item.decorators ?? []).flatMap(decorator => decorator.args ?? []),
  ...item.members.flatMap(member => [...(member.value ? [member.value] : []), ...(member.decorators ?? []).flatMap(decorator => decorator.args ?? []), ...parameterValues(member.parameters)]),
];

/** Where the values a file writes outside a function body begin. */
const rootValues = (skeleton: Skeleton): readonly Value[] => [
  ...skeleton.declarations.flatMap((item): readonly Value[] => {
    if (item.is === 'variable') return item.value ? [item.value] : [];
    if (item.is === 'function') return parameterValues(item.parameters);
    return item.is === 'class' ? classValues(item.class) : [];
  }),
  ...(skeleton.gives ? [skeleton.gives] : []),
];

const childrenOf = (value: Value): readonly Visited[] => {
  const plain = (list: readonly Value[]): Visited[] => list.map(child => ({ value: child }));
  switch (value.is) {
    case 'call': case 'new': return plain([value.of, ...value.args]);
    case 'object': return [...value.entries.map(entry => ({ value: entry.value, entry, object: value })), ...plain(value.spreads ?? [])];
    case 'array': return plain(value.items);
    case 'spread': case 'await': case 'member': return plain([value.of]);
    case 'class': return plain(classValues(value.class));
    case 'function': return plain(parameterValues(value.parameters));
    default: return [];
  }
};

/** Every value written outside a function body, each once, a whole before its parts. */
export function walkValues(skeleton: Skeleton, visit: (found: Visited) => void): void {
  const seen = new Set<Value>();
  const step = (found: Visited): void => {
    if (seen.has(found.value)) return;
    seen.add(found.value);
    visit(found);
    for (const child of childrenOf(found.value)) step(child);
  };
  for (const value of rootValues(skeleton)) step({ value });
}

export interface Typed {
  readonly type: Written;
  /** A written type has no place of its own: that of the declaration, member or parameter that writes it. */
  readonly at: At;
  /** Set where the type is the whole annotation of a class property or of a constructor parameter. */
  readonly site?: Written;
}

const innerTypes = (type: Written): readonly Written[] => {
  switch (type.is) {
    case 'name': case 'import': return type.args ?? [];
    case 'union': case 'intersection': case 'tuple': case 'other': return type.parts;
    case 'array': return [type.of];
    case 'function': return [...type.parameters.flatMap(item => (item.type ? [item.type] : [])), ...(type.result ? [type.result] : [])];
    case 'object': return type.members.flatMap(member => [...(member.type ? [member.type] : []), ...(member.parameters ?? []).flatMap(item => (item.type ? [item.type] : []))]);
    default: return [];
  }
};

/** Every type written outside a function body, the types inside each included. A name that `implements` or an interface extends is no type reference; its arguments are. */
export function walkTypes(skeleton: Skeleton, visit: (found: Typed) => void): void {
  const step = (type: Written | undefined, at: At, site?: Written): void => {
    if (!type) return;
    visit({ type, at, ...(site ? { site } : {}) });
    for (const inner of innerTypes(type)) step(inner, at, site);
  };
  const parameters = (list: readonly Parameter[] | undefined, isConstructor = false): void => {
    for (const item of list ?? []) step(item.type, item.at, isConstructor ? item.type : undefined);
  };
  const members = (list: readonly Member[]): void => {
    for (const member of list) {
      step(member.type, member.at, member.form === 'property' ? member.type : undefined);
      parameters(member.parameters, member.form === 'constructor');
    }
  };
  const heritage = (list: readonly Written[] | undefined, at: At): void => { for (const item of list ?? []) for (const inner of innerTypes(item)) step(inner, at); };
  const shape = (item: Class): void => {
    for (const argument of item.extends?.args ?? []) step(argument, item.at);
    heritage(item.implements, item.at);
    members(item.members);
  };
  for (const item of skeleton.declarations) {
    if (item.is === 'variable') step(item.type, item.at);
    if (item.is === 'function') { parameters(item.parameters); step(item.result, item.at); }
    if (item.is === 'class') shape(item.class);
    if (item.is === 'interface') { heritage(item.extends, item.at); members(item.members); }
    if (item.is === 'type') step(item.type, item.at);
  }
  walkValues(skeleton, ({ value }) => {
    if (value.is === 'call' || value.is === 'new') for (const type of value.types ?? []) step(type, value.at);
    if (value.is === 'function') { parameters(value.parameters); step(value.result, value.at); }
    if (value.is === 'class') shape(value.class);
  });
}
