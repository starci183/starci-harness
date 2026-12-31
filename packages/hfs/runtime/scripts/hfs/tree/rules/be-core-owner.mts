// be-core-owner.mts - who may import a raw infrastructure library (`BE_INFRA_OWNER`) or a sibling service app (`BE_SERVICE_ISOLATION`), hold persistence in a
// class or a function of its own (`BE_UNNAMED_DATA_ACCESS`), or carry the name of a test double in production source (`BE_SOURCE_FORM`).
import path from 'node:path';
import type { Ask } from '../ask.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import type { TreeFile } from '../side-tree.mjs';
import type { At, Class, Member, Parameter, Written } from '../skeleton.mjs';
import { mayHoldEntityManager } from './be-core-data.mjs';
import { aliasTarget, allClasses, inCli, inTestWorld, isRelative, isSpecPath, judgedFiles, resolveRelative } from './be-core-shared.mjs';

const SLOT_OWNER = 'slot:';

// -- the owners of infrastructure libraries ----------------------------------------------------------------------

/** The longest key of the table a specifier is, or is a subpath of; a `node:` builtin also by its bare name. */
const keyOf = (table: Readonly<Record<string, readonly string[]>>, specifier: string): string | null => {
  const variants = [specifier, specifier.startsWith('node:') ? specifier.slice(5) : `node:${specifier}`];
  const keys = variants.flatMap(variant => Object.keys(table).filter(key => variant === key || variant.startsWith(`${key}/`)));
  return keys.reduce<string | null>((best, key) => (best === null || key.length > best.length ? key : best), null);
};

const judgeImports = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const table = (ask.params as unknown as { infraOwners: Readonly<Record<string, readonly string[]>> }).infraOwners;
  const root = ask.ownerOf(rel);
  const here = root === null ? null : root.split('/').slice(-2).join('/');
  const isWorld = inTestWorld(ask, rel);
  for (const use of skeleton.uses) {
    const key = use.form === 'import-type' ? null : keyOf(table, use.specifier);
    const owners = key !== null && Object.hasOwn(table, key) ? table[key] : undefined;
    if (!owners) continue;
    const isOwned = owners.some(owner => (owner.startsWith(SLOT_OWNER) ? ask.slotOf(rel) === owner.slice(SLOT_OWNER.length) : owner === here));
    if (isOwned || (isWorld && owners.length > 0 && !owners.includes('platform/logging'))) continue;
    const name = use.specifier;
    if (owners.length === 0) report('BE_INFRA_OWNER', rel, use.at, `\`${name}\` is not used in a back end: its job belongs to another owner's port (config through the typed \`<c>.config.ts\`, events through \`eventBus.publish(event, tx)\` of \`platform/event-bus\`, schedules and background jobs through a queue's BullMQ job scheduler of \`platform/queue\`, a model call through the LangChain client of \`integrations/ai\` and the ai-router gateway, an agent loop in the agent runtime). Remove it.`);
    else {
      const labels = owners.map(owner => (owner.startsWith(SLOT_OWNER) ? `the \`${owner.slice(SLOT_OWNER.length)}\` slot` : `\`${owner}\``)).join(', ');
      report('BE_INFRA_OWNER', rel, use.at, `\`${name}\` is owned by ${labels}. Use that capability's port (injected with its \`Inject*()\` decorator) instead of the raw library, or move this code into the owner.`);
    }
  }
};

// -- service apps ------------------------------------------------------------------------------------------------

