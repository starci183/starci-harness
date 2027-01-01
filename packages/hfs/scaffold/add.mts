// starci app add <noun> <name> - generates exactly one kind's file tree FROM the pattern knowledge files.
//
// The `files:` tree of a pattern topic (knowledge/patterns/be/<topic>.yaml) is the single source of what the pattern places: its paths, the
// slot that owns each, the rules that judge it, and the one content body (`template`, a file under templates/be/patterns/) of each. This
// module reads the tree of the noun's topic (`ruleParams.be.addKinds` names it), fills the path variables, writes each instance file that
// does not exist, adds the platform capabilities the noun's patterns need when they are missing, and registers the patterns and the trigger
// kind in hfs.json (`sides.be.patterns`, `sides.be.kinds`). There is no second list of files and no second copy of a body: a kind is only
// generated when it is used, so an empty kind folder never exists.
//
//   starci app add job send-receipt                      features/jobs/send-receipt: module, processor, one step; the platform jobs and queue capabilities
//   starci app add reactor payment-status --event payment-settled --from payment --service PaymentStatusService=@modules/domain/order
//   starci app add queue receipt                          modules/queues/receipt: the typed producer
//   starci app add job-progress                           the one job-progress door and who may follow (add-job-progress.mts)
//   starci app add projection order-summary --connection order
//   starci app add connection <name>                     refused: databases are named in hfs.json `databases`
//   starci app add block handoff-block --shapes prepared,sent,returned   a front-end unit in the shape-slot pattern (add-fe-unit.mts)
//   starci app add page handoffs | overlay invite-member --kind modal | layout settings   a route page, overlay or segment layout
//                                                         (add-fe-page.mts, add-fe-overlay.mts, add-fe-layout.mts)
//
// Body placeholders: for each variable `v` of the tree (job, step, event, ...) `@@v@@` is its kebab name, `@@V@@` its PascalCase and
// `@@vCamel@@` its camelCase, `@@vUpper@@` its UPPER_SNAKE and `@@vSnake@@` its snake_case; the option `--service Class=module` gives `@@service@@` (the class) and `@@serviceModule@@`.
import fs from 'node:fs';
import path from 'node:path';
import { ScaffoldError, pascalOf } from './service.mjs';
import { databaseOf } from './migrations-dir.mjs';
import { addTable, graphqlPlatformFiles } from './add-table.mjs';
import { addModuleImport, compositionCode, readComposeGroup, writeComposeGroup } from './add-compose.mjs';
import { addApp } from './add-app.mjs';
import { FE_UNIT_LAYERS, addFeUnit } from './add-fe-unit.mjs';
import { addFePage } from './add-fe-page.mjs';
import { addFeOverlay } from './add-fe-overlay.mjs';
import { addFeLayout } from './add-fe-layout.mjs';
import { ensureCliApp } from './add-cli.mjs';
import { ensureWorkerApp } from './add-worker.mjs';
import { ensureQueuesCli, queuesCliNotes } from './queues-cli.mjs';
import { addWebhookInbox } from './add-webhook-inbox.mjs';
import { JOB_PROGRESS_MEMBERS, planJobProgress } from './add-job-progress.mjs';
import { ScaffoldRefusal } from './scaffold-gate.mjs';
import { planQueue } from './add-queue.mjs';
import { addBuiltinCli, fillKnownForms, formsOf, CLI_INSTALL, planKind, readAddContext } from './add-plan.mjs';
import { contractOf, type ContractKind } from '../runtime/scripts/hfs/app/contract-kind.mjs';
import type { AddKindSpec } from './add-plan.mjs';
import { jsonText, packageJsonText, peerDependencies } from './app.mjs';
import { bundledPins, type CanonPins } from '../runtime/scripts/hfs/check/canon-pins.mjs';
import { byCodeUnit } from '../lint/order.mjs';
import { registerDomainService, registerPackageExports } from './package-exports.mjs';
import { ENVIRONMENT_LEVELS, isUnitId } from '../runtime/scripts/lib/stack-units.mjs';
export { apiTemplates } from './add-plan.mjs';

