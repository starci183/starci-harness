// be-compose-contexts.mts - a database of hfs.json is a bounded context: a capability belongs to the one its entity lists are
// registered on (BE_SCHEMA_OWNER), an app composes its own contexts only (BE_CONTEXT_OWNER), and contexts meet by events alone
// (BE_CONTEXT_COUPLING).
import path from 'node:path';
import { treeOf } from '../../../../architecture/required-files.mjs';
import { engineKind, isEngineCapability } from '../../../../database/engine-owned.mjs';
import { byCodeUnit } from '../../../../../lib/list.mjs';
import { classesIn, lastName, type Origin } from '../../../ask.mjs';
import { pascal } from '../../../mold.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import { atOf, type At, type Class, type Value } from '../../../skeleton.mjs';
import { compositionOf, declaredAt, decoratorFrom, entryNamed, heldBy, rootModuleOf, stringOf, walkFile, walkValue } from './be-compose-shared.mjs';

const PERSISTENCE = 'be.persistence';
const ENTITIES = 'entities';
const MIGRATIONS = 'migrations';
const ENTITY_LIST = 'src/modules/platform/database/entities.ts';
const DATABASE_LIST = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_ENTITIES$/u;
const SQL_MIGRATION = 'write the change as the SQL file db/migrations/<connection>/<stamp>_<name>.sql of the database the table is on, and delete this file.';

const camel = (name: string): string => { const text = pascal(name); return text.charAt(0).toLowerCase() + text.slice(1); };

interface Site { readonly rel: string; readonly at: At }
interface Literal extends Site { readonly connection: string | null }
interface Capability { readonly name: string; readonly connections: Map<string, Site> }

const databasesOf = ({ tree }: Judging) => tree.config.hfs.repo.databases ?? [];
const isPerConnection = ({ tree }: Judging, root: string, name: string): boolean => root.split('/').includes('platform') && (tree.config.hfs.slot(PERSISTENCE)?.perConnection ?? []).includes(name);

/** The persistence root, the capability and the folder below persistence/ of a file of slot be.persistence. */
const persistenceOf = ({ ask }: Judging, rel: string): { root: string; capability: string; folder: string; below: string } | null => {
  const found = ask.classify(rel);
  if (found.slot !== PERSISTENCE || found.root === undefined) return null;
  const below = rel.slice(found.root.length + 1).split('/');
  return { root: found.root, capability: path.posix.basename(path.posix.dirname(found.root)), folder: below.length > 1 ? below[0] ?? '' : '', below: below.join('/') };
};

/** The `<c>Entities` arrays of `persistence/entities/index.ts` that a value lists, through constants and arrays of the app. */
const listsIn = (judging: Judging, rel: string, value: Value | undefined, out: { key: string; name: string }[], depth: number): void => {
  if (!value || depth > 6) return;
  if (value.is === 'array') {
    for (const item of value.items) listsIn(judging, rel, item.is === 'spread' ? item.of : item, out, depth + 1);
    return;
  }
  if (value.is !== 'name') return;
  const found = declaredAt(judging, rel, value);
  const variable = found?.declarations.find(item => item.is === 'variable');
  if (!found?.file || variable?.is !== 'variable') return;
  const owner = persistenceOf(judging, found.file);
  if (owner?.below === 'entities/index.ts' && variable.name === `${camel(owner.capability)}Entities`) out.push({ key: path.posix.dirname(owner.root), name: owner.capability });
  else listsIn(judging, found.file, variable.value, out, depth + 1);
};

/** The database name a connection literal writes: its `name`, or that of what it spreads. */
const nameOfLiteral = (judging: Judging, rel: string, value: Value, depth: number): string | null => {
  if (value.is !== 'object' || depth > 5) return null;
  const own = entryNamed(value, 'name');
  if (own) return stringOf(judging, rel, own.value);
  for (const spread of value.spreads ?? []) {
    const found = declaredAt(judging, rel, spread);
    const held = heldBy(found);
    const name = held && found?.file ? nameOfLiteral(judging, found.file, held, depth + 1) : null;
    if (name !== null) return name;
  }
  return null;
};

