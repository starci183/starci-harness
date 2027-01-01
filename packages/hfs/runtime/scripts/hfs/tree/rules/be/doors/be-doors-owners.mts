// be-doors-owners.mts - who declares what: an error family and its file, a schema and its file, the public vocabulary of a projection, a consumer and the
// payload of its event, and the one test world a spec runs in.
import path from 'node:path';
import { calledName, type Ask } from '../../../ask.mjs';
import type { TreeRule } from '../../../rule.mjs';
import { FILE_AT, declaredClasses, fileRule, isPackage, isSpec, slotName, writtenValues, type FileJudging } from './be-doors-shared.mjs';
import type { At, Class, Declaration, Member, Value, Written } from '../../../skeleton.mjs';

const COMMON = '@starci/common';
const PROJECTION_SLOT = 'be.projections';
const SCHEMA_TIERS = ['domain', 'platform', 'integrations'];
const ZOD = /^zod(?:\/|$)/u;
const MIXED = ['class-validator', 'class-transformer', '@nestjs/graphql'];
const SCHEMA_FILE = /\.schema\.ts$/u;
const SIBLING_SCHEMA = /^\.{1,2}\/(?:.*\/)?[^/]+\.schema(?:\.[cm]?[jt]s)?$/u;

/** The capability of the `errors/<capability>.error.ts` home the file is, or null. */
const errorHome = ({ file }: FileJudging): string | null => (file.owner && !isPackage(file.rel)
  ? /^errors\/([a-z][a-z0-9-]*)\.error\.ts$/u.exec(file.rel.slice(file.owner.root.length + 1))?.[1] ?? null : null);

/** What a class chain ends at when it ends at a global: the built-in `Error` among them. */
const extendsBuiltinError = ({ ask, file }: FileJudging, item: Class): boolean => {
  const chain = ask.bases(file.rel, item);
  const last = chain.at(-1);
  if (!last) return calledName(item.extends?.value) === 'Error';
  const declaration = last.declarations.find(entry => entry.is === 'class');
  return last.file !== null && declaration?.is === 'class' && calledName(declaration.class.extends?.value) === 'Error' && ask.origin(last.file, 'Error') === null;
};

/** An error class derives from DomainError and sits in the errors file of its owner. */
const errorClass = fileRule('BE_ERROR_HOME', (judging) => {
  const { ask, file, say } = judging;
  const exportedByList = new Set((file.skeleton.lists ?? []).map(item => item.name));
  for (const { item, declaration } of declaredClasses(file.skeleton)) {
    const { name } = item;
    if (name === null || !item.extends) continue;
    if (ask.bases(file.rel, item).some(base => base.name === 'DomainError' && base.module === COMMON)) {
      if (ask.tierOf(file.rel) === 'package' || (slotName(file) === 'be.tests.world' && /(?:^|\/)tests\/world\/test-world\.error\.ts$/u.test(file.rel))) continue;
      // A class a spec declares and does not export is a test double of the base, not an error family.
      if (/\.spec\.[cm]?ts$/u.test(file.rel) && declaration.exported === undefined && !exportedByList.has(name)) continue;
      const owner = file.owner?.root.split('/').at(-1) ?? null;
      if (errorHome(judging) !== owner || owner === null) say(item.at, `\`${name}\` is an error class outside \`errors/<capability>.error.ts\` of its owner (\`${owner ?? '<capability>'}\`).`);
    } else if (extendsBuiltinError(judging, item)) say(item.at, `\`${name}\` extends the built-in \`Error\`. An error class of the app extends \`DomainError\`.`);
  }
});