/** The options any noun reads; each noun takes the ones it needs. */
export interface AddOptions {
  readonly fe?: boolean | undefined;
  readonly app?: string | undefined;
  readonly database?: string | undefined;
  readonly isolation?: string | undefined;
  readonly envPrefix?: string | undefined;
  readonly shapes?: string | readonly string[] | false | undefined;
  readonly read?: string | undefined;
  readonly kind?: string | undefined;
  readonly form?: boolean | undefined;
  readonly blocks?: string | undefined;
  readonly tabs?: string | undefined;
  readonly [option: string]: unknown;
}

/** What a generator answers: the files written (app-root relative) and what hfs.json gained. */
export interface AddResult {
  created: string[];
  registered: { patterns: string[]; kinds: string[] };
  /** Files an existing app root already had that the noun rewrote (app-root relative), when it reports them apart. */
  updated?: string[];
  /** What the owner still does after the noun (an owner step the verb cannot take). */
  notes?: string[];
}

/** The declared app, as far as the composition wiring reads it. */
interface RepoLike {
  readonly sides: { readonly be: { readonly apps: ReadonlyArray<{ readonly name: string; readonly kind: string; readonly contract?: unknown }> } };
}

/** A member of a compose group: its import line and its entry. */
interface ComposeEntry {
  importLine: string;
  entry: string;
  extraImports?: string[];
}

/** A skeleton registration that moves into an area group. */
interface SkeletonMember {
  readonly area: string;
  readonly symbol: string;
  readonly source: string;
  readonly entry: string;
}

/** A file the wiring rewrites. */
interface TextPatch {
  readonly file: string;
  readonly text: string;
}

/** The front-end owner nouns besides the component tiers: each one's generator, given the app root, the name and the options. */
const FE_OWNERS: Readonly<Record<string, (input: { repoRoot: string, name: string, options: AddOptions }) => { created: string[] }>> = Object.freeze({
  page: ({ repoRoot, name, options }) => addFePage({ repoRoot, route: name, options }),
  overlay: addFeOverlay,
  layout: ({ repoRoot, name, options }) => addFeLayout({ repoRoot, segment: name, options }),
});

/**
 * Generates the tree of one noun in the app at `repoRoot` (the folder of hfs.json).
 *
 * @param {{ repoRoot: string, noun: string, name: string, options?: object, now?: () => number, pins?: object }} input - The app root, the noun (job, reactor, queue, projection, ..., or a front-end unit: block, frame, composite, branch, leaf, page, overlay, layout), the instance name and the options the noun needs. `pins` is the table a new dependency takes its version from, the canon's when absent.
 * @returns {{ created: Array<string>, registered: { patterns: Array<string>, kinds: Array<string> } }} The files written (app-root relative) and what hfs.json gained.
 */
export function addKind({ repoRoot, noun, name, options = {}, now = Date.now, pins }: { repoRoot: string, noun: string, name: string, options?: AddOptions, now?: () => number, pins?: CanonPins | undefined }): AddResult {
  if (noun === 'table') {
    const result = addTable({ root: repoRoot, name, fe: options.fe === true, ...(typeof options.database === 'string' ? { database: options.database } : {}), now });
    return { ...result, registered: { patterns: [], kinds: [] } };
  }
  if (noun === 'connection') {
    throw new ScaffoldRefusal('add connection', `add connection ${name}: an app names every database it connects to in hfs.json \`databases\`, not through a verb`);
  }
  if (noun === 'app') {
    const result = addApp({ root: repoRoot, name });
    return { ...result, registered: { patterns: [], kinds: [] } };
  }
  if (noun === 'worker') {
    return { created: ensureWorkerApp({ root: repoRoot, pins }), registered: { patterns: [], kinds: [] } };
  }
  if (noun === 'job-progress') return addJobProgress(repoRoot);
  const feOwner = FE_OWNERS[noun];
  if (feOwner !== undefined || Object.hasOwn(FE_UNIT_LAYERS, noun)) {
    const result = feOwner === undefined ? addFeUnit({ repoRoot, noun, name, options }) : feOwner({ repoRoot, name, options });
    return { ...result, registered: { patterns: [], kinds: [] } };
  }
  const context = readAddContext({ repoRoot, noun, name, options, now, pins });
  const builtin = addBuiltinCli(context);
  if (builtin) return builtin;
  return writeKind({ ...context, ...planKind(context) });
}

