// be-contracts-world.mts - the test world holds what its slot allows, declares itself in a form that can be read, and fakes nothing its own stack runs.
import { allowsFile } from '../../../../slot/allows.mjs';
import { treeOf } from '../../../../architecture/required-files.mjs';
import { locateDeclaration } from '../../../../slot/slots.mjs';
import { DEFAULT_ENVIRONMENT, STACKS_DIRECTORY, STATEFUL_KINDS, namesOfService, readStack, type StackReport, type StackService } from '../../../../../lib/stack-services.mjs';
import { isUnitId } from '../../../../../lib/stack-units.mjs';
import { byCodeUnit } from '../../../../../lib/list.mjs';
import { entryOf } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import { atOf, type At, type Entry, type Skeleton, type Value } from '../../../skeleton.mjs';
import { ofKind } from './be-contracts-shared.mjs';

const RULE = 'BE_TEST_TOPOLOGY';
const WORLD_SLOT = 'be.tests.world';
const FAKES = 'fakes/';
const CONFIG_FILE = 'test-world.config.ts';
const DEFINE = 'defineTestWorld';
const NAMED_FORM = `export const { useTestWorld, useSandbox } = ${DEFINE}({ ... })`;
const TYPED_FORM = `const world: TestWorldApi = ${DEFINE}({ ... })` + ' with export const useTestWorld / useSandbox typed from it';
const KEBAB = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

/** A key of the `fakes` object of the declaration. */
interface FakeEntry { readonly name: string; readonly at: At }
/** A `stacks` entry that declares `fakedBy`. */
interface FakedBy { readonly service: string | null; readonly fake: string; readonly reason: string; readonly at: At }
/** A fake the world runs: a folder or an entry of the declaration. */
interface WorldFake { readonly name: string; readonly path: string | null; readonly at: At; readonly what: string }
/** Where the world is declared, and what its readers say of the stack. */
interface World { readonly configPath: string | null; readonly stackHint: string; readonly services: readonly StackService[] }

const TOP = atOf(1, 1);

/** `key: value`: a shorthand and a method start where their own value does. */
const assigned = (value: Value | undefined): readonly Entry[] => (value?.is === 'object' ? value.entries : []);
const propertyOf = (value: Value | undefined, name: string): Value | undefined => assigned(value).find(entry => entry.name === name && entry.value.at !== entry.at)?.value;
const stringOf = (value: Value | undefined): string | null => (value?.is === 'literal' && typeof value.value === 'string' ? value.value : null);

/** The object literal of the top-level `const` that `defineTestWorld({ ... })` initialises and an exported name reaches. */
const literalOf = (skeleton: Skeleton): Value | null => {
  const constants = ofKind(skeleton.declarations, 'variable');
  const passed = new Set(constants.filter(item => item.of === undefined && item.exported).map(item => item.name));
  const isTyped = passed.has('useTestWorld') && passed.has('useSandbox');
  for (const item of constants) {
    const { value } = item;
    if (item.keyword !== 'const' || value?.is !== 'call' || value.of.is !== 'name' || value.of.name !== DEFINE) continue;
    const [first] = value.args;
    if (first?.is === 'object' && (item.exported || isTyped)) return first;
  }
  return null;
};

/** `stack` as the unit it names: the last two segments when they are a unit id, else the last. */
const environmentOf = (literal: Value | null): string | null => {
  const text = stringOf(propertyOf(literal ?? undefined, 'stack'));
  if (text === null) return null;
  const segments = text.split(/[\\/]+/u).filter(Boolean);
  const unit = segments.slice(-2).join('/');
  return isUnitId(unit) ? unit : segments.at(-1) ?? null;
};

const fakeEntriesOf = (literal: Value | null): readonly FakeEntry[] => assigned(propertyOf(literal ?? undefined, 'fakes'))
  .flatMap(entry => (entry.name ? [{ name: entry.name, at: entry.at }] : []));