/** `entities: CORE_ENTITIES` is the database whose prefix is `CORE`. */
const databaseOfList = (judging: Judging, entities: Value): string | null => {
  const prefix = entities.is === 'name' ? /^([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*)_ENTITIES$/u.exec(lastName(entities.name))?.[1] : undefined;
  return prefix === undefined ? null : databasesOf(judging).find(item => item.prefix === prefix)?.name ?? null;
};

interface Registrations {
  /** Capability root to its name and the first site of each database it is registered on. */
  readonly registered: ReadonlyMap<string, Capability>;
  readonly all: readonly Literal[];
}

const registrationsOf = (judging: Judging): Registrations => {
  const registered = new Map<string, Capability>();
  const all: Literal[] = [];
  for (const { rel, skeleton } of judging.tree.files.values()) {
    walkFile(skeleton, (value) => {
      const entities = entryNamed(value, ENTITIES)?.value;
      if (!entities) return;
      const lists: { key: string; name: string }[] = [];
      listsIn(judging, rel, entities, lists, 0);
      if (lists.length === 0) return;
      const connection = nameOfLiteral(judging, rel, value, 0) ?? databaseOfList(judging, entities);
      all.push({ rel, at: value.at, connection });
      if (connection === null) return;
      for (const { key, name } of new Map(lists.map(item => [item.key, item])).values()) {
        const capability = registered.get(key) ?? { name, connections: new Map<string, Site>() };
        registered.set(key, capability);
        if (!capability.connections.has(connection)) capability.connections.set(connection, { rel, at: value.at });
      }
    });
  }
  return { registered, all };
};

/** The database of each capability that is registered on exactly one, and of each file of a domain or projection capability. */
const contextsOf = (judging: Judging, { registered }: Registrations) => {
  const declared = new Set(databasesOf(judging).map(item => item.name));
  const byRoot = new Map<string, string>();
  for (const [root, { name, connections }] of registered) {
    if (isPerConnection(judging, root, name)) continue;
    const [only, ...more] = [...connections.keys()].filter(item => declared.has(item));
    if (only !== undefined && more.length === 0) byRoot.set(root, only);
  }
  return {
    ofCapability: (root: string): string | null => byRoot.get(root) ?? null,
    ofFile: (file: TreeFile | undefined): string | null => (file?.owner && (file.tier === 'domain' || file.tier === 'projections') ? byRoot.get(file.owner.root) ?? null : null),
  };
};

const inFolder = (rel: string, folder: string): boolean => rel.split('/').slice(0, -1).includes(folder);

/** Whether the file declares an `@Entity`, whose own line says where it lives. */
const declaresEntity = (judging: Judging, rel: string): boolean => judging.tree.files.get(rel)?.skeleton.declarations
  .some(item => item.is === 'class' && decoratorFrom(judging, rel, item.class.decorators, 'Entity', 'typeorm')) === true;

const judgeFolders = (judging: Judging): void => {
  const { tree, ask, report } = judging;
  for (const rel of [...treeOf(tree.config.root).files].sort(byCodeUnit)) {
    const { slot, status } = ask.classify(rel);
    if (status === 'no-slot' || !slot?.startsWith('be.')) continue;
    if (inFolder(rel, MIGRATIONS)) report('BE_SCHEMA_OWNER', rel, atOf(1, 1), `${rel} sits in a migrations/ folder of the back end, but the schema changes by SQL files alone: ${SQL_MIGRATION}`);
    else if (slot !== PERSISTENCE && inFolder(rel, ENTITIES) && !declaresEntity(judging, rel)) report('BE_SCHEMA_OWNER', rel, atOf(1, 1), `${rel} sits in an entities/ folder outside the persistence of a capability; entities live only in src/modules/{domain,platform}/<capability>/persistence/entities/ of the capability that owns the table.`);
  }
};

/** A projection owns its own table, in a `<name>.projection-entity.ts`. */
const judgeEntity = (judging: Judging, rel: string, item: Class, at: At, found: Map<string, string>): void => {
  const persistence = persistenceOf(judging, rel);
  if (judging.ask.slotOf(rel) === 'be.projections' && rel.endsWith('.projection-entity.ts')) found.set(path.posix.dirname(rel), path.posix.basename(path.posix.dirname(rel)));
  else if (persistence?.folder !== ENTITIES) judging.report('BE_SCHEMA_OWNER', rel, at, `Entity ${item.name ?? ''} is declared outside persistence/entities/ of a domain or platform capability; an entity lives with the capability that owns its table, in src/modules/{domain,platform}/<capability>/persistence/entities/<table>.entity.ts.`);
  else found.set(path.posix.dirname(persistence.root), persistence.capability);
};

const isMigration = (judging: Judging, rel: string, item: Class): boolean => [
  ...(item.implements ?? []).flatMap(type => judging.ask.origins(rel, type)),
  ...(item.extends ? [declaredAt(judging, rel, item.extends.value)] : []),
].some(origin => origin?.module === 'typeorm' && origin.name === 'MigrationInterface');

/** The table an `@Entity` names, as a string or as `name` of its options. */
const tableOf = (value: Value | undefined): string | null => {
  const named = value?.is === 'object' ? entryNamed(value, 'name')?.value : value;
  return named?.is === 'literal' && typeof named.value === 'string' ? named.value : null;
};

/** The entities of the app; of each capability that has some, its name; of each table, the capability that maps it first. */
const judgeDeclarations = (judging: Judging): { found: Map<string, string>; tables: Map<string, { table: string; owner: string; rel: string }> } => {
  const found = new Map<string, string>();
  const tables = new Map<string, { table: string; owner: string; rel: string }>();
  for (const { rel, skeleton, owner } of judging.tree.files.values()) {
    for (const declaration of skeleton.declarations) {
      if (declaration.is !== 'class' || declaration.class.name === null) continue;
      const item = declaration.class;
      const entity = decoratorFrom(judging, rel, item.decorators, 'Entity', 'typeorm');
      if (entity) {
        judgeEntity(judging, rel, item, declaration.at, found);
        const table = tableOf(entity.args?.[0]);
        if (table !== null && owner && rel.endsWith('.entity.ts') && judging.ask.slotOf(rel) === PERSISTENCE && !tables.has(table.toLowerCase())) tables.set(table.toLowerCase(), { table, owner: owner.root, rel });
      }
      if (isMigration(judging, rel, item) && !inFolder(rel, MIGRATIONS)) judging.report('BE_SCHEMA_OWNER', rel, declaration.at, `${item.name ?? ''} is a TypeORM migration class, but the schema changes by SQL files alone: ${SQL_MIGRATION}`);
    }
  }
  return { found, tables };
};

const judgeSites = (judging: Judging, { registered }: Registrations): void => {
  const connections = new Set(databasesOf(judging).map(item => item.name));
  for (const [key, { name, connections: sites }] of registered) {
    for (const [connection, site] of sites) {
      if (!connections.has(connection)) judging.report('BE_SCHEMA_OWNER', site.rel, site.at, `The ${name} capability is registered on database "${connection}", which hfs.json databases does not declare (declared: ${[...connections].sort(byCodeUnit).join(', ') || 'none'}); the tables of a capability live on one declared database.`);
    }
    if (sites.size <= 1 || isPerConnection(judging, key, name)) continue;
    const all = [...sites.keys()].sort(byCodeUnit).join(' and ');
    for (const [, site] of [...sites].slice(1)) judging.report('BE_SCHEMA_OWNER', site.rel, site.at, `The ${name} capability's entities are registered on databases ${all}; a capability's tables live on exactly one database, so list its entities in one <NAME>_ENTITIES across every app.`);
  }
};

/** Every name the `<NAME>_ENTITIES` lists of the database capability are written with. */
const listedNames = ({ tree }: Judging): ReadonlySet<string> => {
  const names = new Set<string>();
  for (const item of tree.files.get(ENTITY_LIST)?.skeleton.declarations ?? []) {
    if (item.is !== 'variable' || !DATABASE_LIST.test(item.name) || !item.value) continue;
    walkValue(item.value, (inner) => { if (inner.is === 'name') for (const part of inner.name.split('.')) names.add(part); });
  }
  return names;
};

const judgeEntityList = (judging: Judging, key: string, name: string, listed: ReadonlySet<string>): void => {
  const wanted = `${camel(name)}Entities`;
  const listFile = `${key}/persistence/entities/index.ts`;
  const declared = judging.tree.files.get(listFile)?.skeleton.declarations.some(item => item.is === 'variable' && item.name === wanted);
  if (!declared) judging.report('BE_SCHEMA_OWNER', listFile, atOf(1, 1), `${listFile} must export ${wanted}, the entities of the ${name} capability, the one file that lists them.`);
  if (!listed.has(wanted)) judging.report('BE_SCHEMA_OWNER', ENTITY_LIST, atOf(1, 1), `The ${name} capability has entities but ${ENTITY_LIST} does not name ${wanted} in the <NAME>_ENTITIES list of its database (CORE_ENTITIES for the database core); list it there by name, the list the app composition registers on that connection.`);
};

/** The index of a capability exports `<c>Entities`, the only name that comes from persistence/. */
const judgeIndex = (judging: Judging, root: string, name: string): void => {
  const rel = `${root}/index.ts`;
  const index = judging.tree.files.get(rel)?.skeleton;
  if (!index) return;
  const wanted = `${camel(name)}Entities`;
  for (const use of index.uses) {
    if (use.form !== 'export') continue;
    const inPersistence = use.specifier.startsWith('.') && path.posix.join(root, use.specifier).split('/').includes('persistence');
    for (const binding of use.names ?? []) {
      if (binding.name === '*') continue;
      if (inPersistence && binding.as !== wanted) judging.report('BE_SCHEMA_OWNER', rel, binding.at, `${binding.as} is exported from persistence/; the persistence of a capability is exposed only as ${wanted}.`);
    }
  }
  if (!judging.tree.names.exportsOf(rel).includes(wanted)) judging.report('BE_SCHEMA_OWNER', rel, index.start, `${rel} must export ${wanted}, the entities of the capability; platform/database lists them per connection.`);
};

const judgeEngineOwned = (judging: Judging, tables: ReadonlyMap<string, { table: string; owner: string; rel: string }>): void => {
  const engine = judging.tree.config.hfs.repo.engineOwned;
  if (!engine) return;
  for (const { table, owner, rel } of tables.values()) {
    const kind = engineKind(engine, table);
    if (kind && !isEngineCapability(engine, owner)) judging.report('BE_SCHEMA_OWNER', rel, atOf(1, 1), `${rel} maps ${kind} ${table}, which the ${engine.capability} capability owns (hfs.json sides.be.engineOwned); only that capability maps the engine-owned objects.`);
  }
};

/** An `EntitySchema` is an entity written as a value; a feature owns none. */
const judgeSchemaValues = ({ tree, ask, report }: Judging): void => {
  for (const { rel, tier, skeleton } of tree.files.values()) {
    if (tier !== 'feature') continue;
    walkFile(skeleton, (value) => {
      if (value.is !== 'new' || value.of.is !== 'name') return;
      const found = ask.origin(rel, value.of.name);
      if (found?.name === 'EntitySchema' && found.module === 'typeorm') report('BE_SCHEMA_OWNER', rel, value.of.at, 'TypeORM `EntitySchema` cannot be owned by a feature; place the schema under its persistence capability.');
    });
  }
};

const SCHEMA_OWNER: TreeRule = {
  codes: ['BE_SCHEMA_OWNER'], sides: ['be'],
  judge(judging) {
    judgeFolders(judging);
    judgeSchemaValues(judging);
    const { found, tables } = judgeDeclarations(judging);
    judgeSites(judging, registrationsOf(judging));
    const listed = found.size > 0 ? listedNames(judging) : new Set<string>();
    for (const [root, name] of found) judgeEntityList(judging, root, name, listed);
    for (const [root, name] of found) judgeIndex(judging, root, name);
    judgeEngineOwned(judging, tables);
  },
};

interface Composed extends Site { readonly connection: string }
interface Passed { readonly items: Composed[]; readonly whole: boolean }

/** The declared databases the composition of an app passes to the registration of platform/database; `whole` is false when an argument could not be read. */
const passedBy = (judging: Judging, app: string): Passed => {
  const declared = new Set(databasesOf(judging).map(item => item.name));
  const items: Composed[] = [];
  let whole = true;
  for (const rel of compositionOf(judging, app)) {
    const file = judging.tree.files.get(rel);
    if (!file) continue;
    walkFile(file.skeleton, (value) => {
      if (!isDatabaseRegistration(judging, rel, value)) return;
      for (const argument of value.is === 'call' ? value.args : []) {
        walkValue(argument, (inner) => {
          if (inner.is === 'spread' || inner.is === 'other' || inner.is === 'call' || (inner.is === 'object' && inner.spreads)) whole = false;
          if (inner.is !== 'literal' && inner.is !== 'name') return;
          const connection = stringOf(judging, rel, inner);
          if (connection !== null && declared.has(connection)) items.push({ connection, rel, at: inner.at });
        });
      }
    });
  }
  return { items, whole };
};

/** A call `X.register(…)` of the module of platform/database. */
const isDatabaseRegistration = (judging: Judging, rel: string, value: Value): boolean => {
  if (value.is !== 'call' || value.of.is !== 'name' || !value.of.name.endsWith('.register')) return false;
  const found: Origin | null = judging.ask.origin(rel, value.of.name.slice(0, -'.register'.length));
  return found?.file !== null && found?.file !== undefined && judging.ask.tierOf(found.file) === 'platform' && path.posix.basename(judging.ask.ownerOf(found.file) ?? '') === 'database';
};

const SERVICE_KINDS: ReadonlySet<string> = new Set(['api', 'worker', 'server']);
const RUNNER_KINDS: ReadonlySet<string> = new Set(['migrate', 'cli']);
const AUTH_GUARDS: ReadonlySet<string> = new Set(['AuthGuard', 'CredentialGuard']);

const appOf = ({ ask }: Judging, rel: string): string | null => {
  const { slot, bindings } = ask.classify(rel);
  return slot?.startsWith('be.app.') ? bindings?.['app'] ?? null : null;
};

const CONTEXT_OWNER: TreeRule = {
  codes: ['BE_CONTEXT_OWNER'], sides: ['be'],
  judge(judging) {
    const { tree, report } = judging;
    const registrations = registrationsOf(judging);
    const context = contextsOf(judging, registrations);
    const apps = tree.config.hfs.repo.apps;
    const owners = new Map(databasesOf(judging).map(item => [item.name, item.apps]));
    const held = new Set([...registrations.registered.values()].flatMap(item => [...item.connections.keys()]));
    const seen = new Set<string>();
    const once = (key: string, rel: string, at: At, message: string): void => {
      if (!seen.has(key)) { seen.add(key); report('BE_CONTEXT_OWNER', rel, at, message); }
    };
    for (const app of apps) {
      const { items, whole } = passedBy(judging, app.name);
      let isUnresolved = !whole;
      for (const site of registrations.all) {
        if (appOf(judging, site.rel) !== app.name) continue;
        if (site.connection === null) isUnresolved = true;
        else items.push({ connection: site.connection, rel: site.rel, at: site.at });
      }
      if (SERVICE_KINDS.has(app.kind)) {
        for (const { connection, rel, at } of items) {
          const owner = owners.get(connection);
          if (owner && !owner.includes(app.name)) once(`${app.name}|${connection}`, rel, at, `App ${app.name} composes database ${connection}, the context of ${owner.join(', ')} (hfs.json databases.${connection}.apps); an app composes only the contexts it is listed in. Reach that context through the API or the events of ${owner.join(', ')}.`);
        }
      } else if (RUNNER_KINDS.has(app.kind) && !isUnresolved && items.length > 0) {
        const root = tree.files.get(rootModuleOf(app.name));
        const present = new Set(items.map(item => item.connection));
        for (const connection of owners.keys()) {
          if (root && !present.has(connection) && held.has(connection)) once(`${app.name}|missing|${connection}`, root.rel, root.skeleton.start, `The ${app.kind} app ${app.name} does not compose database ${connection}; migrations run only through it, once per database, so it registers every declared database that holds tables.`);
        }
      }
    }
    const kinds = new Map(apps.map(item => [item.name, item.kind]));
    for (const link of tree.links) {
      const app = appOf(judging, link.from);
      if (!app || !SERVICE_KINDS.has(kinds.get(app) ?? '')) continue;
      const target = tree.files.get(link.to);
      const of = context.ofFile(target);
      const owner = of === null ? undefined : owners.get(of);
      if (!of || !owner || owner.includes(app)) continue;
      const names = link.use?.form === 'import' ? link.use.names ?? [] : [];
      if (target?.owner?.root === 'src/modules/domain/identity' && names.length > 0 && names.every(item => AUTH_GUARDS.has(item.name))) continue;
      once(`${link.from}|${link.to}`, link.from, link.at, `App ${app} imports ${target?.owner?.root ?? ''}, a capability of context ${of} of ${owner.join(', ')}; an app composes only the contexts it is listed in, so use the API or the events of ${owner.join(', ')} instead.`);
    }
  },
};

const RELATIONS: ReadonlySet<string> = new Set(['OneToOne', 'OneToMany', 'ManyToOne', 'ManyToMany']);

const CONTEXT_COUPLING: TreeRule = {
  codes: ['BE_CONTEXT_COUPLING'], sides: ['be'],
  judge(judging) {
    const { tree, ask, report } = judging;
    const context = contextsOf(judging, registrationsOf(judging));
    const covered = new Set<string>();
    for (const { rel, skeleton, slot, owner } of tree.files.values()) {
      const own = slot === PERSISTENCE && owner && rel.endsWith('.entity.ts') ? context.ofCapability(owner.root) : null;
      if (!own) continue;
      for (const item of classesIn(skeleton)) {
        for (const decorator of [...(item.decorators ?? []), ...item.members.flatMap(member => member.decorators ?? [])]) {
          const relation = ask.origin(rel, decorator.name);
          const argument = decorator.args?.[0];
          if (relation?.module !== 'typeorm' || !RELATIONS.has(relation.name) || argument?.is !== 'function' || argument.gives?.is !== 'name') continue;
          const home = declaredAt(judging, rel, argument.gives)?.file;
          const root = home ? tree.files.get(home)?.owner?.root : undefined;
          const target = root === undefined ? null : context.ofCapability(root);
          if (!target || target === own) continue;
          covered.add(`${rel}|${root ?? ''}`);
          report('BE_CONTEXT_COUPLING', rel, decorator.at, `A ${relation.name} relation in ${owner?.root ?? ''} (context ${own}) targets an entity of ${root ?? ''} (context ${target}); a relation never crosses a context. Keep the other context's id as a plain column and fill a local copy or a projection from its events.`);
        }
      }
    }
    for (const link of tree.links) {
      const from = tree.files.get(link.from);
      const to = tree.files.get(link.to);
      if (!from?.owner || !to?.owner || from.owner.root === to.owner.root || covered.has(`${link.from}|${to.owner.root}`)) continue;
      const own = context.ofFile(from);
      const target = context.ofFile(to);
      if (own && target && own !== target) report('BE_CONTEXT_COUPLING', link.from, link.at, `${from.owner.root} (context ${own}) imports ${to.owner.root} (context ${target}); a context never imports another context's entities, services or SQL. Keep a local copy fed by its events, or read a projection.`);
    }
  },
};

export const COMPOSE_CONTEXT_RULES: readonly TreeRule[] = [SCHEMA_OWNER, CONTEXT_OWNER, CONTEXT_COUPLING];