/** The one enum, table and empty class an errors file exports. */
const errorFamily = fileRule('BE_ERROR_HOME', (judging) => {
  const { ask, file, say } = judging;
  const capability = errorHome(judging);
  if (capability === null) return;
  const words = capability.split('-');
  const pascal = words.map(word => word.charAt(0).toUpperCase() + word.slice(1)).join('');
  const upper = words.join('_').toUpperCase();
  const [codeName, kindsName, className] = [`${pascal}ErrorCode`, `${upper}_ERROR_KINDS`, `${pascal}Error`];
  const { declarations, uses, lists = [], gives } = file.skeleton;
  const named = declarations.filter(item => item.exported === 'named');
  const isFromCommon = (written: string | null | undefined, name: string): boolean => {
    const origin = written ? ask.origin(file.rel, written) : null;
    return origin?.module === COMMON && origin.name === name;
  };
  const code = named.find(item => item.is === 'enum' && item.name === codeName);
  if (code?.is !== 'enum') say(FILE_AT, `The errors file exports no \`enum ${codeName}\`.`);
  else {
    const value = new RegExp(`^${upper}_[A-Z0-9]+(?:_[A-Z0-9]+)*$`, 'u');
    for (const member of code.members) {
      if (member.value === null) continue;
      const text = String(member.value);
      if (typeof member.value !== 'string' || !value.test(text) || /_(?:EXCEPTION|ERROR)$/u.test(text)) say(member.at, `\`${member.name}\` must be a string \`${upper}_...\` that does not end in \`_ERROR\` or \`_EXCEPTION\`.`);
    }
  }
  const table = named.find(item => item.is === 'variable' && item.name === kindsName);
  if (table?.is !== 'variable') say(FILE_AT, `The errors file exports no \`${kindsName}\` table.`);
  else {
    const args = table.type?.is === 'name' && table.type.name === 'Record' ? table.type.args ?? [] : [];
    const [key, value] = args;
    if (!(args.length === 2 && key?.is === 'name' && key.name === codeName && value?.is === 'name' && isFromCommon(value.name, 'ErrorKind'))) say(table.at, `\`${kindsName}\` is typed \`Record<${codeName}, ErrorKind>\`.`);
  }
  const family = named.find(item => item.is === 'class' && item.name === className);
  if (family?.is !== 'class') say(FILE_AT, `The errors file exports no class \`${className}\`.`);
  else {
    const parent = family.class.extends;
    const [argument] = parent?.args ?? [];
    const isArgumentOk = parent?.args?.length === 1 && argument?.is === 'name' && argument.name === codeName;
    if (!parent || !isFromCommon(calledName(parent.value), 'DomainError') || !isArgumentOk || family.class.members.length > 0) say(family.class.at, `\`${className}\` is an empty class extending \`DomainError<${codeName}>\`.`);
  }
  const only = `An errors file exports only \`${codeName}\`, \`${kindsName}\` and \`${className}\`.`;
  for (const use of uses) if (use.form === 'export') say(use.from, only);
  for (const item of lists) say(item.at, only);
  if (gives) say(gives.at, only);
  for (const item of declarations) {
    if (item.exported === 'default') say(item.at, only);
    else if (item.exported === 'named' && item.name !== codeName && item.name !== kindsName && item.name !== className) say(item.at, `\`${item.name}\` is exported from an errors file, which exports only the code enum, the kinds table and the class.`);
  }
});

/** Where zod may be named, and what may share that file. A spec declares no boundary: it names zod to hand it to its subject, or to read a schema back. */
const schemaPlace = fileRule('BE_SCHEMA_PLACE', ({ file, ask, say }) => {
  const slot = slotName(file);
  const tier = ask.tierOf(file.rel);
  const inDoor = (slot?.startsWith('be.transport.') ?? false) || ['be.feature.webhooks.http', 'be.feature.realtime.graphql', 'be.feature.realtime.websocket', 'be.feature.realtime.sse'].includes(slot ?? '')
    || file.rel.split('/').slice(0, -1).includes('dto');
  const isSchema = SCHEMA_FILE.test(path.posix.basename(file.rel));
  const nivoos = slot !== null && (ask.slot(slot) as { lintProfile?: string } | null)?.lintProfile === 'nivoos';
  for (const use of file.skeleton.uses) {
    if (use.form === 'import-type') continue;
    if (isSchema && !inDoor && use.form === 'import' && MIXED.includes(use.specifier)) say(use.at, `This schema file also imports \`${use.specifier}\`. A schema file holds zod only.`);
    if (!ZOD.test(use.specifier)) continue;
    if (inDoor) say(use.at, '`zod` is imported in a transport door or a `dto/` folder. A door\'s input is validated by `class-validator`.');
    else if (tier === 'feature') say(use.at, '`zod` is imported in a feature file. Schemas belong to the owners of boundary data.');
    else if (tier === 'package' || nivoos) continue;
    else if (!isSchema) say(use.at, '`zod` is imported outside a schema file. Declare the schema in `<name>.schema.ts` beside its reader.');
    else if (!SCHEMA_TIERS.includes(tier ?? '')) say(use.at, `\`zod\` is imported in a ${tier ?? 'non-owner'} file. Schemas belong to the owners of boundary data.`);
  }
}, file => !isSpec(file.rel));

