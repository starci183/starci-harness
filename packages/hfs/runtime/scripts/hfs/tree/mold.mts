// mold.mts - the molds the slots declare (`molds:` of packages/hfs/catalog/slot): the least a file of a slot must hold, and what is forbidden to it.
import path from 'node:path';
import { loadSlotManifest } from '../slots.mjs';
import { classesIn, lastName, packageOf, type Origin } from './ask.mjs';
import type { Judging, TreeRule } from './rule.mjs';
import type { TreeFile } from './side-tree.mjs';
import type { At, Class, Member, Parameter, Use } from './skeleton.mjs';

/** A name and where it comes from: an alias of the side, a package, or a file beside (`./<capability>.module-definition`). */
export interface MoldName { readonly name: string; readonly from: string | readonly string[] }

/**
 * One file of a slot. `<x>` in `file` binds a part of the name (or is what the path of the slot binds already), and `<X>` in another field is that part in PascalCase.
 * Every field but `file` and `rule` may be left out: what a mold does not name is free.
 */
export interface SlotMold {
  /** Names relative to the root of the slot instance; the first mold that holds a file judges it. */
  readonly file: string | readonly string[];
  /** The code of its findings, one of the `rules` of the slot. */
  readonly rule: string;
  /** Exactly one class, of this name. */
  readonly class?: string;
  /** The class stands on one of these, over any number of steps. */
  readonly extends?: MoldName | readonly MoldName[];
  readonly implements?: MoldName | readonly MoldName[];
  readonly decorator?: { readonly oneOf: readonly string[]; readonly from: string };
  /** Members that must be written with `override`. */
  readonly override?: readonly string[];
  /** Members that must be written; a static one as `static register`. */
  readonly require?: readonly string[];
  /** Members that may not be written; `constructor` too. */
  readonly forbid?: readonly string[];
  /** Further methods, accessors and members that hold a function: none, any (the default), or public ones of these names only. */
  readonly extra?: 'none' | 'any' | { readonly public: readonly string[] };
  /** Injectors a constructor parameter must carry, and the one type each goes with. */
  readonly inject?: { readonly must?: readonly string[]; readonly pairs?: Readonly<Record<string, string>> };
  /** Modules: of each list of `must` one is imported, of `forbid` none; `name#module` speaks of one name. */
  readonly imports?: { readonly must?: readonly (readonly string[])[]; readonly forbid?: readonly string[] };
  /** Of each list one file stands beside it. */
  readonly beside?: readonly (readonly string[])[];
  /** Names it exports; `*` stands for any part. */
  readonly export?: readonly string[];
  readonly directive?: Readonly<Record<string, 'must' | 'forbid'>>;
}

type Bindings = ReadonlyMap<string, string>;
const PLACE = /<([A-Za-z][A-Za-z0-9-]*)>/gu;
const list = <T,>(value: T | readonly T[] | undefined): readonly T[] => (value === undefined ? [] : Array.isArray(value) ? value as readonly T[] : [value as T]);
const escaped = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

/** `google-login` and `google.login` are `GoogleLogin`. */
export const pascal = (name: string): string => name.split(/[-._]/u).map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('');

const boundTo = (name: string, bindings: Bindings): string | undefined => {
  const own = bindings.get(name);
  if (own !== undefined) return own;
  const lower = bindings.get(name.charAt(0).toLowerCase() + name.slice(1));
  return lower === undefined ? undefined : pascal(lower);
};
const filled = (text: string, bindings: Bindings): string => text.replaceAll(PLACE, (whole, name: string) => boundTo(name, bindings) ?? whole);

/** What the free parts of a file name are, or null when the name is of another shape. */
const boundBy = (pattern: string, relative: string, bindings: Bindings): Bindings | null => {
  const names: string[] = [];
  const parts = filled(pattern, bindings).split(/(<[A-Za-z][A-Za-z0-9-]*>|\*\*\/|\*)/u).map((part) => {
    if (part === '**/') return '(?:.*/)?';
    if (part === '*') return '[^/]*';
    if (!part.startsWith('<')) return escaped(part);
    const name = part.slice(1, -1);
    const known = names.indexOf(name);
    if (known >= 0) return `\\${String(known + 1)}`;
    names.push(name);
    return '([^/]+?)';
  });
  const match = new RegExp(`^${parts.join('')}$`, 'u').exec(relative);
  return match && new Map([...bindings, ...names.map((name, index) => [name, match[index + 1] as string] as const)]);
};

const isPattern = (pattern: string, name: string): boolean => new RegExp(`^${pattern.split('*').map(escaped).join('.*')}$`, 'u').test(name);

