// be-contracts-names.mts - the names and places of back-end source: a file says its role, what it declares says it too, and a feature keeps its two layers apart.
import { classesIn, type Ask } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { SideTree, TreeFile } from '../../../side-tree.mjs';
import { nameAtOf, type At, type Class, type Declaration, type Decorator, type Skeleton, type Value, type Written } from '../../../skeleton.mjs';
import { below, classesOfFiles, exportedHere, fromPackage, ofKind, stemOf } from './be-contracts-shared.mjs';

const LAYOUT = 'BE_FEATURE_LAYOUT_INVALID';
const FORM = 'BE_SOURCE_FORM';
const APPLICATION_ROLES: ReadonlySet<string> = new Set(['command', 'contracts', 'handler', 'query']);
const TRANSPORT_ROLES: ReadonlySet<string> = new Set(['args', 'cli', 'consumer', 'controller', 'gateway', 'input', 'processor', 'request', 'resolver', 'response', 'type']);
/** The class-bearing roles: a class is named after its file and ends in the role. */
const CLASS_SUFFIX: ReadonlyMap<string, string> = new Map([
  ['args', 'Args'], ['cli', 'Cli'], ['client', 'Client'], ['command', 'Command'], ['consumer', 'Consumer'],
  ['controller', 'Controller'], ['entity', 'Entity'], ['error', 'Error'], ['filter', 'Filter'], ['gateway', 'Gateway'],
  ['guard', 'Guard'], ['handler', 'Handler'], ['input', 'Input'], ['interceptor', 'Interceptor'], ['processor', 'Processor'], ['event', 'Event'], ['queue', 'Queue'],
  ['projection', 'Projection'], ['projection-entity', 'ProjectionEntity'], ['step', 'Step'], ['mapper', 'Mapper'], ['module', 'Module'], ['module-definition', 'Module'], ['policy', 'Policy'], ['query', 'Query'],
  ['request', 'Request'], ['resolver', 'Resolver'], ['response', 'Response'], ['service', 'Service'], ['type', 'Type'],
]);
/** The transport roles whose object contracts carry the role in their name. */
const CONTRACT_SUFFIX: ReadonlyMap<string, string> = new Map([['args', 'Args'], ['input', 'Input'], ['request', 'Request'], ['response', 'Response'], ['rows', 'Row'], ['type', 'Type']]);
/** An interface declared under one of these roles names a port: a class may end in its name. */
const PORT_ROLES: ReadonlySet<string> = new Set(['contracts', 'port']);
const NON_CLASS_ROLES: ReadonlySet<string> = new Set(['constants', 'contracts', 'decorators', 'enum', 'providers', 'types']);
const HYPHEN_ROLES = [...CLASS_SUFFIX.keys()].sort((a, b) => b.length - a.length);
/** The library names that stand for an object. */
const OBJECT_LIBRARY: ReadonlySet<string> = new Set(['Record', 'Partial', 'Pick', 'Omit', 'Required', 'Readonly', 'Array', 'ReadonlyArray', 'Promise', 'Map', 'Set', 'Date']);
const GRAPHQL = '@nestjs/graphql';
const FIELD_KINDS: ReadonlySet<string> = new Set(['Query', 'Mutation', 'Subscription']);
const DTO_KINDS: ReadonlySet<string> = new Set(['ArgsType', 'InputType', 'ObjectType']);
const ENTITY_KINDS: ReadonlySet<string> = new Set(['Entity', 'ViewEntity']);
const ARGS: ReadonlySet<string> = new Set(['Args']);
const PASCAL = /^[A-Z][A-Za-z0-9]*$/u;
const CAMEL = /^[a-z][A-Za-z0-9]*$/u;
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*$/u;
const MIGRATION = /^\d{10,}-[A-Z][A-Za-z0-9]*$/u;

/** A file under one of the backend roots, with what its path says. */
interface Source {
  readonly rel: string;
  readonly skeleton: Skeleton;
  readonly isFeature: boolean;
  /** The folders below the root, lower case. */
  readonly folders: readonly string[];
  readonly base: string;
  readonly role: string | null;
  readonly isSpec: boolean;
}

const roleOf = (base: string, skeleton: Skeleton): string | null => {
  const segments = base.split('.');
  if (segments.length > 1) return segments.at(-1)?.toLowerCase() ?? null;
  const lower = base.toLowerCase();
  const known = HYPHEN_ROLES.find(role => lower === role || lower.endsWith(`-${role}`));
  if (known) return known;
  return skeleton.declarations.some(item => item.is === 'enum') ? 'enum' : null;
};