/** The name a chain of calls and members starts at. */
const rootOf = (value: Value): string | null => {
  if (value.is === 'name') return value.name.split('.')[0] ?? null;
  if (value.is === 'call' || value.is === 'member') return rootOf(value.of);
  return null;
};
const SYNTAX: Readonly<Record<string, string>> = { function: 'FunctionDeclaration', class: 'ClassDeclaration', enum: 'EnumDeclaration', namespace: 'ModuleDeclaration' };
/** A type of zod that is a schema, and not what a parse or an inference gives. */
const SCHEMA_TYPE = /^Zod(?!.*(?:Error|Issue|Parse))/u;
/** A call that reads data and gives no schema. */
const PARSING = /^(?:safe)?parse(?:Async)?$|^(?:safe)?(?:en|de)code(?:Async)?$/iu;
const HOLDS = 'a schema file declares zod chains, tables of them, arrow functions whose written result is a `z.ZodType`, the constants its own schemas read, and types';

/** Whether a chain reads data on its way. */
const isParsed = (value: Value): boolean => {
  if (value.is === 'member') return isParsed(value.of);
  if (value.is !== 'call') return false;
  const { of } = value;
  return PARSING.test(of.is === 'name' ? of.name.split('.').at(-1) ?? '' : of.is === 'member' ? of.name : '') || isParsed(of);
};

/** What a name or a value of a schema file is: a schema or a table of them, an arrow that makes one, or a constant its schemas read. */
type Part = 'schema' | 'maker' | 'constant';

/** Reads the parts of one schema file; null for a value that is none. */
const partsOf = (zod: ReadonlySet<string>, declared: ReadonlyMap<string, Part>) => {
  const named = (name: string | null): Part | null => (name === null ? null : zod.has(name) ? 'schema' : declared.get(name) ?? null);
  /** A chain of calls on zod, a schema or a table of them, or the call of a maker. */
  const isChain = (value: Value, parameters: ReadonlySet<string>): boolean => {
    const root = rootOf(value);
    return !isParsed(value) && root !== null && (parameters.has(root) || ['schema', 'maker'].includes(named(root) ?? ''));
  };
  /** Known gap: of a body only the value its last `return` gives is read, not the statements before it. */
  const isMaker = (value: Value & { readonly is: 'function' }): boolean => {
    const { result, gives, parameters } = value;
    const [root, ...rest] = result?.is === 'name' ? result.name.split('.') : [];
    const isSchemaType = root !== undefined && zod.has(root) && SCHEMA_TYPE.test(rest.at(-1) ?? root);
    return isSchemaType && gives !== undefined && isChain(gives, new Set(parameters.flatMap(item => item.name ?? [])));
  };
  const partOf = (value: Value): Part | null => {
    switch (value.is) {
      case 'literal': return 'constant';
      case 'other': return value.syntax === 'RegularExpressionLiteral' ? 'constant' : null;
      case 'name': return named(rootOf(value));
      case 'call': case 'member': return isChain(value, new Set()) ? 'schema' : null;
      case 'function': return isMaker(value) ? 'maker' : null;
      case 'spread': return partOf(value.of);
      case 'array': case 'object': {
        const parts = (value.is === 'array' ? value.items : [...value.entries.map(entry => entry.value), ...value.spreads ?? []]).map(partOf);
        if (parts.includes(null)) return null;
        return parts.some(part => part !== 'constant') ? 'schema' : 'constant';
      }
      default: return null;
    }
  };
  return partOf;
};

/** The reasons a schema file holds more than zod values and types, as far as its declarations say. */
const schemaValues = fileRule('BE_SCHEMA_PLACE', ({ file, say }) => {
  const { uses, declarations, gives, lists = [] } = file.skeleton;
  const imported = (specifier: RegExp): Set<string> => new Set(uses.filter(use => use.form === 'import' && specifier.test(use.specifier)).flatMap(use => (use.names ?? []).map(item => item.as)));
  const zod = imported(ZOD);
  const report = (problem: string): void => { say(FILE_AT, `This schema file holds logic: ${problem}.`); };
  if (zod.size === 0) { report('it imports no zod, so it is not a boundary schema'); return; }
  const declared = new Map<string, Part>([...imported(SIBLING_SCHEMA)].map(name => [name, 'schema']));
  const partOf = partsOf(zod, declared);
  const listed = new Set(lists.map(item => item.name));
  for (const item of declarations) {
    if (item.is === 'type' || item.is === 'interface') continue;
    if (item.is !== 'variable') { report(`a ${String(SYNTAX[item.is])} is logic, not a schema value`); continue; }
    const part = item.value && item.of === undefined ? partOf(item.value) : null;
    if (part === null) { report(`${item.name} is not a zod schema (${HOLDS})`); continue; }
    declared.set(item.name, part);
    // A single literal, such as a limit, may be told to others; a pattern or a list of values may not.
    if (part === 'constant' && item.value?.is !== 'literal' && (item.exported !== undefined || listed.has(item.name))) report(`${item.name} is a constant other files read; declare it with its readers, or keep it unexported for the schemas of this file`);
  }
  if (gives || lists.some(item => item.as === 'default')) report('a ExportAssignment is logic, not a schema value');
}, file => file.rel.endsWith('.schema.ts'));