interface Judged extends Judging {
  readonly file: TreeFile;
  readonly mold: SlotMold;
  readonly fill: (text: string) => string;
  readonly say: (at: At | null, message: string) => void;
}

/** Whether an origin is the name a mold asks for, from one of its places. */
const comesFrom = ({ tree, file, fill }: Judged, origin: Origin, wanted: MoldName): boolean => origin.name === fill(wanted.name) && list(wanted.from).some((written) => {
  const from = fill(written);
  if (origin.module !== null) return origin.module === packageOf(from);
  const target = tree.lead(file.rel, from);
  if (target === null || origin.file === null) return false;
  return target === origin.file || (path.posix.basename(target).startsWith('index.') && origin.file.startsWith(`${path.posix.dirname(target)}/`));
});

const spoken = (judged: Judged, names: readonly MoldName[]): string => names.map(item => `\`${judged.fill(item.name)}\` of \`${list(item.from).map(judged.fill).join('` or `')}\``).join(' or ');

const judgeHeritage = (judged: Judged, item: Class): void => {
  const { ask, file, mold, say } = judged;
  const bases = list(mold.extends);
  if (bases.length > 0 && !ask.bases(file.rel, item).some(origin => bases.some(wanted => comesFrom(judged, origin, wanted)))) say(item.at, `The class of this file extends ${spoken(judged, bases)}.`);
  const ports = list(mold.implements);
  const written = (item.implements ?? []).flatMap(type => ask.origins(file.rel, type));
  if (ports.length > 0 && !written.some(origin => ports.some(wanted => comesFrom(judged, origin, wanted)))) say(item.at, `The class of this file implements ${spoken(judged, ports)}.`);
  const { decorator } = mold;
  if (!decorator) return;
  const isWritten = (item.decorators ?? []).some((entry) => {
    const origin = ask.origin(file.rel, entry.name);
    return origin !== null && decorator.oneOf.some(name => comesFrom(judged, origin, { name, from: decorator.from }));
  });
  if (!isWritten) say(item.at, `The class of this file carries \`@${decorator.oneOf.join('()` or `@')}()\` of \`${decorator.from}\`.`);
};

const isCallable = (member: Member): boolean => ['method', 'getter', 'setter'].includes(member.form) || (member.form === 'property' && member.value?.is === 'function');
const memberNamed = (item: Class, written: string): Member | undefined => {
  const isStatic = written.startsWith('static ');
  const name = isStatic ? written.slice('static '.length) : written;
  return item.members.find(member => (name === 'constructor' ? member.form === 'constructor' : member.name === name && (member.static ?? false) === isStatic));
};

const judgeMembers = ({ mold, fill, say }: Judged, item: Class): void => {
  const override = (mold.override ?? []).map(fill);
  const required = (mold.require ?? []).map(fill);
  const forbidden = (mold.forbid ?? []).map(fill);
  for (const name of [...override, ...required]) if (!memberNamed(item, name)) say(item.at, `The class of this file writes \`${name}\`.`);
  for (const name of override) {
    const member = memberNamed(item, name);
    if (member && !member.override) say(member.at, `\`${name}\` is written with \`override\`: the base calls it.`);
  }
  for (const name of forbidden) {
    const member = memberNamed(item, name);
    if (member) say(member.at, `\`${name}\` is not written here.`);
  }
  const { extra = 'any' } = mold;
  if (extra === 'any') return;
  const named = new Set([...override, ...required, ...forbidden].map(name => name.replace(/^static /u, '')));
  for (const member of item.members) {
    if (!isCallable(member) || named.has(member.name ?? '')) continue;
    if (extra === 'none') say(member.at, `\`${member.name ?? 'a computed member'}\` is one method more than this file may hold${named.size > 0 ? ` (${[...override, ...required].join(', ')})` : ''}.`);
    else if ((member.access ?? 'public') === 'public' && !member.name?.startsWith('#') && !extra.public.some(pattern => isPattern(fill(pattern), member.name ?? ''))) say(member.at, `\`${member.name ?? 'a computed member'}\` is a further public method; what only this class calls is private.`);
  }
};

const injectorsOf = (parameter: Parameter): string[] => (parameter.decorators ?? []).map(item => lastName(item.name));
const judgeInjections = ({ mold, say }: Judged, item: Class): void => {
  const parameters = item.members.find(member => member.form === 'constructor')?.parameters ?? [];
  for (const name of mold.inject?.must ?? []) if (!parameters.some(parameter => injectorsOf(parameter).includes(name))) say(item.at, `The constructor of this class takes \`@${name}()\`.`);
  for (const [injector, type] of Object.entries(mold.inject?.pairs ?? {})) {
    for (const parameter of parameters) {
      if (injectorsOf(parameter).includes(injector) && !(parameter.type?.is === 'name' && lastName(parameter.type.name) === type)) say(parameter.at, `What \`@${injector}()\` gives is typed \`${type}\`.`);
    }
  }
};