/** The app's one job-progress door (add-job-progress.mts), composed in the api app like a transport and declared as a realtime kind. */
function addJobProgress(repoRoot: string): AddResult {
  const { repo, declarationFile } = readAddContext({ repoRoot, noun: 'realtime', name: 'job-progress', options: {}, now: Date.now, pins: undefined });
  preflightFeatureComposition({ repoRoot, repo, noun: 'api', name: 'job-progress' });
  const { app } = featureCompositionRoot({ repoRoot, repo, noun: 'job-progress' });
  const door = planJobProgress({ repoRoot, app: app.name });
  const exported = ['job-progress'].flatMap((generator) => registerPackageExports({ root: repoRoot, generator }));
  const written = door.apply();
  const composed = wireFeature({ repoRoot, repo, noun: 'job-progress', name: 'job-progress', members: JOB_PROGRESS_MEMBERS });
  const registered = register({ declarationFile, spec: { patterns: [], trigger: 'realtime', optionalSlots: [] } });
  return { created: [...new Set([...written, ...exported, ...composed])], registered, notes: [JOB_PROGRESS_NEXT] };
}

/** What the generator cannot do for the app. */
const JOB_PROGRESS_NEXT = 'declare `progress: { topic }` on the job a person watches, its topic typed `JobProgressTopic` of platform/jobs (`be-job-progress-shape` refuses a door with nothing to follow); say in domain/job-follow who may follow when the jobs run for a tenant; then starci app check';

function registerFeatureExports({ repoRoot, noun, values }: { repoRoot: string, repo: RepoLike, noun: string, values: Record<string, string>, patterns: readonly string[] }): void {
  // The queue platform imports the correlation helpers of platform/logging; an app registers them with its queue backing.
  if (noun === 'webhook' || noun === 'api') {
    registerPackageExports({ root: repoRoot, generator: noun });
  }
  if (noun === 'api') {
    registerDomainService({ root: repoRoot, moduleSpecifier: values.serviceModule!, service: values.service! }); // the api noun always sets both
  }
}

type AddContext = ReturnType<typeof readAddContext> & ReturnType<typeof planKind>;

/** The ruleParams entry of one add noun, with the registration it carries: the module it wires into and the trigger kind it adds. */
type KindSpec = AddKindSpec & { readonly wire?: { readonly file: string, readonly symbol: string, readonly import: string }; readonly trigger?: string };

function writeKind({ repoRoot, noun, name, options, now, pins, manifest, repo, spec: declared, declarationFile, values, forms, beRoot, patterns, planned }: AddContext): AddResult {
  const spec: KindSpec = declared;
  if (noun === 'api' || noun === 'webhook') preflightFeatureComposition({ repoRoot, repo, noun, name });
  const queue = planQueue({ repoRoot, repo, noun, patterns, now, pins });
  const bootstrapCreated = noun === 'cli' ? ensureCliApp({ root: repoRoot, manifest, pins }) : [];
  for (const file of planned) {
    fs.mkdirSync(path.dirname(file.absolute), { recursive: true });
    fs.writeFileSync(file.absolute, file.body);
  }
  registerFeatureExports({ repoRoot, repo, noun, values, patterns });
  if (spec.wire) wire({ beRoot, wire: spec.wire, forms, noun, name });
  const inboxCreated = addWebhookInbox({ root: repoRoot, repo, noun, provider: name, values, ...(typeof options.database === 'string' ? { database: options.database } : {}), now });
  const queueBacking = queue ? queue.apply() : [];
  const queuesCli = queue && noun === 'job' ? ensureQueuesCli(repoRoot) : [];
  const platformCreated = noun === 'api' || noun === 'webhook' ? wireFeature({ repoRoot, repo, noun, name, inbox: false }) : [];
  const rest = apiContract(repo) === 'rest';
  // A graphql door needs the GraphQL server's runtime peers; a rest door is served by the swagger-described controllers the starter already carries.
  const graphqlDoor = noun === 'api' && !rest ? ensureGraphqlPeers(repoRoot, pins) : [];
  const registered = register({ declarationFile, spec: { patterns, trigger: spec.trigger, optionalSlots: noun === 'api' ? [rest ? REST_CONTRACT_SLOT : GRAPHQL_CONTRACT_SLOT] : [] } });
  const notes = [...(bootstrapCreated.length ? [CLI_INSTALL] : []), ...(noun === 'api' && rest ? [REST_EMIT] : []), ...(noun === 'webhook' ? [WEBHOOK_BUS] : []), ...queuesCliNotes([...bootstrapCreated, ...queuesCli])];
  return { created: [...bootstrapCreated, ...planned.map((file) => path.relative(repoRoot, file.absolute).replaceAll('\\', '/')), ...platformCreated, ...inboxCreated, ...queueBacking, ...queuesCli, ...graphqlDoor], registered, ...(notes.length ? { notes } : {}) };
}