/** A projection class has only `recompute*` and `get*` in public, and its index keeps the entity inside. */
const projectionShape = fileRule('BE_PROJECTION_SHAPE', ({ file, say }) => {
  if (slotName(file) !== PROJECTION_SLOT) return;
  const base = path.posix.basename(file.rel);
  if (base.endsWith('.projection.ts')) {
    for (const { item } of declaredClasses(file.skeleton)) {
      for (const member of item.members) {
        const { name } = member;
        if (member.form !== 'method' || name === null || name.startsWith('#') || member.access === 'private' || member.access === 'protected') continue;
        const match = /^[a-z]+/u.exec(name);
        const verb = match && (match[0].length === name.length || /[A-Z]/u.test(name.charAt(match[0].length))) ? match[0] : null;
        if (verb !== 'recompute' && verb !== 'get') say(member.at, `\`${name}\` is a public method of a projection, which has only \`recompute*\` and \`get*\`.`);
      }
    }
  }
  if (base !== 'index.ts') return;
  for (const use of file.skeleton.uses) if (use.form === 'export' && use.specifier.endsWith('.projection-entity')) say(use.from, `\`${use.specifier}\` is exported by a projection's index. The entity stays inside.`);
});

/** The string the static `eventName` of an event class holds, over its bases. */
const eventNameOf = (ask: Ask, rel: string, written: string, seen: Set<string> = new Set()): string | null => {
  const origin = ask.origin(rel, written);
  const declaration = origin?.declarations.find(item => item.is === 'class');
  if (!origin?.file || declaration?.is !== 'class' || seen.has(`${origin.file}\0${origin.name}`)) return null;
  seen.add(`${origin.file}\0${origin.name}`);
  const property = declaration.class.members.find(member => member.static && member.name === 'eventName');
  if (property) {
    if (property.value?.is === 'literal' && typeof property.value.value === 'string') return property.value.value;
    if (property.type?.is === 'literal' && typeof property.type.value === 'string') return property.type.value;
    return null;
  }
  const base = calledName(declaration.class.extends?.value);
  return base === null ? null : eventNameOf(ask, origin.file, base, seen);
};

/** Where a consumer stands, and that its file is named after the event it declares. */
const consumerShape = fileRule('BE_EVENT_CONSUMER_SHAPE', ({ ask, file, say }) => {
  const tier = ask.tierOf(file.rel);
  const inWorld = slotName(file) === 'be.tests.world' || (slotName(file)?.startsWith('be.tests.world.') ?? false);
  if (tier === 'e2e' || tier === 'fixtures' || inWorld || (tier === 'platform' && ['event-bus', 'queue'].includes(file.owner?.root.split('/').at(-1) ?? ''))) return;
  const base = path.posix.basename(file.rel);
  const inTransport = slotName(file) === 'be.transport.message';
  const isConsumerFile = base.endsWith('.consumer.ts');
  for (const { item } of declaredClasses(file.skeleton)) {
    const name = item.name ?? 'this class';
    const isConsumer = (item.implements ?? []).some(type => ask.isPlatform(ask.origins(file.rel, type), 'EventConsumer', 'event-bus'));
    if (!isConsumer) {
      if (inTransport && isConsumerFile) say(item.at, `This \`.consumer.ts\` file declares \`${name}\`, which does not implement \`EventConsumer\` of \`platform/event-bus\`.`);
      continue;
    }
    if (!inTransport || !isConsumerFile) { say(item.at, `\`${name}\` implements \`EventConsumer\` outside \`transport/message/<event>.consumer.ts\`.`); continue; }
    const property = item.members.find(member => member.form === 'property' && member.name === 'event');
    const event = property?.value?.is === 'name' ? eventNameOf(ask, file.rel, property.value.name) : null;
    const isUnread = property?.value?.is === 'name' && !ask.origin(file.rel, property.value.name)?.declarations.some(declared => declared.is === 'class');
    if (event === null && isUnread) continue;
    if (event === null) { say(property?.at ?? item.at, `\`${name}.event\` must be an event class whose static \`eventName\` is a string literal.`); continue; }
    const stem = event.replaceAll(/[._]/gu, '-');
    const actual = base.slice(0, -'.consumer.ts'.length);
    if (stem !== actual) say(item.at, `The consumer of \`${event}\` is \`${stem}.consumer.ts\`, but this file is \`${actual}.consumer.ts\`.`);
  }
});