const sourceOf = ({ config }: SideTree, { rel, skeleton }: TreeFile): Source | null => {
  const inFeature = below(rel, config.backend.features);
  const inside = inFeature ?? below(rel, config.backend.modules);
  if (inside === null) return null;
  const stem = stemOf(rel);
  const base = stem.replace(/\.(?:int-)?spec$/iu, '');
  return { rel, skeleton, isFeature: inFeature !== null, folders: inside.split('/').slice(0, -1).map(part => part.toLowerCase()), base, role: roleOf(base, skeleton), isSpec: base !== stem };
};

const judgeLayers = (judging: Judging, { rel, skeleton, folders, base, role, isSpec }: Source): void => {
  const say = (message: string): void => { judging.report(LAYOUT, rel, skeleton.start, message); };
  const transport = folders.indexOf('transport');
  const isApplication = folders.includes('application');
  const isTransport = transport >= 0;
  if (isApplication && isTransport) say('A feature source cannot belong to both application and transport layers.');
  if (role !== null && APPLICATION_ROLES.has(role) && !isApplication) say(`${role} source belongs under the feature application/ layer.`);
  if (role !== null && TRANSPORT_ROLES.has(role) && !isTransport) say(`${role} source belongs under the feature transport/<protocol>/ layer.`);
  if (isApplication && role !== null && TRANSPORT_ROLES.has(role)) say(`Transport role ${role} cannot live in application/.`);
  if (isTransport && role !== null && APPLICATION_ROLES.has(role)) say(`Application role ${role} cannot live in transport/.`);
  if (isTransport && transport >= folders.length - 1) say('Feature transport source must name a protocol below transport/.');
  if (!isSpec && (MIGRATION.test(base) || folders.includes('migrations'))) {
    say('The schema changes by SQL files alone; write this migration as db/migrations/<connection>/<stamp>_<name>.sql and delete the file.');
  }
  if (role === 'entity') say('Entity source cannot be owned by a feature; place schema under the declared persistence module.');
};

/** The names of the ports a class implements. */
const portsOf = (ask: Ask, rel: string, item: Class): readonly string[] => (item.implements ?? []).flatMap(type => ask.origins(rel, type))
  .filter(origin => origin.file !== null && origin.declarations.some(entry => entry.is === 'interface' || entry.is === 'type') && PORT_ROLES.has(stemOf(origin.file).split('.').at(-1) ?? ''))
  .map(origin => origin.name);

const suffixOf = (role: string | null): string | null => (role === null || NON_CLASS_ROLES.has(role) ? null : CLASS_SUFFIX.get(role) ?? null);

const judgeClassNames = (judging: Judging, source: Source): void => {
  const { ask } = judging;
  const { rel, skeleton, isFeature, folders, role } = source;
  const exported = exportedHere(skeleton);
  const suffix = suffixOf(role);
  for (const declaration of ofKind(skeleton.declarations, 'class')) {
    const { class: item } = declaration;
    const at = nameAtOf(declaration);
    const kinds = (item.decorators ?? []).map(entry => fromPackage(ask, rel, entry.name, GRAPHQL, DTO_KINDS) ?? fromPackage(ask, rel, entry.name, 'typeorm', ENTITY_KINDS));
    if (kinds.some(kind => kind !== null && DTO_KINDS.has(kind)) && (!isFeature || folders[folders.indexOf('transport') + 1] !== 'graphql' || !folders.includes('transport'))) {
      judging.report(LAYOUT, rel, at, 'GraphQL DTO classes belong under a feature transport/graphql/ boundary.');
    }
    if (isFeature && kinds.some(kind => kind !== null && ENTITY_KINDS.has(kind))) judging.report(LAYOUT, rel, at, 'TypeORM entities cannot be owned by a feature; place them under the declared persistence module.');
    if (!exported.has(declaration.name) || item.name === null || suffix === null || item.name.endsWith(suffix)) continue;
    if (portsOf(ask, rel, item).some(port => item.name?.endsWith(port))) continue;
    judging.report(FORM, rel, at, `Exported class ${item.name} must end in ${suffix} for a ${role ?? ''} source file, or in the name of the port it implements.`);
  }
};

