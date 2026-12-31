// be-core-data.mts - what an entity declares and who may receive an `EntityManager`, a connection or a repository, judged by the types and decorators written.
import { decoratorNamed, entryOf, type Ask, type Origin } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import type { At, Class, Decorator, Member, Parameter, Value, Written } from '../../../skeleton.mjs';
import { allClasses, capabilityOf, decoratorsIn, inCli, inPlatform, inTestWorld, judgedFiles, walkTypes, walkValues } from './be-core-shared.mjs';

const UNNAMED = 'BE_UNNAMED_DATA_ACCESS';
const INFRA_TYPES: ReadonlySet<string> = new Set(['EntityManager', 'DataSource', 'QueryRunner']);
const CONNECTION_TYPES: ReadonlySet<string> = new Set(['DataSource', 'QueryRunner']);
const REPOSITORY_TYPES: ReadonlySet<string> = new Set(['Repository', 'TreeRepository', 'MongoRepository']);
const INJECTOR = 'InjectEntityManagerOf';
const PERSISTENCE_CAPABILITIES: ReadonlySet<string> = new Set(['database', 'inbox', 'event-bus', 'queue', 'jobs', 'effects', 'saga', 'outbox', 'realtime', 'http-security']);

export const mayHoldEntityManager = (ask: Ask, rel: string): boolean => {
  const slot = ask.slotOf(rel);
  const base = rel.slice(rel.lastIndexOf('/') + 1);
  if (slot === 'be.domain') return base.endsWith('.service.ts');
  if (slot === 'be.projections') return base.endsWith('.projection.ts');
  if (slot === 'be.queues') return base.endsWith('.queue.ts');
  return Boolean(slot?.startsWith('be.platform')) && PERSISTENCE_CAPABILITIES.has(capabilityOf(ask, rel) ?? '');
};

/** An application handler: what it may be given is the handler rule's line (BE_CQRS_SHAPE), never a second one here. */
const judgedAsHandler = (ask: Ask, rel: string): boolean => ask.slotOf(rel) === 'be.feature.application' && rel.endsWith('.handler.ts');

/** The `typeorm` type of one of these names that a written type stands for. */
const typeormName = (origins: readonly Origin[], names: ReadonlySet<string>): string | null => origins.find(item => item.module === 'typeorm' && names.has(item.name))?.name ?? null;
const infraOf = (ask: Ask, rel: string, type: Written | undefined): string | null => typeormName(ask.origins(rel, type), INFRA_TYPES);

interface Site { readonly at: At; readonly kind: 'param' | 'property'; readonly decorators: readonly Decorator[]; readonly type: Written | undefined }

/** Every constructor parameter and class property: the places a provider is injected. */
const injectionSites = (classes: readonly Class[]): readonly Site[] => classes.flatMap(item => item.members.flatMap((member): Site[] => {
  if (member.form === 'constructor') return (member.parameters ?? []).map(parameter => ({ at: parameter.at, kind: 'param', decorators: parameter.decorators ?? [], type: parameter.type }));
  return member.form === 'property' && !member.abstract ? [{ at: member.at, kind: 'property', decorators: member.decorators ?? [], type: member.type }] : [];
}));

// -- the injector and the holders --------------------------------------------------------------------------------

/** The raw decorators of `@nestjs/typeorm`; where one stands, its own line speaks (BE_RAW_INJECT, or the repository line). */
const RAW_DECORATORS: ReadonlySet<string> = new Set(['InjectEntityManager', 'InjectDataSource', 'InjectRepository']);

/** Which database is not said; whether the name written is declared is BE_CONNECTION_DUPLICATE's. */
const judgeNamedManager = ({ ask, report }: Judging, rel: string, sites: readonly Site[]): void => {
  for (const site of sites) {
    if (site.kind !== 'param' || infraOf(ask, rel, site.type) !== 'EntityManager' || site.decorators.some(item => RAW_DECORATORS.has(item.name))) continue;
    const isNamed = site.decorators.some(item => {
      const first = item.args?.[0];
      return item.name === INJECTOR && item.args?.length === 1 && first?.is === 'literal' && typeof first.value === 'string';
    });
    if (!isNamed) report(UNNAMED, rel, site.at, `\`EntityManager\` is injected without \`InjectEntityManagerOf("<name>")\`. The type alone does not say WHICH database this is; only the injector with the name of a database as a string literal names one, and a lookalike names none. Inject it with \`InjectEntityManagerOf\` and the database this class reads.`);
  }
};