/** The step a new rest door leaves the owner: the committed OpenAPI document gains its operation only from the emit (`contract-snapshot-drift`, `be-rest-operation-id`). */
const REST_EMIT = 'npm run contract:emit (contracts/<app>/openapi.json gains the new operation; `contract-snapshot-drift` and `be-rest-operation-id` judge it), then starci app check';

/** What the generated bus of a webhook is worth: its templates still send over pgmq, while the bus of an app is @starci/bus. */
const WEBHOOK_BUS = 'platform/event-bus and the event_bus_* functions of the migration were laid down on pgmq, which no app uses: write that part by hand on @starci/bus, as contexts/code/jobs.md says, before the migration runs';

/** The contract the app's api apps serve (one kind per back end, `be-rest-door-evidence`). */
const apiContract = (repo: RepoLike): ContractKind => contractOf(repo.sides.be.apps.find((entry) => entry.kind === 'api'));

/** The slot of the emitted GraphQL snapshot (contracts/<app>/schema.graphql), which an app serving a GraphQL api feature opts into. */
const GRAPHQL_CONTRACT_SLOT = 'be.contract.graphql';
/** The slot of the emitted OpenAPI document (contracts/<app>/openapi.json) of a rest app. */
const REST_CONTRACT_SLOT = 'be.contract.openapi';

/**
 * Declares, in the app root package.json, the runtime peers its GraphQL api needs (knowledge/hfs/peer-integrations.yaml) at
 * their canon pins; returns ['package.json'] when it changed, else [].
 */