/** The names a value that is a class is known by, or null when it is none. */
const classNamesOf = (ask: Ask, rel: string, value: Value, seen: ReadonlySet<Value> = new Set()): readonly string[] | null => {
  if (value.is === 'class') return value.class.name === null ? [] : [value.class.name];
  if (value.is !== 'name' || seen.has(value)) return null;
  const origin = ask.origin(rel, value.name);
  for (const item of origin?.declarations ?? []) {
    if (item.is === 'class') return item.class.name === null ? [] : [item.class.name];
    if (item.is === 'variable' && item.value) return classNamesOf(ask, origin?.file ?? rel, item.value, new Set([...seen, value]));
  }
  return null;
};

const judgeClassValues = (judging: Judging, { rel, skeleton, role }: Source): void => {
  const suffix = suffixOf(role);
  const exported = exportedHere(skeleton);
  if (suffix === null) return;
  for (const item of ofKind(skeleton.declarations, 'variable')) {
    if (!exported.has(item.name) || item.of !== undefined || !item.value) continue;
    const names = classNamesOf(judging.ask, rel, item.value);
    const invalid = names && [item.name, ...names].find(name => !name.endsWith(suffix));
    if (invalid) judging.report(FORM, rel, item.at, `Exported class value ${invalid} must end in ${suffix} for a ${role ?? ''} source file.`);
  }
};

const judgeEnums = (judging: Judging, { rel, skeleton }: Source): void => {
  for (const item of ofKind(skeleton.declarations, 'enum')) {
    if (item.const || !PASCAL.test(item.name)) judging.report(FORM, rel, nameAtOf(item), 'Enums must be non-const declarations with PascalCase names.');
    for (const member of item.members) {
      if (!PASCAL.test(member.name) || typeof member.value !== 'string') judging.report(FORM, rel, member.at, 'Enum members must use PascalCase names with explicit static string values.');
    }
  }
};

/** Whether a written type is an object. */
const isObject = (ask: Ask, rel: string, type: Written, seen: ReadonlySet<Declaration> = new Set()): boolean => {
  if (type.is === 'object') return true;
  if (type.is === 'other') return type.syntax === 'MappedType';
  if (type.is === 'union' || type.is === 'intersection') return type.parts.some(part => isObject(ask, rel, part, seen));
  if (type.is !== 'name') return false;
  const origin = ask.origin(rel, type.name);
  if (!origin) return OBJECT_LIBRARY.has(type.name);
  return origin.declarations.some(item => item.is === 'interface'
    || (item.is === 'type' && !seen.has(item) && isObject(ask, origin.file ?? rel, item.type, new Set([...seen, item]))));
};

const judgeContracts = (judging: Judging, { rel, skeleton, role, isSpec }: Source): void => {
  const suffix = role === null ? undefined : CONTRACT_SUFFIX.get(role);
  if (suffix === undefined || isSpec) return;
  const exported = exportedHere(skeleton);
  /** `I<Class>` beside a decorated class is the interface of that class. */
  const isCompanion = (name: string): boolean => /^I[A-Z]/u.test(name)
    && ofKind(skeleton.declarations, 'class').some(item => item.name === name.slice(1) && (item.class.decorators ?? []).length > 0);
  for (const item of skeleton.declarations) {
    if (item.is !== 'interface' && item.is !== 'type') continue;
    if (!exported.has(item.name) || item.name.endsWith(suffix) || isCompanion(item.name)) continue;
    if (item.is === 'type' && !isObject(judging.ask, rel, item.type)) continue;
    judging.report(FORM, rel, nameAtOf(item), `Public object contract ${item.name} in a ${role ?? ''} source file must end in ${suffix}.`);
  }
};

/** The field a `@Query`, `@Mutation` or `@Subscription` names: a written `name`, else the method. */
const judgeField = (judging: Judging, rel: string, decorator: Decorator, kind: string, method: string | null, at: At): void => {
  const options = decorator.args?.find(value => value.is === 'object');
  const named = options?.is === 'object' ? options.entries.filter(entry => entry.name === 'name') : [];
  const [only] = named;
  // A `name` that is no one written string is not judged.
  if (decorator.args === undefined || named.length > 1 || (only && (only.value.is !== 'literal' || typeof only.value.value !== 'string'))) return;
  const written = only?.value.is === 'literal' ? String(only.value.value) : null;
  const place = only?.value.at ?? at;
  if (written !== null && method !== null && written !== method) judging.report(FORM, rel, place, `GraphQL @${kind} field name ${written} must equal its method name ${method}.`);
  const name = written ?? method;
  if (name !== null && !CAMEL.test(name)) judging.report(FORM, rel, place, `GraphQL field name ${name} must be camelCase.`);
};