const isImport = (use: Use, wanted: string, fill: (text: string) => string): boolean => {
  const [first = '', module] = wanted.split('#');
  const specifier = fill(module ?? first);
  const isModule = specifier.endsWith('/*') ? use.specifier.startsWith(specifier.slice(0, -1)) : use.specifier === specifier;
  return isModule && (module === undefined || (use.names ?? []).some(item => item.name === fill(first) || item.name === '*'));
};

const judgeModule = ({ tree, ask, file, mold, fill, say }: Judged): void => {
  const { uses, directives = [] } = file.skeleton;
  for (const names of mold.imports?.must ?? []) if (!uses.some(use => names.some(name => isImport(use, name, fill)))) say(null, `This file imports \`${names.map(fill).join('` or `')}\`.`);
  for (const name of mold.imports?.forbid ?? []) for (const use of uses) if (isImport(use, name, fill)) say(use.at, `\`${fill(name.split('#')[0] as string)}\` is not imported here.`);
  const root = ask.classify(file.rel).root ?? '';
  for (const names of mold.beside ?? []) {
    if (!names.some(name => tree.sources.has(path.posix.join(path.posix.dirname(file.rel), fill(name))) || tree.sources.has(path.posix.join(root, fill(name))))) say(null, `\`${names.map(fill).join('` or `')}\` stands beside this file.`);
  }
  const exported = mold.export ? tree.names.exportsOf(file.rel) : [];
  for (const name of mold.export ?? []) if (!exported.some(item => isPattern(fill(name), item))) say(null, `This file exports \`${fill(name)}\`.`);
  for (const [directive, wanted] of Object.entries(mold.directive ?? {})) {
    if (directives.includes(directive) !== (wanted === 'must')) say(null, wanted === 'must' ? `This file starts with \`'${directive}'\`.` : `This file carries no \`'${directive}'\`.`);
  }
};

const judgeClasses = (judged: Judged): void => {
  const { file, mold, fill, say } = judged;
  const isAsked = mold.class ?? mold.extends ?? mold.implements ?? mold.decorator ?? mold.override ?? mold.require ?? mold.inject;
  const classes = classesIn(file.skeleton);
  const [first] = classes;
  if (!first) {
    if (isAsked !== undefined) say(null, `This file holds one class${mold.class === undefined ? '' : `, \`${fill(mold.class)}\``}.`);
    return;
  }
  const wanted = mold.class === undefined ? undefined : fill(mold.class);
  const own = classes.find(item => item.name === wanted) ?? first;
  if (wanted !== undefined) {
    if (own.name !== wanted) say(own.at, `The class of this file is \`${wanted}\`, after its name.`);
    for (const item of classes) if (item !== own) say(item.at, `\`${item.name ?? 'a class'}\` is a second class: one file holds one.`);
  }
  for (const item of wanted === undefined ? classes : [own]) {
    judgeHeritage(judged, item);
    judgeMembers(judged, item);
    judgeInjections(judged, item);
  }
};

const moldsOf = new Map<string, readonly SlotMold[]>();
const codes = new Set<string>();
for (const slot of loadSlotManifest().slots) {
  if (!slot.molds) continue;
  moldsOf.set(slot.id, slot.molds);
  for (const mold of slot.molds) codes.add(mold.rule);
}

/** Judges one file by the first mold of a list that holds its name. */
export const judgeByMolds = (judging: Judging, file: TreeFile, molds: readonly SlotMold[]): void => {
  const { root, bindings = {} } = judging.ask.classify(file.rel);
  const relative = root && file.rel.startsWith(`${root}/`) ? file.rel.slice(root.length + 1) : path.posix.basename(file.rel);
  const known: Bindings = new Map(Object.entries(bindings).flatMap(([name, value]) => (value === undefined ? [] : [[name, value] as const])));
  for (const mold of molds) {
    const bound = list(mold.file).map(pattern => boundBy(pattern, relative, known)).find(item => item !== null);
    if (!bound) continue;
    const judged: Judged = { ...judging, file, mold, fill: text => filled(text, bound), say: (at, message) => { judging.report(mold.rule, file.rel, at, message); } };
    judgeClasses(judged);
    judgeModule(judged);
    return;
  }
};

export const DECLARED_MOLDS: TreeRule = {
  codes: [...codes], sides: ['be', 'fe'],
  judge(judging) {
    for (const file of judging.tree.sources.values()) {
      const molds = file.slot === null ? undefined : moldsOf.get(file.slot);
      if (molds) judgeByMolds(judging, file, molds);
    }
  },
};

