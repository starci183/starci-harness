// be-contracts-public.mts - what an owner entry exports takes and gives named contracts: judged by the types that are written, names and aliases followed.
import { decoratorNamed, type Ask } from '../ask.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import { nameAtOf, type At, type Declaration, type Member, type Parameter, type Value, type Written } from '../skeleton.mjs';
import { chainOf, classNamed, exportedHere, ofKind, stemOf, type PlacedClass } from './be-contracts-shared.mjs';

const RULE = 'BE_PUBLIC_CONTRACT_FORM';
/** What is peeled off a type before its form is asked. */
const WRAPPERS: ReadonlySet<string> = new Set(['Promise', 'Readonly', 'Awaited', 'Array', 'ReadonlyArray']);
/** The library types that write a shape where they stand. */
const SHAPES: ReadonlySet<string> = new Set(['Record', 'Partial', 'Pick', 'Omit', 'Required']);
/** Files whose exports are wiring and data, no surface of the capability. */
const NO_SURFACE: ReadonlySet<string> = new Set(['config', 'configuration', 'constants', 'main', 'module', 'module-definition', 'providers']);

/** One way to call something, with the file whose names its types are written in. */
interface Signature { readonly rel: string; readonly parameters: readonly Parameter[]; readonly result?: Written | undefined; readonly body?: boolean }
/** A thing that is called, under the name a finding speaks of. */
interface Callable { readonly name: string; readonly key: string; readonly signatures: readonly Signature[] }

const isBasic = (type: Written, name: string): boolean => type.is === 'basic' && type.name === name;

const isInlineUnion = (judging: Judging, rel: string, parts: readonly Written[], seen: ReadonlySet<string>): boolean => {
  const flat = (list: readonly Written[]): readonly Written[] => list.flatMap(part => (part.is === 'union' ? flat(part.parts) : [part]));
  const all = flat(parts);
  if (all.some(part => isBasic(part, 'any') || isBasic(part, 'unknown'))) return false;
  // `string` takes in every literal of its kind, `never` adds nothing, and `null` or `undefined` beside a type says it may be absent, which is no shape.
  const left = all.filter(part => !['never', 'null', 'undefined'].some(name => isBasic(part, name)) && !(part.is === 'literal' && part.value === null) && !(part.is === 'literal' && all.some(other => isBasic(other, typeof part.value))));
  const [first] = left;
  if (left.length < 2) return first !== undefined && isInline(judging, rel, first, seen);
  return !left.every(part => part.is === 'literal' && typeof part.value === 'boolean');
};

/** Whether `typeof name` is a shape written nowhere by name: an object, a list or a function held by a constant. */
const isInlineConstant = (judging: Judging, rel: string, name: string, seen: ReadonlySet<string>): boolean => {
  const origin = judging.ask.origin(rel, name);
  if (origin?.file == null) return false;
  const key = `${origin.file}\0${origin.name}`;
  if (seen.has(key)) return false;
  if (origin.declarations.some(item => item.is === 'function')) return true;
  const [variable] = ofKind(origin.declarations, 'variable');
  if (!variable) return false;
  if (variable.type) return isInline(judging, origin.file, variable.type, new Set([...seen, key]));
  return variable.value?.is === 'object' || variable.value?.is === 'array' || variable.value?.is === 'function';
};

/** Whether a written type is a shape in place of a name. */
const isInline = (judging: Judging, rel: string, type: Written, seen: ReadonlySet<string> = new Set()): boolean => {
  switch (type.is) {
    case 'name': {
      // A name the app or a package declares is a contract; only the library's own names are looked into.
      if (judging.ask.origin(rel, type.name)) return false;
      const [only, ...more] = type.args ?? [];
      if (WRAPPERS.has(type.name)) return only !== undefined && more.length === 0 && isInline(judging, rel, only, seen);
      return SHAPES.has(type.name);
    }
    case 'array': return isInline(judging, rel, type.of, seen);
    case 'union': return isInlineUnion(judging, rel, type.parts, seen);
    case 'object': case 'tuple': case 'intersection': case 'function': return true;
    case 'typeof': return isInlineConstant(judging, rel, type.name, seen);
    case 'other': return type.syntax === 'MappedType';
    default: return false;
  }
};

/** The signatures of a written type that can be called: a function type, or the call signatures of a type it names. */
const signaturesOfType = (ask: Ask, rel: string, type: Written, seen: ReadonlySet<string> = new Set()): readonly Signature[] => {
  if (type.is === 'function') return [{ rel, parameters: type.parameters, result: type.result }];
  const calls = (at: string, members: readonly Member[]): readonly Signature[] =>
    members.filter(item => item.form === 'call').map(item => ({ rel: at, parameters: item.parameters ?? [], result: item.type }));
  if (type.is === 'object') return calls(rel, type.members);
  const origin = type.is === 'name' ? ask.origin(rel, type.name) : null;
  if (origin?.file == null || seen.has(`${origin.file}\0${origin.name}`)) return [];
  const next = new Set([...seen, `${origin.file}\0${origin.name}`]);
  const file = origin.file;
  return origin.declarations.flatMap((item) => {
    if (item.is === 'type') return signaturesOfType(ask, file, item.type, next);
    return item.is === 'interface' ? calls(file, item.members) : [];
  });
};