/** The decorators of the fields and arguments of a class. Under no backend root only `@Subscription` is judged. */
const judgeGraphql = (judging: Judging, rel: string, item: Class, isRooted: boolean): void => {
  const { ask } = judging;
  const field = (decorators: readonly Decorator[] | undefined, method: string | null, at: At): void => {
    for (const decorator of decorators ?? []) {
      const kind = fromPackage(ask, rel, decorator.name, GRAPHQL, FIELD_KINDS);
      if (kind !== null && (isRooted || kind === 'Subscription')) judgeField(judging, rel, decorator, kind, method, at);
    }
  };
  field(item.decorators, item.name, item.at);
  for (const member of item.members) {
    field(member.decorators, member.name, nameAtOf(member));
    if (!isRooted) continue;
    for (const decorator of (member.parameters ?? []).flatMap(parameter => parameter.decorators ?? [])) {
      const [first] = decorator.args ?? [];
      if (first?.is !== 'literal' || typeof first.value !== 'string' || first.value === 'input') continue;
      if (fromPackage(ask, rel, decorator.name, GRAPHQL, ARGS) !== null) judging.report(FORM, rel, first.at, 'GraphQL request arguments use the literal name input.');
    }
  }
};

/** Every value written outside a body, the ones inside it included. */
const valuesIn = (value: Value): readonly Value[] => {
  let inner: readonly Value[] = [];
  if (value.is === 'call' || value.is === 'new') inner = [value.of, ...value.args];
  else if (value.is === 'object') inner = [...value.entries.map(entry => entry.value), ...value.spreads ?? []];
  else if (value.is === 'array') inner = value.items;
  else if (value.is === 'spread' || value.is === 'await' || value.is === 'member') inner = [value.of];
  return [value, ...inner.flatMap(valuesIn)];
};

const judgeSchemas = (judging: Judging, { rel, skeleton }: Source): void => {
  const written = [
    ...ofKind(skeleton.declarations, 'variable').flatMap(item => (item.value ? [item.value] : [])),
    ...classesIn(skeleton).flatMap(item => item.members.flatMap(member => (member.value ? [member.value] : []))),
    ...(skeleton.gives ? [skeleton.gives] : []),
  ];
  for (const value of new Set(written.flatMap(valuesIn))) {
    if (value.is !== 'new' || value.of.is !== 'name') continue;
    if (fromPackage(judging.ask, rel, value.of.name, 'typeorm', new Set(['EntitySchema'])) !== null) {
      judging.report(LAYOUT, rel, value.of.at, 'TypeORM EntitySchema cannot be owned by a feature; place schema under its declared persistence module.');
    }
  }
};

export const SOURCE_NAME_RULES: readonly TreeRule[] = [{
  codes: [LAYOUT, FORM], sides: ['be'],
  judge(judging) {
    const { tree, ask } = judging;
    for (const file of tree.files.values()) {
      const source = sourceOf(tree, file);
      if (!source) continue;
      if (!MIGRATION.test(source.base) && !KEBAB.test(source.base)) {
        judging.report(FORM, source.rel, source.skeleton.start, `Source basename ${source.base} must use kebab-case segments plus an explicit role suffix.`);
      }
      if (source.isFeature) {
        judgeLayers(judging, source);
        judgeSchemas(judging, source);
      }
      judgeClassNames(judging, source);
      judgeClassValues(judging, source);
      judgeEnums(judging, source);
      judgeContracts(judging, source);
    }
    // A subscription is named by the same relation in every back-end feature, beyond the roots too.
    for (const { rel, item } of classesOfFiles(tree.files.values())) {
      const file = tree.files.get(rel);
      const isRooted = below(rel, [...tree.config.backend.features, ...tree.config.backend.modules]) !== null;
      const slot = file?.owner ? ask.slot(file.owner.slot) : null;
      if (isRooted || (slot?.tier === 'feature' && slot.profiles?.includes('be'))) judgeGraphql(judging, rel, item, isRooted);
    }
  },
}];