function ensureGraphqlPeers(repoRoot: string, pins: CanonPins = bundledPins()): string[] {
  const file = path.join(repoRoot, 'package.json');
  if (!fs.existsSync(file)) throw new ScaffoldError('HFS_ADD_NOT_AN_APP', 'add api needs the app root package.json');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const peers = peerDependencies(pkg, pins);
  if (!Object.keys(peers).length) return [];
  pkg.dependencies = Object.fromEntries(Object.entries({ ...pkg.dependencies, ...peers }).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(file, packageJsonText(pkg));
  return ['package.json'];
}

/** The skeleton registrations that move into area groups when the first transport is added. */
function skeletonComposition(lines: readonly string[]): SkeletonMember[] {
  const active = compositionCode(lines.join('\n')).split('\n');
  const candidates: SkeletonMember[] = [
    { area: 'domain', symbol: 'IdentityModule', source: '@modules/domain/identity', entry: 'IdentityModule.register({ isGlobal: true, verifyAccessToken })' },
    { area: 'domain', symbol: 'LivenessModule', source: '@modules/domain/liveness', entry: 'LivenessModule.register({ isGlobal: true })' },
    { area: 'api', symbol: 'SystemHealthHttpModule', source: '@features/api/system-health', entry: 'SystemHealthHttpModule.register({})' },
    { area: 'api', symbol: 'GraphqlModule', source: '@modules/platform/graphql', entry: 'GraphqlModule.register({ isGlobal: true })' },
  ];
  return candidates.filter(({ entry }) => active.some((line: string) => line.trim() === `${entry},`));
}

/** Existing groups that the root spreads must survive when another area is generated. */
function referencedComposeAreas(lines: readonly string[]): string[] {
  const code = compositionCode(lines.join('\n'));
  return ['domain', 'system', 'api', 'webhooks'].filter((area) => code.includes(`...${area}Modules(`));
}

function featureCompositionRoot({ repoRoot, repo, noun }: { repoRoot: string, repo: RepoLike, noun: string }) {
  const app = repo.sides.be.apps.find(entry => entry.kind === 'api');
  if (!app) throw new ScaffoldError('HFS_ADD_NO_API_OWNER', `add ${noun} needs a declared api app`);
  const relative = `be/apps/${app.name}/src/app.module.ts`;
  const file = path.join(repoRoot, ...relative.split('/'));
  if (!fs.existsSync(file)) throw new ScaffoldError('HFS_ADD_WIRE_MISSING', `add ${noun} registers its transport in ${relative}, which does not exist`);
  return { app, relative, file, lines: fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n') };
}

/** Refuse an incompatible root or area group before generating the feature or changing its capability exports. */
function preflightFeatureComposition({ repoRoot, repo, noun, name }: { repoRoot: string, repo: RepoLike, noun: string, name: string }): void {
  const { app, relative, lines } = featureCompositionRoot({ repoRoot, repo, noun });
  if (noun === 'webhook') {
    if (!compositionCode(lines.join('\n')).split('\n').some((line: string) => /^\s*imports: \[$/.test(line)))
      throw new ScaffoldError('HFS_ADD_WIRE_INVALID', `add webhook needs a multiline imports array in ${relative}`);
    planWebhookConfig({ repoRoot, app: app.name, provider: name });
  }
  const areas = new Set([noun === 'api' ? 'api' : 'webhooks', ...referencedComposeAreas(lines), ...skeletonComposition(lines).map(entry => entry.area)]);
  for (const area of areas) {
    readComposeGroup({ repoRoot, repo, app: app.name, area, noun });
    const argument = area === 'domain' ? 'verifyAccessToken' : '';
    addModuleImport(lines, { importLine: `import { ${area}Modules } from "./compose/${area}"`, entry: `...${area}Modules(${argument})`, relative, noun });
  }
}

/** Remove only a moved skeleton registration and its named import, keeping guards imported from the same barrel. */
function removeSkeletonRegistration(lines: string[], { symbol, source, entry }: SkeletonMember): void {
  const entryAt = compositionCode(lines.join('\n')).split('\n').findIndex((line: string) => line.trim() === `${entry},`);
  lines.splice(entryAt, 1);
  const importAt = lines.findIndex(line => line.startsWith('import { ') && line.replace(/;\s*$/, '').endsWith(` } from "${source}"`));
  if (importAt < 0) return;
  const symbols = lines[importAt]!.slice('import { '.length, lines[importAt]!.indexOf(' } from ')).split(',').map(value => value.trim()).filter(value => value !== symbol);
  if (symbols.length) lines[importAt] = `import { ${symbols.join(', ')} } from "${source}"`;
  else lines.splice(importAt, 1);
}

/** The GraphQL server capability (be/src/modules/platform/graphql), written whole by the first GraphQL feature of an app that has none. */
function ensureGraphqlPlatform(repoRoot: string): string[] {
  if (fs.existsSync(path.join(repoRoot, 'be', 'src', 'modules', 'platform', 'graphql', 'index.ts'))) return [];
  const written: string[] = [];
  for (const { relative, body } of graphqlPlatformFiles() as Array<{ relative: string, body: string }>) {
    const file = path.join(repoRoot, ...relative.split('/'));
    if (fs.existsSync(file)) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
    written.push(relative);
  }
  registerPackageExports({ root: repoRoot, generator: 'graphql' });
  return written;
}

/** The typed area members of one transport, including transactional handoff capabilities; a rest app's api door is its HTTP module. */
function transportComposition(noun: string, name: string, inbox: boolean, rest: boolean, database: string): ComposeEntry[] {
  const entries: ComposeEntry[] = [];
  if (noun === 'api' && rest) {
    const symbol = `${pascalOf(name)}HttpModule`;
    entries.push({ importLine: `import { ${symbol} } from "@features/api/${name}"`, entry: `${symbol}.register({})` });
  } else if (noun === 'api') {
    entries.push({ importLine: 'import { GraphqlModule } from "@modules/platform/graphql"', entry: 'GraphqlModule.register({ isGlobal: true })' });
    const symbol = `${pascalOf(name)}GraphqlModule`;
    entries.push({ importLine: `import { ${symbol} } from "@features/api/${name}"`, entry: symbol });
  } else {
    if (noun === 'webhook') {
      const symbol = `${pascalOf(name)}HttpModule`;
      entries.push({ importLine: `import { ${symbol} } from "@features/webhooks/${name}"`, entry: symbol });
    }
    // The delivery inbox is registered once, over the connection of the database that holds its claims table.
    if (inbox) {
      entries.push({
        importLine: 'import { InboxModule } from "@modules/platform/inbox"',
        entry: `InboxModule.register({ isGlobal: true, connection: entityManagerToken("${database}") })`,
        extraImports: ['import { entityManagerToken } from "@modules/platform/database"'],
      });
    }
    {
      const inbox = `${pascalOf(name)}InboxModule`;
      const importLine = `import { ${inbox} } from "@modules/domain/${name}-inbox"`;
      const entry = `${inbox}.register({ isGlobal: true })`;
      entries.push({ importLine, entry });
      for (const platform of ['InboxModule', 'EventBusModule']) {
        const capability = platform === 'InboxModule' ? 'inbox' : 'event-bus';
        entries.push({ importLine: `import { ${platform} } from "@modules/platform/${capability}"`, entry: `${platform}.register({ isGlobal: true })` });
      }
    }
  }
  return entries;
}

/**
 * Compose each generated transport in its declared API owner through an explicitly typed area group. The root only spreads
 * the group; it never acquires a second feature list. The inbox capability belongs to its webhook group as well.
 */
function wireFeature({ repoRoot, repo, noun, name, inbox = false, members }: { repoRoot: string, repo: RepoLike, noun: string, name: string, inbox?: boolean, members?: Readonly<Record<string, readonly ComposeEntry[]>> }): string[] {
  const { app, relative, file, lines } = featureCompositionRoot({ repoRoot, repo, noun });
  const created: string[] = [];
  const areas = members ? Object.keys(members) : [noun === 'api' ? 'api' : 'webhooks'];
  const groups = new Map<string, ComposeEntry[]>([...referencedComposeAreas(lines), ...areas].map((group): [string, ComposeEntry[]] => [group, []]));
  for (const migration of skeletonComposition(lines)) {
    const entries = groups.get(migration.area) ?? [];
    entries.push({ importLine: `import { ${migration.symbol} } from "${migration.source}"`, entry: migration.entry });
    groups.set(migration.area, entries);
    removeSkeletonRegistration(lines, migration);
  }
  if (members) {
    for (const [group, added] of Object.entries(members)) groups.get(group)!.push(...added); // set above
  } else {
    const rest = apiContract(repo) === 'rest';
    if (noun === 'api' && !rest) created.push(...ensureGraphqlPlatform(repoRoot));
    groups.get(areas[0]!)!.push(...transportComposition(noun, name, inbox, rest, inbox ? databaseOf(repoRoot).name : ''));
  }
  for (const [group, members] of groups) {
    const symbol = `${group}Modules`;
    const argument = group === 'domain' ? 'verifyAccessToken' : '';
    addModuleImport(lines, { importLine: `import { ${symbol} } from "./compose/${group}"`, entry: `...${symbol}(${argument})`, relative, noun });
    created.push(...writeComposeGroup({ repoRoot, repo, app: app.name, area: group, entries: members, noun }));
  }
  fs.writeFileSync(file, `${lines.join('\n').trimEnd()}\n`);
  if (noun === 'webhook') wireWebhookConfig({ repoRoot, app: app.name, provider: name });
  return created;
}

/** Adds the provider config reader to the existing typed HTTP security import. */
function webhookConfigImport(text: string, relative: string): string {
  const httpSecurityImport = /^import \{ ([^}]+) \} from "@modules\/platform\/http-security";?$/m;
  const importMatch = httpSecurityImport.exec(text);
  if (!importMatch) throw new ScaffoldError('HFS_ADD_WIRE_INVALID', `add webhook could not find the HTTP security import in ${relative}`);
  const imported = importMatch[1]!.split(',').map(symbol => symbol.trim()).filter(Boolean);
  if (!imported.includes('parseWebhookProviderConfig')) {
    const configIndex = imported.indexOf('parseHttpSecurityConfig');
    imported.splice(configIndex < 0 ? imported.length : configIndex + 1, 0, 'parseWebhookProviderConfig');
    text = text.replace(httpSecurityImport, `import { ${imported.join(', ')} } from "@modules/platform/http-security"`);
  }
  return text;
}

/** Declares a signing key by name and leaves custody/provisioning to the environment owner. */
function webhookRosterPatches(repoRoot: string, provider: string): TextPatch[] {
  const stacks = path.join(repoRoot, '.starcistacks');
  if (!fs.existsSync(stacks)) return [];
  const key = formsOf({ provider }).providerUpper + '_WEBHOOK_SECRET';
  const patches: TextPatch[] = [];
  // The key roster of each unit `.starcistacks/<env>/<stack>/runtime/env/KEYS.md` (stack-units.mts).
  const units = ENVIRONMENT_LEVELS.flatMap((level) => { try { return fs.readdirSync(path.join(stacks, level), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => `${level}/${entry.name}`); } catch { return []; } }).filter(isUnitId);
  for (const unit of units) {
    const file = path.join(stacks, ...unit.split('/'), 'runtime', 'env', 'KEYS.md');
    if (!fs.existsSync(file)) continue;
    const before = fs.readFileSync(file, 'utf8');
    if (before.includes('\x60' + key + '\x60')) continue;
    const lines = before.replace(/\r\n/g, '\n').split('\n');
    const lastRow = lines.reduce((last, line, index) => line.startsWith('|') ? index : last, -1);
    const row = '| \x60' + key + '\x60 | API signed ' + provider + ' webhook; owner must seal this key and provision its versioned external runtime secret before deployment |';
    lines.splice(lastRow + 1, 0, row);
    patches.push({ file, text: lines.join('\n') });
  }
  return patches;
}

/** Adds one generated webhook provider to the API's typed env reader (or an existing inline bootstrap) and enables exact raw-body verification. */
function planWebhookConfig({ repoRoot, app, provider }: { repoRoot: string, app: string, provider: string }): TextPatch[] {
  const envRelative = `be/apps/${app}/src/${app}.env.ts`;
  const relative = fs.existsSync(path.join(repoRoot, ...envRelative.split('/')))
    ? envRelative
    : `be/apps/${app}/src/main.ts`;
  const file = path.join(repoRoot, ...relative.split('/'));
  if (!fs.existsSync(file)) throw new ScaffoldError('HFS_ADD_WIRE_MISSING', `add webhook needs ${relative}`);
  let text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  text = webhookConfigImport(text, relative);
  const providerKey = /^[a-z][a-z0-9]*$/.test(provider) ? provider : JSON.stringify(provider);
  const indent = /^([ \t]*)httpSecurity:/m.exec(text)?.[1] ?? '        ';
  const providerLine = `${indent}        ${providerKey}: parseWebhookProviderConfig(env, ${JSON.stringify(formsOf({ provider }).providerUpper)}),`;
  if (!text.includes(providerLine)) {
    const empty = /httpSecurity:\s*parseHttpSecurityConfig\(env\)/;
    if (empty.test(text)) {
      text = text.replace(empty, ['httpSecurity: {', `${indent}    ...parseHttpSecurityConfig(env),`, `${indent}    webhooks: {`, providerLine, `${indent}    },`, `${indent}}`].join('\n'));
    } else {
      const found = /^[ \t]*webhooks: \{$/m.exec(text);
      if (!found) throw new ScaffoldError('HFS_ADD_WIRE_INVALID', `add webhook could not find httpSecurity options in ${relative}`);
      const insertAt = found.index + found[0].length;
      text = `${text.slice(0, insertAt)}\n${providerLine}${text.slice(insertAt)}`;
    }
  }
  text = text.replace('NestFactory.create(AppModule.register(options))', 'NestFactory.create(AppModule.register(options), { rawBody: true })');
  const planned: TextPatch[] = [{ file, text }];
  if (relative === envRelative) {
    const main = path.join(repoRoot, 'be', 'apps', app, 'src', 'main.ts');
    if (!fs.existsSync(main)) throw new ScaffoldError('HFS_ADD_WIRE_MISSING', `add webhook needs be/apps/${app}/src/main.ts`);
    const entry = fs.readFileSync(main, 'utf8').replace('NestFactory.create(AppModule.register(options))', 'NestFactory.create(AppModule.register(options), { rawBody: true })');
    planned.push({ file: main, text: entry });
  }
  planned.push(...webhookRosterPatches(repoRoot, provider));
  return planned;
}

/** Applies the preflighted provider configuration and exact raw-body bootstrap option. */
function wireWebhookConfig(input: { repoRoot: string, app: string, provider: string }): void {
  const patches = planWebhookConfig(input);
  const originals = new Map(patches.map(({ file }): [string, Buffer] => [file, fs.readFileSync(file)]));
  try {
    for (const { file, text } of patches) fs.writeFileSync(file, text);
  } catch (error) {
    for (const [file, text] of originals) fs.writeFileSync(file, text);
    throw error;
  }
}

/**
 * Registers the generated member in the static module that lists its siblings (the cli feature root lists each group module): one import
 * line after the last import and one more entry of the `imports` array of its `@Module`, written `Symbol.register({})` (every module has a module definition). Nothing happens when the member is already listed.
 */
function wire({ beRoot, wire: target, forms, noun, name }: { beRoot: string, wire: { file: string, symbol: string, import: string }, forms: Parameters<typeof fillKnownForms>[1], noun: string, name: string }): void {
  const file = path.join(beRoot, ...target.file.split('/'));
  if (!fs.existsSync(file)) throw new ScaffoldError('HFS_ADD_WIRE_MISSING', `starci app add ${noun} ${name} registers the member in ${target.file}, which does not exist`);
  const fill = (text: string): string => fillKnownForms(text, forms);
  const symbol = fill(target.symbol);
  let text = fs.readFileSync(file, 'utf8');
  if (new RegExp(String.raw`\b${symbol}\b`).test(text)) return;
  // One line as generated, or as the app's Prettier lays a long list out (one member a line, trailing commas): the add re-formats what it writes.
  const array = /@Module\(\{\s*imports: \[([^\]]*)\],?\s*\}\)/.exec(text);
  const lines = text.split('\n');
  const lastImport = lines.map((line) => line.startsWith('import ')).lastIndexOf(true);
  if (!array || lastImport < 0) throw new ScaffoldError('HFS_ADD_WIRE_FAILED', `${target.file} has no \`@Module({ imports: [...] })\` to register ${symbol} in`);
  lines.splice(lastImport + 1, 0, `import { ${symbol} } from "${fill(target.import)}"`);
  const listed = array[1]!.replace(/\s+/g, ' ').trim().replace(/,$/, '');
  text = lines.join('\n').replace(array[0], `@Module({ imports: [${[listed, `${symbol}.register({})`].filter(Boolean).join(', ')}] })`);
  fs.writeFileSync(file, text);
}

/** Adds the patterns, the trigger kind and the opt-in slots of the noun to sides.be of hfs.json, keeping its other content and key order. */
function register({ declarationFile, spec }: { declarationFile: string, spec: { patterns: readonly string[], trigger?: string | null | undefined, optionalSlots: readonly string[] } }): { patterns: string[], kinds: string[] } {
  const declaration = JSON.parse(fs.readFileSync(declarationFile, 'utf8'));
  const be = declaration.sides.be;
  const patterns = [...new Set([...(be.patterns ?? []), ...spec.patterns])].sort(byCodeUnit);
  const kinds = [...new Set([...(be.kinds ?? []), ...(spec.trigger ? [spec.trigger] : [])])].sort(byCodeUnit);
  be.patterns = patterns;
  if (kinds.length) be.kinds = kinds;
  if (spec.optionalSlots.some(slot => !(be.optionalSlots ?? []).includes(slot))) be.optionalSlots = [...new Set([...(be.optionalSlots ?? []), ...spec.optionalSlots])].sort(byCodeUnit);
  fs.writeFileSync(declarationFile, jsonText(declaration));
  return { patterns, kinds };
}