const signaturesOfMember = (ask: Ask, rel: string, member: Member): readonly Signature[] => {
  if (member.form === 'method') return [{ rel, parameters: member.parameters ?? [], result: member.type, body: member.body === true }];
  if (member.form !== 'property' && member.form !== 'getter') return [];
  if (member.type) return signaturesOfType(ask, rel, member.type);
  return member.value?.is === 'function' ? [{ rel, parameters: member.value.parameters, result: member.value.result }] : [];
};

/** Overloads are what is called: with a signature without a body, the bodies beside it are not. */
const overloads = (signatures: readonly Signature[]): readonly Signature[] => {
  const bare = signatures.filter(item => !item.body);
  return bare.length > 0 ? bare : signatures;
};

/** The public members of one name over a list of holders, the first holder that writes it winning. */
const memberCallables = (ask: Ask, owner: string, holders: readonly { readonly rel: string; readonly members: readonly Member[] }[]): readonly Callable[] => {
  const found = new Map<string, Callable>();
  for (const { rel, members } of holders) {
    const own = new Map<string, Member[]>();
    for (const member of members) {
      // An optional member may be absent, so it is no call of the surface; a `#` name and a restricted one are not public.
      if (member.name === null || member.name.startsWith('#') || member.optional || (member.access ?? 'public') !== 'public') continue;
      const key = `${member.static ? 'static ' : ''}${member.name}`;
      own.set(key, [...own.get(key) ?? [], member]);
    }
    for (const [key, list] of own) {
      if (found.has(key)) continue;
      const signatures = list.flatMap(member => signaturesOfMember(ask, rel, member));
      const [first] = list;
      if (first) found.set(key, { name: `${owner}.${first.name ?? ''}`, key: `${rel}\0${first.at}`, signatures: overloads(signatures) });
    }
  }
  return [...found.values()];
};

const classCallables = (judging: Judging, owner: string, first: PlacedClass): readonly Callable[] =>
  memberCallables(judging.ask, owner, chainOf(judging.ask, judging.tree, first).map(({ rel, item }) => ({ rel, members: item.members })));

/** An interface and the interfaces and object aliases it extends. */
const interfaceHolders = (ask: Ask, rel: string, item: Extract<Declaration, { is: 'interface' }>, seen: Set<Declaration>): { rel: string; members: readonly Member[] }[] => {
  if (seen.has(item)) return [];
  seen.add(item);
  return [{ rel, members: item.members }, ...(item.extends ?? []).flatMap((base) => {
    const origin = base.is === 'name' ? ask.origin(rel, base.name) : null;
    if (origin?.file == null) return [];
    const file = origin.file;
    return origin.declarations.flatMap((entry) => {
      if (entry.is === 'interface') return interfaceHolders(ask, file, entry, seen);
      return entry.is === 'type' && entry.type.is === 'object' ? [{ rel: file, members: entry.type.members }] : [];
    });
  })];
};

/** What the value of a constant without a written type shows: itself when it is a function, else the calls it holds. */
const valueCallables = (judging: Judging, owner: string, key: string, rel: string, value: Value): readonly Callable[] => {
  if (value.is === 'function') return [{ name: owner, key, signatures: [{ rel, parameters: value.parameters, result: value.result }] }];
  if (value.is === 'class') return classCallables(judging, owner, { rel, item: value.class });
  if (value.is === 'new' && value.of.is === 'name') {
    const made = classNamed(judging.ask, judging.tree, rel, value.of.name);
    return made ? classCallables(judging, owner, made) : [];
  }
  if (value.is === 'name') {
    const origin = judging.ask.origin(rel, value.name);
    return origin?.file == null ? [] : origin.declarations.flatMap(item => declarationCallables(judging, owner, origin.file as string, item, key));
  }
  if (value.is !== 'object') return [];
  // Only the method shorthand of an object literal is a call of the surface; there the entry and its function start at one place.
  return value.entries.flatMap(entry => (entry.name !== null && entry.value.is === 'function' && entry.value.at === entry.at
    ? [{ name: `${owner}.${entry.name}`, key: `${rel}\0${entry.at}`, signatures: [{ rel, parameters: entry.value.parameters, result: entry.value.result }] }]
    : []));
};