/** The payload type of an event declares the dedupe key, followed through the types of its own file. */
const eventKey = fileRule('BE_EVENT_BUS_SHAPE', ({ file, say }) => {
  const local = new Map<string, Declaration>(file.skeleton.declarations.filter(item => item.is === 'interface' || item.is === 'type').map(item => [item.name, item]));
  const declaresKey = (members: readonly Member[]): boolean => members.some(member => member.form === 'property' && member.name === 'dedupeKey');
  for (const { item } of declaredClasses(file.skeleton)) {
    if (calledName(item.extends?.value) !== 'BaseEvent') continue;
    const seen = new Set<string>();
    // `null`: a type of another file, which is not read.
    const anyOf = (answers: readonly (boolean | null)[]): boolean | null => (answers.includes(true) ? true : answers.includes(null) ? null : false);
    const carries = (name: string): boolean | null => {
      if (name === 'EventPayload') return true;
      const declaration = local.get(name);
      if (!declaration) return null;
      if (seen.has(name)) return false;
      seen.add(name);
      if (declaration.is === 'type') return carriesType(declaration.type);
      if (declaration.is !== 'interface') return false;
      return declaresKey(declaration.members) || anyOf((declaration.extends ?? []).map(type => (type.is === 'name' ? carries(type.name) : false)));
    };
    const carriesType = (type: Written): boolean | null => {
      if (type.is === 'object') return declaresKey(type.members);
      if (type.is === 'intersection') return anyOf(type.parts.map(carriesType));
      return type.is === 'name' ? carries(type.name) : false;
    };
    const declared = item.members.find(member => member.form === 'property' && member.name === 'payload')
      ?? item.members.filter(member => member.form === 'constructor').flatMap(member => member.parameters ?? [])
        .find(parameter => parameter.name === 'payload' && (parameter.access !== undefined || parameter.readonly));
    if (declared && !declared.type) continue;
    if (!declared?.type || carriesType(declared.type) === false) say(item.at, `The payload of \`${item.name ?? 'the event'}\` has no \`dedupeKey\`.`);
  }
}, file => /(?:^|\/)src\/modules\/events\/.+\.event\.ts$/u.test(file.rel));

/** An integration or e2e spec runs in the one test world. A call inside a function is not read: only a constant written at the top is. */
const worldShape = fileRule('BE_SPEC_WORLD_MISSING', ({ file, say }) => {
  const slot = slotName(file);
  const wants = slot === 'be.tests.integration' ? 'modules' : slot === 'be.tests.e2e' ? 'apps' : null;
  if (!wants) return;
  const { uses, declarations } = file.skeleton;
  const isBound = declarations.some(item => item.name === 'useTestWorld') || uses.some(use => (use.names ?? []).some(item => item.as === 'useTestWorld' || (item.name === '*' && (use.members ?? []).includes('useTestWorld'))));
  // a spec that never takes the world is test-infra-placement's line
  if (!isBound) return;
  const literal = 'The options of `useTestWorld(...)` must be one object literal with plain keys.';
  for (const value of writtenValues(file.skeleton)) {
    if (value.is !== 'call' || calledName(value.of) !== 'useTestWorld') continue;
    const [options] = value.args;
    if (options?.is !== 'object') { say(value.at, literal); continue; }
    const hidden: At | undefined = options.spreads?.[0]?.at ?? options.entries.find(entry => entry.name === null)?.at;
    if (hidden !== undefined) { say(hidden, literal); continue; }
    const keys = options.entries.map(entry => entry.name);
    if (wants === 'modules' ? !keys.includes('modules') : !keys.includes('apps') || keys.includes('modules')) say(value.at, `This spec must call \`useTestWorld({ ${wants} })\`.`);
  }
});

export const DOOR_OWNER_RULES: readonly TreeRule[] = [errorClass, errorFamily, schemaPlace, schemaValues, projectionShape, consumerShape, eventKey, worldShape];