/** `T` of `Promise<T>`, else the type itself. */
const awaited = (type: Written | undefined): Written | undefined => (type?.is === 'name' && type.name === 'Promise' ? type.args?.[0] : type);

interface Exposed { readonly member: string; readonly type: string; readonly wrapper: string }

/** What a member hands out, as its types are written. */
const handedOut = (member: Member): readonly (Written | undefined)[] => {
  if (member.form === 'property') return member.type?.is === 'function' ? [member.type, member.type.result] : [member.type];
  return member.form === 'method' || member.form === 'getter' ? [member.type] : [];
};

/** The public member of a class of the app, or of a base of it, that hands out a connection. */
const exposedConnection = (ask: Ask, rel: string, written: Written | undefined): Exposed | null => {
  const origin = ask.origins(rel, written).find(item => item.file !== null && item.declarations.some(entry => entry.is === 'class'));
  const declaration = origin?.declarations.find(item => item.is === 'class');
  if (!origin || declaration?.is !== 'class' || origin.file === null) return null;
  const chain = [{ file: origin.file, item: declaration.class }, ...ask.bases(origin.file, declaration.class).flatMap(base => {
    const found = base.declarations.find(item => item.is === 'class');
    return found?.is === 'class' && base.file !== null ? [{ file: base.file, item: found.class }] : [];
  })];
  for (const { file, item } of chain) {
    for (const member of item.members) {
      const own = (member.form === 'constructor' ? member.parameters ?? [] : [])
        .filter(parameter => parameter.access === 'public' || (parameter.readonly && !parameter.access))
        .map(parameter => ({ name: parameter.name ?? '', types: [parameter.type] }));
      const listed = member.static || member.access === 'private' || member.access === 'protected' || member.name?.startsWith('#') ? [] : [{ name: member.name ?? '', types: handedOut(member) }];
      for (const { name, types } of [...own, ...listed]) {
        const type = types.map(entry => typeormName(ask.origins(file, awaited(entry)), CONNECTION_TYPES)).find(Boolean);
        if (type) return { member: name, type, wrapper: origin.name };
      }
    }
  }
  return null;
};

const judgeHolders = ({ ask, report }: Judging, rel: string, sites: readonly Site[], mayHold: boolean): void => {
  for (const site of sites) {
    if (!site.type) continue;
    const type = infraOf(ask, rel, site.type);
    if (!type) {
      const found = site.kind === 'param' && !mayHold ? exposedConnection(ask, rel, site.type) : null;
      if (found) report(UNNAMED, rel, site.at, `\`${found.wrapper}\` exposes a \`${found.type}\` through \`${found.member}\`, and this class receives it. A connection wrapper is not a service dependency: inject the shared EntityManager with its named injector and call it directly.`);
      continue;
    }
    if (site.kind === 'property') report(UNNAMED, rel, site.at, `\`${type}\` is injected as a class property. Property injection hides the dependency from the constructor and the app module. Receive the named-injector \`EntityManager\` as a constructor parameter.`);
    else if (type !== 'EntityManager' && !mayHold) report(UNNAMED, rel, site.at, `\`${type}\` is injected here. A \`DataSource\` or \`QueryRunner\` is built and held only by the platform database capability, the cli app and the test world in \`src/tests/world\`; specs take \`world.db.<connection>\`; everything else injects the shared \`EntityManager\` through its named injector and calls it directly.`);
  }
};

/** The connection a written value is: built with `new`, or a name whose written type or `new` says so. */
const connectionOfValue = (ask: Ask, rel: string, value: Value | undefined): string | null => {
  if (value?.is === 'new' && value.of.is === 'name') return typeormName([ask.origin(rel, value.of.name)].flatMap(item => item ?? []), CONNECTION_TYPES);
  if (value?.is !== 'name') return null;
  const found = ask.origin(rel, value.name);
  const item = found?.declarations.find(entry => entry.is === 'variable');
  if (item?.is !== 'variable' || !found?.file) return null;
  return typeormName(ask.origins(found.file, item.type), CONNECTION_TYPES) ?? (item.value?.is === 'new' ? connectionOfValue(ask, found.file, item.value) : null);
};