const fakedByOf = (literal: Value | null): readonly FakedBy[] => assigned(propertyOf(literal ?? undefined, 'stacks')).flatMap((entry) => {
  if (entry.value.at === entry.at) return [];
  const fake = propertyOf(entry.value, 'fakedBy');
  if (!fake) return [];
  return [{ service: entry.name, fake: stringOf(fake) ?? '', reason: stringOf(propertyOf(entry.value, 'reason'))?.trim() ?? '', at: entry.at }];
});

const isRoleFileAtRoot = (relative: string, suffixes: readonly string[]): boolean => {
  const parts = relative.slice(0, -'.ts'.length).split('.');
  return !relative.includes('/') && parts.length >= 2 && parts.every(part => KEBAB.test(part)) && suffixes.includes(parts.at(-1) ?? '');
};

/** The files of the world: what may not lie there, the providers it fakes by folder, and where it starts. */
const judgeFiles = (judging: Judging): { providers: ReadonlyMap<string, string>; worldRoot: string | null } => {
  const { tree, ask } = judging;
  const providers = new Map<string, string>();
  const suffixes = ask.params?.suffixes ?? [];
  let worldRoot: string | null = null;
  for (const file of [...treeOf(tree.config.root).files].sort(byCodeUnit)) {
    if (!file.endsWith('.ts')) continue;
    const verdict = allowsFile(tree.config.hfs, file);
    if (verdict?.slot !== WORLD_SLOT) continue;
    worldRoot ??= file.slice(0, file.length - verdict.relative.length);
    if (verdict.relative.startsWith(FAKES)) {
      const [provider, ...rest] = verdict.relative.slice(FAKES.length).split('/');
      if (provider !== undefined && rest.length > 0 && !providers.has(provider)) providers.set(provider, file);
    }
    if (verdict.allowed || isRoleFileAtRoot(verdict.relative, suffixes)) continue;
    judging.report(RULE, file, TOP, `${file} is not allowed in the test world; src/tests/world/ holds only ${verdict.allows.join(', ')} and role-suffixed files (<name>.<role>.ts) at its root. Move it to fakes/ or kit/ (be.tests.world.kit), give it a role suffix, or delete it.`);
  }
  return { providers, worldRoot };
};

const stackServices = (root: string, environment: string): readonly StackService[] => {
  let stack: StackReport | null = null;
  // The stack is the app root's `.starcistacks`; one that cannot be read declares nothing.
  try { stack = readStack({ root: locateDeclaration(root).appRoot, environment }); } catch { stack = null; }
  const services: StackService[] = [];
  for (const service of stack?.services ?? []) if (service.role !== 'service' && !services.some(known => known.name === service.name)) services.push(service);
  return services;
};

const statefulWhy = (service: StackService): string | null => {
  if (STATEFUL_KINDS.has(service.kind)) return `a ${service.kind} holds data the app reads back`;
  return service.persistent ? 'the stack gives it a persistent volume' : null;
};

const judgeDeclared = (judging: Judging, { configPath, stackHint, services }: World, declared: readonly FakedBy[], providers: ReadonlyMap<string, string>, entries: readonly FakeEntry[]): void => {
  for (const entry of declared) {
    const service = services.find(candidate => candidate.name === entry.service);
    const problems: string[] = [];
    if (!service) problems.push(`${stackHint} declares no service ${entry.service ?? ''}`);
    else if (statefulWhy(service)) problems.push(`${service.name} is stateful (${statefulWhy(service) ?? ''}) and always runs real`);
    if (!providers.has(entry.fake) && !entries.some(fake => fake.name === entry.fake)) problems.push(`there is no fakes entry and no fakes/${entry.fake || '<fake>'}/ folder of that name`);
    if (entry.reason === '') problems.push('the reason is empty');
    if (problems.length === 0) continue;
    judging.report(RULE, configPath, entry.at, `${configPath ?? ''} declares ${entry.service ?? ''} as faked by ${entry.fake || '(no fake)'}, but ${problems.join('; ')}. The exception covers only stateless compute that needs special hardware or an external model, with a reason; everything else in the stack runs real.`);
  }
};