const judgeServices = ({ ask, tree, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const isAppSlot = (file: string): boolean => Boolean(ask.slotOf(file)?.startsWith('be.app.'));
  const self = isAppSlot(rel) ? ask.ownerOf(rel) : null;
  if (!self) return;
  for (const use of skeleton.uses) {
    if (use.form !== 'import' && use.form !== 'export' && use.form !== 'dynamic') continue;
    const led = isRelative(use.specifier) ? null : tree.lead(rel, use.specifier);
    const target = isRelative(use.specifier) ? resolveRelative(rel, use.specifier) : aliasTarget(use.specifier) ?? led?.replace(/\.[cm]?[jt]sx?$/u, '') ?? null;
    if (!target) continue;
    const reached = [`${target}.ts`, `${target}/index.ts`].find(isAppSlot);
    const other = reached ? ask.ownerOf(reached) : null;
    if (!other || other === self) continue;
    const name = (root: string): string => path.posix.basename(path.posix.dirname(root));
    report('BE_SERVICE_ISOLATION', rel, use.at, `\`${use.specifier}\` reaches into the service app \`${name(other)}\` from \`${name(self)}\`. Services share only the \`src\` libraries; call the sibling through its API client or consume its events through the vendored contract (\`be/contracts/${name(other)}/\`).`);
  }
};

// -- repository classes and statement modules --------------------------------------------------------------------

const PERSISTENCE_TYPES: ReadonlySet<string> = new Set(['EntityManager', 'Repository', 'TreeRepository', 'MongoRepository', 'DataSource', 'QueryRunner']);

const persistenceOf = (ask: Ask, rel: string, type: Written | undefined): string | null => ask.origins(rel, type).find(item => item.module === 'typeorm' && PERSISTENCE_TYPES.has(item.name))?.name ?? null;

/** The first member of a class that holds, takes or returns a persistence type. */
const persistenceMember = (ask: Ask, rel: string, item: Class): { member: Member; type: string } | null => {
  for (const member of item.members) {
    if (member.abstract || member.form === 'call' || member.form === 'construct' || member.form === 'index') continue;
    const written = member.form === 'property' ? [member.type] : [...(member.parameters ?? []).map(parameter => parameter.type), member.type];
    const type = written.map(entry => persistenceOf(ask, rel, entry)).find(Boolean);
    if (type) return { member, type };
  }
  return null;
};

const judgeHolders = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  if (mayHoldEntityManager(ask, rel) || inCli(ask, rel) || inTestWorld(ask, rel) || ask.slotOf(rel)?.startsWith('be.tests.')) return;
  for (const item of allClasses(skeleton)) {
    const found = persistenceMember(ask, rel, item);
    if (!found) continue;
    const member = found.member.form === 'constructor' ? 'constructor' : found.member.name ?? 'a member';
    report('BE_UNNAMED_DATA_ACCESS', rel, item.at, `\`${item.name ?? 'this class'}\` takes or holds a \`${found.type}\` in \`${member}\` but is not an application handler, a domain service or a platform persistence capability. A class wrapping the manager per entity is a repository whatever it is called: it hides which connection and transaction a call runs in and cannot be unit-tested with a token double. Move the queries into the handler or the domain service that owns the use, and call the injected EntityManager directly.`);
  }
  const check = (name: string, at: At, parameters: readonly Parameter[]): void => {
    if (persistenceOf(ask, rel, parameters[0]?.type) !== 'EntityManager') return;
    report('BE_UNNAMED_DATA_ACCESS', rel, at, `\`${name}\` is exported and takes an \`EntityManager\` as its first parameter: a statement module is a repository without a class. Use the entity manager in the domain service that owns the table, or call its database function through \`callDbFunction\`; only \`platform/database\`, the cli (\`apps/cli\`, \`src/features/cli\`) and \`src/tests\` take a manager in a free function.`);
  };
  for (const item of skeleton.declarations) {
    if (item.exported !== 'named') continue;
    if (item.is === 'function') check(item.name, item.at, item.parameters);
    if (item.is === 'variable' && item.of === undefined && item.value?.is === 'function') check(item.name, item.at, item.value.parameters);
  }
};

// -- test doubles ------------------------------------------------------------------------------------------------

const DOUBLE_WORDS: ReadonlySet<string> = new Set(['mock', 'fake', 'stub']);
const doubleWordOf = (name: string): string | null =>
  name.split(/[^A-Za-z0-9]+/u).flatMap(part => part.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|[0-9]+/gu) ?? []).find(word => DOUBLE_WORDS.has(word.toLowerCase())) ?? null;

const judgeDoubles = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  if (isSpecPath(rel) || ask.slotOf(rel)?.startsWith('be.tests.')) return;
  const say = (name: string, at: At): void => {
    const word = doubleWordOf(name);
    if (word) report('BE_SOURCE_FORM', rel, at, `\`${name}\` carries the test-double word \`${word}\` in production source. A double belongs in a spec or \`src/tests\`; a production offline or deterministic driver is an options-driven adapter of the port (its behaviour chosen by the module's options), renamed for what it does (\`TemplateCatalogAdapter\`, \`OfflineDrafter\`), and selected by configuration, never by being a mock.`);
  };
  for (const item of allClasses(skeleton)) if (item.name !== null) say(item.name, item.at);
  for (const item of skeleton.declarations) {
    if (item.is === 'function' || (item.is === 'variable' && item.exported === 'named' && item.of === undefined)) say(item.name, item.at);
  }
};

export const BE_CORE_OWNER_RULES: readonly TreeRule[] = [{
  codes: ['BE_INFRA_OWNER', 'BE_SERVICE_ISOLATION', 'BE_UNNAMED_DATA_ACCESS', 'BE_SOURCE_FORM'], sides: ['be'],
  judge(judging) {
    for (const file of judgedFiles(judging.tree)) {
      if (!file.package) judgeImports(judging, file);
      for (const judge of [judgeServices, judgeHolders, judgeDoubles]) judge(judging, file);
    }
  },
}];