/** What a `useFactory` gives, as its result is written. */
const connectionOfFactory = (ask: Ask, rel: string, value: Value): string | null => {
  if (value.is === 'function') return typeormName(ask.origins(rel, awaited(value.result)), CONNECTION_TYPES) ?? connectionOfValue(ask, rel, value.gives);
  const found = value.is === 'name' ? ask.origin(rel, value.name) : null;
  const item = found?.declarations.find(entry => entry.is === 'function' || entry.is === 'variable');
  if (!found?.file || !item) return null;
  if (item.is === 'function') return typeormName(ask.origins(found.file, awaited(item.result)), CONNECTION_TYPES);
  return item.is === 'variable' && item.value?.is === 'function' ? connectionOfFactory(ask, found.file, item.value) : null;
};

const judgeConnectionDoors = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const reported = new Set<string>();
  walkTypes(skeleton, ({ type, at, site }) => {
    if (type.is !== 'name' && type.is !== 'import') return;
    const found = typeormName(ask.origins(rel, type), CONNECTION_TYPES);
    // an annotation that is itself the connection is the finding of the injection site
    if (!found || (site && infraOf(ask, rel, site)) || reported.has(`${at}\0${found}`)) return;
    reported.add(`${at}\0${found}`);
    report(UNNAMED, rel, at, `\`${found}\` is written here outside the platform database capability, the cli app and the test world. A wrapper service that returns, holds or hands out a connection is the same door as injecting it: the connection is opened and held only by \`platform/database\`, and everything else calls the shared EntityManager through its named injector.`);
  });
  walkValues(skeleton, ({ entry, object }) => {
    if (entry?.name !== 'provide' || !object) return;
    const bound = entryOf(object, 'useValue');
    const built = entryOf(object, 'useFactory');
    const found = (bound ? connectionOfValue(ask, rel, bound) : null) ?? (built ? connectionOfFactory(ask, rel, built) : null);
    if (found) report(UNNAMED, rel, entry.at, `This provider is bound to a \`${found}\`. A token that resolves to a connection object is a second door to the database: only \`platform/database\`, the cli app and the test world provide one.`);
  });
};

// -- repository classes and statement modules --------------------------------------------------------------------

/** The member of a class that takes or returns an `EntityManager`; a property is the injection site's line. */
const managerMember = (ask: Ask, rel: string, item: Class): Member | null => item.members.find((member) => {
  if (member.abstract || member.form === 'property' || member.form === 'call' || member.form === 'construct' || member.form === 'index') return false;
  return [...(member.parameters ?? []).map(parameter => parameter.type), member.type].some(type => infraOf(ask, rel, type) === 'EntityManager');
}) ?? null;

const judgeWrappers = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  if (mayHoldEntityManager(ask, rel) || judgedAsHandler(ask, rel) || inCli(ask, rel) || inTestWorld(ask, rel) || ask.slotOf(rel)?.startsWith('be.tests.')) return;
  for (const item of allClasses(skeleton)) {
    const found = managerMember(ask, rel, item);
    if (!found) continue;
    const member = found.form === 'constructor' ? 'constructor' : found.name ?? 'a member';
    report(UNNAMED, rel, item.at, `\`${item.name ?? 'this class'}\` takes or holds an \`EntityManager\` in \`${member}\` but is not a domain service or a platform persistence capability. A class wrapping the manager per entity is a repository whatever it is called: it hides which connection and transaction a call runs in and cannot be unit-tested with a token double. Move the queries into the domain service that owns the use, and call the injected EntityManager directly.`);
  }
  const check = (name: string, at: At, parameters: readonly Parameter[]): void => {
    if (infraOf(ask, rel, parameters[0]?.type) !== 'EntityManager') return;
    report(UNNAMED, rel, at, `\`${name}\` is exported and takes an \`EntityManager\` as its first parameter: a statement module is a repository without a class. Use the entity manager in the domain service that owns the table, or call its database function through \`callDbFunction\`; only \`platform/database\`, the cli (\`apps/cli\`, \`src/features/cli\`) and \`src/tests\` take a manager in a free function.`);
  };
  for (const item of skeleton.declarations) {
    if (item.exported !== 'named') continue;
    if (item.is === 'function') check(item.name, item.at, item.parameters);
    if (item.is === 'variable' && item.of === undefined && item.value?.is === 'function') check(item.name, item.at, item.value.parameters);
  }
};

// -- repositories and tables -------------------------------------------------------------------------------------

const REPOSITORY_MESSAGE = 'Inject the shared EntityManager with the named injector and call it directly. A repository is bound to ONE entity, so it cannot carry a transaction into a second table - and a use case that grows a second write then has to be rewritten rather than extended.';