const judgeFakes = (judging: Judging, { configPath, stackHint, services }: World, declared: readonly FakedBy[], providers: ReadonlyMap<string, string>, entries: readonly FakeEntry[]): void => {
  const fakes: WorldFake[] = [
    ...[...providers].map(([provider, file]) => ({ name: provider, path: file, at: TOP, what: `fakes/${provider}/` })),
    ...entries.filter(entry => !providers.has(entry.name)).map(entry => ({ name: entry.name, path: configPath, at: entry.at, what: `the fakes entry ${entry.name}` })),
  ].sort((a, b) => a.name.localeCompare(b.name));
  for (const fake of fakes) {
    const service = services.find(candidate => namesOfService(candidate).includes(fake.name));
    // A fake its `stacks` entry declares is judged there.
    if (!service || declared.some(entry => entry.service === service.name && entry.fake === fake.name)) continue;
    const why = statefulWhy(service);
    const reason = why
      ? `${service.name} is stateful (${why}), so no exception applies. `
      : `Only stateless compute that needs special hardware or an external model may be faked, and only when ${configPath ?? `${CONFIG_FILE} in the world`} declares it in its stacks entry ({ fakedBy, reason }). `;
    judging.report(RULE, fake.path, fake.at, `${fake.what} fakes ${service.name} (${service.image}), which ${stackHint} declares: a service of the repository's own stack runs real in the test world. ${reason}Delete the fake and let the world run the real service; fakes are otherwise only for external SaaS the team does not operate.`);
  }
};

/** A world that runs the change feed declares what the feed needs. */
const judgeDebezium = (judging: Judging, { configPath, stackHint, services }: World, literal: Value): void => {
  const stacks = propertyOf(literal, 'stacks');
  const stack = (name: string): Entry | undefined => assigned(stacks).find(entry => entry.name === name && entry.value.at !== entry.at);
  const debezium = stack('debezium');
  if (!debezium) return;
  const flag = entryOf(stack('postgresql')?.value, 'logicalReplication');
  const problems: string[] = [];
  if (flag?.is !== 'literal' || flag.value !== true) problems.push('stacks.postgresql.logicalReplication must be true (the change feed is the WAL: wal_level=logical)');
  if (!stack('redis')) problems.push('stacks.redis must be declared (Debezium Server writes the change events to a Redis stream)');
  if (!services.some(service => service.kind === 'cdc')) problems.push(`${stackHint} declares no \`debezium\` service (the quay.io/debezium/server image, a stateful change-data-capture service that always runs real)`);
  if (problems.length > 0) judging.report(RULE, configPath, debezium.at, `${configPath ?? ''} declares stacks.debezium, which proves the database change feed end to end, but ${problems.join('; ')}.`);
};

export const TEST_WORLD_RULES: readonly TreeRule[] = [{
  codes: [RULE], sides: ['be'],
  judge(judging) {
    const { tree } = judging;
    const { providers, worldRoot } = judgeFiles(judging);
    const configPath = worldRoot === null ? null : `${worldRoot}${CONFIG_FILE}`;
    const config = configPath === null ? undefined : tree.files.get(configPath);
    const literal = config ? literalOf(config.skeleton) : null;
    if (config && !literal) {
      judging.report(RULE, configPath, TOP, `${configPath ?? ''} declares no world the machine can read. Declare it in the named form \`${NAMED_FORM}\` or the typed form \`${TYPED_FORM}\` (a const of a ${DEFINE} call with an object literal, imported from @starci/test-world); a default export is refused by \`starci-be/no-default-export\` and is not read.`);
    }
    const environment = environmentOf(literal) ?? DEFAULT_ENVIRONMENT;
    const world: World = { configPath, stackHint: `${STACKS_DIRECTORY}/${environment}`, services: stackServices(tree.config.root, environment) };
    const declared = fakedByOf(literal);
    const entries = fakeEntriesOf(literal);
    if (literal) judgeDebezium(judging, world, literal);
    judgeDeclared(judging, world, declared, providers, entries);
    judgeFakes(judging, world, declared, providers, entries);
  },
}];