const declarationCallables = (judging: Judging, owner: string, rel: string, item: Declaration, key: string): readonly Callable[] => {
  if (item.is === 'function') return [{ name: owner, key, signatures: [{ rel, parameters: item.parameters, result: item.result, body: item.body === true }] }];
  if (item.is === 'class') return classCallables(judging, owner, { rel, item: item.class });
  if (item.is === 'interface') return memberCallables(judging.ask, owner, interfaceHolders(judging.ask, rel, item, new Set()));
  if (item.is !== 'variable') return [];
  if (!item.type) return item.value ? valueCallables(judging, owner, key, rel, item.value) : [];
  const own = signaturesOfType(judging.ask, rel, item.type);
  const origin = item.type.is === 'name' ? judging.ask.origin(rel, item.type.name) : null;
  const held = origin?.file == null ? [] : origin.declarations.flatMap((entry) => {
    if (entry.is === 'class') return classCallables(judging, owner, { rel: origin.file as string, item: entry.class });
    return entry.is === 'interface' ? memberCallables(judging.ask, owner, interfaceHolders(judging.ask, origin.file as string, entry, new Set())) : [];
  });
  return [...(own.length > 0 ? [{ name: owner, key, signatures: own }] : []), ...held];
};

/** The signatures of one name: the overloads of a function are one call. */
const callablesOf = (judging: Judging, owner: string, rel: string, declarations: readonly Declaration[]): readonly Callable[] => {
  const functions = ofKind(declarations, 'function');
  const [first] = declarations;
  const key = `${rel}\0${first?.at ?? 0}`;
  if (functions.length > 0) {
    return [{ name: owner, key, signatures: overloads(functions.map(item => ({ rel, parameters: item.parameters, result: item.result, body: item.body === true }))) }];
  }
  return declarations.flatMap(item => declarationCallables(judging, owner, rel, item, key));
};

const judgeSignature = (judging: Judging, name: string, signature: Signature, path: string, at: At): void => {
  const say = (message: string): void => { judging.report(RULE, path, at, `${name} ${message}`); };
  for (const parameter of signature.parameters) {
    if (parameter.name === 'this') continue;
    if (!parameter.type) say('must declare the type of each public input.');
    else if (isInline(judging, signature.rel, parameter.type)) say('uses an inline object/union input; expose a named contract or a positional primitive.');
  }
  if (!signature.result) say('must declare an explicit public output type.');
  else if (isInline(judging, signature.rel, signature.result)) say('uses an inline object/union output; expose a named result contract or a primitive.');
};

/** Judges each callable once, at the name the owner exports it under. */
const judgeCallables = (judging: Judging, seen: Set<string>, callables: readonly Callable[], path: string, at: At): void => {
  for (const callable of callables) {
    if (seen.has(callable.key)) continue;
    seen.add(callable.key);
    for (const signature of callable.signatures) judgeSignature(judging, callable.name, signature, path, at);
  }
};

/** Wiring and data files, and a Nest module, are no surface. */
const isHelper = (ask: Ask, rel: string, item: Declaration): boolean => {
  const base = stemOf(rel).toLowerCase();
  const segments = base.split('.');
  if (NO_SURFACE.has(base) || (segments.length > 1 && NO_SURFACE.has(segments.at(-1) ?? ''))) return true;
  if (item.is !== 'class' || !item.name.endsWith('Module')) return false;
  const written = decoratorNamed(item.class.decorators, 'Module');
  return written !== undefined && ask.origin(rel, written.name)?.module === '@nestjs/common';
};

const isUseCase = (rel: string): boolean => {
  const base = stemOf(rel).toLowerCase();
  const segments = base.split('.');
  const role = segments.length > 1 ? segments.at(-1) : base;
  return (role === 'use-case' || (segments.length === 1 && base.endsWith('-use-case'))) && !rel.includes('/transport/');
};

export const PUBLIC_CONTRACT_RULES: readonly TreeRule[] = [{
  codes: [RULE], sides: ['be'],
  judge(judging) {
    const { tree, ask } = judging;
    const seen = new Set<string>();
    for (const owner of tree.config.owners ?? []) {
      for (const name of tree.names.exportsOf(owner.entry)) {
        const found = tree.names.exported(owner.entry, name);
        if (found?.is !== 'declared' || !tree.files.has(found.file)) continue;
        const [first] = found.declarations;
        if (!first || isHelper(ask, found.file, first)) continue;
        judgeCallables(judging, seen, callablesOf(judging, found.name, found.file, found.declarations), found.file, nameAtOf(first));
      }
    }
    // What a use case is asked to `execute` is public whether or not an owner passes it on.
    for (const { rel, skeleton } of tree.files.values()) {
      if (!isUseCase(rel)) continue;
      const exported = exportedHere(skeleton);
      for (const item of ofKind(skeleton.declarations, 'class')) {
        if (!exported.has(item.name)) continue;
        const execute = classCallables(judging, item.name, { rel, item: item.class }).filter(callable => callable.name === `${item.name}.execute`);
        judgeCallables(judging, seen, execute.map(callable => ({ ...callable, name: 'execute' })), rel, nameAtOf(item));
      }
    }
  },
}];