const judgeRepositories = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const isInjected = (item: Member | Parameter): boolean => Boolean(decoratorNamed(item.decorators, 'InjectRepository'));
  // a repository type written where `@InjectRepository` stands is that decorator's finding
  const carried = new Set<At>(allClasses(skeleton).flatMap(item => item.members).flatMap(member => [
    ...(isInjected(member) ? [member.at, ...(member.parameters ?? []).map(parameter => parameter.at)] : []),
    ...(member.parameters ?? []).filter(isInjected).map(parameter => parameter.at),
  ]));
  for (const { decorator } of decoratorsIn(skeleton)) if (decorator.args && decorator.name === 'InjectRepository') report(UNNAMED, rel, decorator.at, REPOSITORY_MESSAGE);
  walkTypes(skeleton, ({ type, at }) => {
    if ((type.is === 'name' || type.is === 'import') && !carried.has(at) && typeormName(ask.origins(rel, type), REPOSITORY_TYPES)) report(UNNAMED, rel, at, REPOSITORY_MESSAGE);
  });
  walkValues(skeleton, ({ value }) => {
    if (value.is !== 'call' || value.of.is !== 'name' || !value.of.name.endsWith('.forFeature')) return;
    const found = ask.origin(rel, value.of.name.slice(0, -'.forFeature'.length));
    if (found?.name === 'TypeOrmModule' && found.module === '@nestjs/typeorm') report(UNNAMED, rel, value.at, '`TypeOrmModule.forFeature(...)` registers repositories, and this back end has none. Register the entities once on the connection in the platform database capability and call the shared EntityManager.');
  });
};

const isText = (value: Value | undefined): boolean => (value?.is === 'literal' && typeof value.value === 'string') || (value?.is === 'other' && value.syntax === 'TemplateExpression');

const judgeTableName = ({ report }: Judging, { rel, skeleton }: TreeFile): void => {
  for (const { decorator } of decoratorsIn(skeleton)) {
    if (decorator.name !== 'Entity' || !decorator.args) continue;
    if (decorator.args.some(argument => isText(argument) || isText(entryOf(argument, 'name')))) continue;
    report('BE_SCHEMA_OWNER', rel, decorator.at, '`@Entity()` here lets the ORM infer the table name from the class name, so renaming the class renames the table - which `synchronize` performs as a DROP and CREATE rather than a migration. A class rename is a refactor; a dropped table is an outage. Name the table.');
  }
};

// -- the shared columns ------------------------------------------------------------------------------------------

const TIMESTAMPS: Readonly<Record<string, string>> = { created_at: 'createdAt', updated_at: 'updatedAt' };
const MANAGED: Readonly<Record<string, string>> = { CreateDateColumn: 'created_at', UpdateDateColumn: 'updated_at' };
const SHARED_BASES: ReadonlySet<string> = new Set(['AbstractEntity', 'UuidAbstractEntity']);
const DATABASE_MODULE = '@modules/platform/database';

/** A written key of an options object and, when it is a text or `false`, its value. */
const optionOf = (options: Value | undefined, key: string): { present: boolean; value?: unknown } => {
  const found = entryOf(options, key);
  if (found === undefined) return { present: false };
  return found.is === 'literal' && (typeof found.value === 'string' || found.value === false) ? { present: true, value: found.value } : { present: true };
};

const columnDecorator = (member: { readonly decorators?: readonly Decorator[] }, names: ReadonlySet<string>): Decorator | undefined => member.decorators?.find(item => names.has(item.name));
const optionsOf = (decorator: Decorator): Value | undefined => decorator.args?.find(item => item.is === 'object');

/** The column a decorator maps: its literal `name`, else the column the property `createdAt` / `updatedAt` stands for. */
const columnOf = (member: Member, options: Value | undefined): unknown => {
  const named = optionOf(options, 'name');
  if (named.present) return named.value;
  return Object.keys(TIMESTAMPS).find(column => TIMESTAMPS[column] === member.name);
};

/** The shared timestamp column a property maps through a database-set decorator. */
const timestampOf = (member: Member): string | undefined => {
  const managed = columnDecorator(member, new Set(Object.keys(MANAGED)));
  if (managed) {
    const column = columnOf(member, optionsOf(managed));
    return typeof column === 'string' && column === MANAGED[managed.name] ? column : undefined;
  }
  const plain = columnDecorator(member, new Set(['Column']));
  if (!plain) return undefined;
  const options = optionsOf(plain);
  const column = columnOf(member, options);
  if (typeof column !== 'string' || TIMESTAMPS[column] === undefined) return undefined;
  const isDatabaseSet = optionOf(options, 'insert').value === false || optionOf(options, 'update').value === false || optionOf(options, 'default').present;
  return isDatabaseSet ? column : undefined;
};

const isGeneratedUuid = (member: Member): boolean => {
  const generated = columnDecorator(member, new Set(['PrimaryGeneratedColumn']));
  if (!generated) return false;
  const [first, second] = generated.args ?? [];
  const strategy = first?.is === 'literal' && typeof first.value === 'string' ? first.value : optionOf(first, 'type').value;
  const name = optionOf(second?.is === 'object' ? second : first, 'name');
  return strategy === 'uuid' && (!name.present || name.value === 'id');
};

/**
 * A table that has only one of the two shared time columns, set by the database: the entity extends no shared base and maps that one
 * column, alone, with `@Column({ ..., insert: false, update: false })`.
 */
const mapsLoneTimestamp = (item: Class, properties: readonly Member[]): boolean => {
  const base = item.extends?.value;
  const inherits = base?.is === 'name' && SHARED_BASES.has(base.name);
  const mapped = properties.flatMap(member => {
    const decorator = columnDecorator(member, new Set(['Column', ...Object.keys(MANAGED)]));
    if (!decorator) return [];
    const options = optionsOf(decorator);
    const column = columnOf(member, options);
    return typeof column === 'string' && TIMESTAMPS[column] !== undefined ? [{ name: decorator.name, options }] : [];
  });
  const [only] = mapped;
  return !inherits && mapped.length === 1 && only !== undefined && only.name === 'Column' && !optionOf(only.options, 'default').present
    && optionOf(only.options, 'insert').value === false && optionOf(only.options, 'update').value === false;
};

const judgeSharedColumns = ({ report }: Judging, { rel, skeleton }: TreeFile): void => {
  if (/(?:^|\/)platform\/database\/abstract\.entity\.ts$/u.test(rel)) return;
  for (const item of allClasses(skeleton)) {
    if (!columnDecorator(item, new Set(['Entity']))) continue;
    const entity = item.name ?? 'the entity';
    const properties = item.members.filter(member => member.form === 'property');
    const timestamps = mapsLoneTimestamp(item, properties) ? [] : properties.flatMap(member => {
      const column = timestampOf(member);
      return column === undefined ? [] : [{ member, column }];
    });
    const keys = new Set(timestamps.map(found => found.column)).size === Object.keys(TIMESTAMPS).length ? properties.filter(isGeneratedUuid) : [];
    const base = keys.length > 0 ? 'UuidAbstractEntity' : 'AbstractEntity';
    for (const { member, column } of timestamps) report('BE_ENTITY_EXTENDS_BASE', rel, member.at, `\`${entity}\` maps \`${column}\` itself. Columns every table shares are inherited, never repeated (contexts/code/data.md): extend \`${base}\` imported from \`${DATABASE_MODULE}\` and drop this property. A table whose timestamps the application sets, or that lacks one of them, extends nothing and maps its own with a plain \`@Column\`; one that has only one of them, set by the database, maps it with \`@Column({ ..., insert: false, update: false })\`.`);
    for (const member of keys) report('BE_ENTITY_EXTENDS_BASE', rel, member.at, `\`${entity}\` maps the generated uuid \`id\` beside \`created_at\` and \`updated_at\` itself. Columns every table shares are inherited, never repeated (contexts/code/data.md): extend \`UuidAbstractEntity\` imported from \`${DATABASE_MODULE}\` and drop the three properties.`);
  }
};

export const BE_CORE_DATA_RULES: readonly TreeRule[] = [{
  codes: [UNNAMED, 'BE_ENTITY_EXTENDS_BASE', 'BE_SCHEMA_OWNER'], sides: ['be'],
  judge(judging) {
    const { ask, tree } = judging;
    for (const file of judgedFiles(tree)) {
      const { rel, skeleton } = file;
      const sites = injectionSites(allClasses(skeleton));
      judgeNamedManager(judging, rel, sites);
      const mayHold = inPlatform(ask, rel, 'database') || inCli(ask, rel) || inTestWorld(ask, rel);
      judgeHolders(judging, rel, sites, mayHold);
      if (!mayHold) judgeConnectionDoors(judging, file);
      judgeRepositories(judging, file);
      judgeTableName(judging, file);
      judgeSharedColumns(judging, file);
      judgeWrappers(judging, file);
    }
  },
}];
