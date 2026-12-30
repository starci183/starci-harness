// stack-deploy-config.mts - the ONE reader of `environments.<env>/<stack>.deploy` in .starcistacks/application-stacks.yaml (`stacks-deploy-config-invalid`).
// `starci app stack ...` (packages/hfs/stack) normalises the block through it and `starci app check` (rules/stacks-deploy.mts)
// judges the same block through it, so the verbs and the rule can never disagree. Pure given the block and a probe of the app tree.
import { isPlainObject as plain } from '../../engine/plain-object.mjs';
import { closedFields, collector, patternField, treeFile, type Collector, type StackProblem, type TreeProbe } from './stack-config-kit.mjs';
import { list } from '../lib/list.mjs';
import { normalizeIngress, type IngressConfig } from './stack-ingress-config.mjs';
import { DEFAULT_REGISTRY_HOST, type ImagesRegistry, type PullSecret, type PushSecret } from './stack-images-registry.mjs';
import { isUnitId } from '../lib/stack-units.mjs';

// reason: a parsed YAML block; closedFields checks its key set and every value is validated field by field.
type Block = any;

/** What the caller knows of the app tree: file presence below .starcistacks/<env>/<stack>/, the stack's services and the sealed members. */
export interface DeployProbe extends TreeProbe { services?: Set<string>; members?: Set<string>; /** Does a path below the repository root exist (the chart of a k3s environment); absent means unknown, not checked. */ repoExists?: (relative: string) => boolean }

/** The sealed SSH roles of `deploy.remote.sealed`: the member that holds each. */
export interface SealedRoles { ops: string; sshKey: string; knownHosts: string }
export interface RemoteConfig { host: string; releasesBase: string | null; sealed: SealedRoles | null; serverRecipient: string | null }
export interface ImageBuildArgs { values: Record<string, string>; sealed: { member: string; keys: string[] } | null }
/** `runtimePublicEnv`: set (only) by an explicit `runtimePublicEnv: true`, so an image that does not opt in normalises exactly as before. */
/**
 * One image of `deploy.images`: the `app` whose Dockerfile builds it and, optionally, the `image` name it is published under (default the app), so one app can
 * publish several images with different build values (NIVO's `admin` for customers and `admin-control` for its own control environment).
 */
export interface ImageEntry { app: string; image?: string; buildArgs: ImageBuildArgs; runtimePublicEnv?: true }

/** The repository name an image of `deploy.images` is published under: its `image`, else its app. */
export const imageNameOf = (entry: { app: string; image?: string | undefined }): string => entry.image ?? entry.app;
/** One sealed source of a grant; `optional` is set only for an explicit `required: false`, whose member may not be sealed yet (contexts/project/secrets/sealed-form.yaml). */
export interface SourceEntry { member: string; keys: string[] | null; required: boolean; fill: boolean; optional?: true }
export interface GrantEntry { service: string; filePointers: boolean; from: SourceEntry[] }
export interface SettingsEntry { member: string; keys: string[] }
export interface SecretsConfig { grants: GrantEntry[]; settings: SettingsEntry[] }
export interface ServiceEnvironment { files: string[]; values: Record<string, string>; settings: Record<string, { key: string; default: string | null }> }
export interface ConfigEntry { name: string; file: string; env: string }
export interface HttpCheck { name: string; url: string; method: string; body: unknown; status: number; json: Record<string, unknown> | null; contains: unknown; retry: boolean }
export interface ExecCheck { name: string; service: string; command: string[]; stdout: string | null }
export interface VerifyConfig { http: HttpCheck[]; exec: ExecCheck[] }
export interface JobsConfig { service: string; command: string[] }
export interface TaskConfig { service: string; command: string[]; timeoutSeconds: number }
export interface BackupConfig { image: string; keepDays: number; dir: string | null; volumes: Array<{ name: string; volume: string }> }
/** The outcomes of a deploy attempt a notification can be sent for. */
export const NOTIFY_OUTCOMES = ['accepted', 'rolled-back', 'rollback-failed', 'failed', 'refused'] as const;
/** `deploy.notify`: the sealed member and key that hold the webhook URL (https), and the outcomes that are announced. */
export interface NotifyConfig { webhook: { member: string; key: string }; on: string[] }
/** The image registry of an environment: the host, the visibility, and from `images.registry` the namespace, the CI push secret names, the pull secret and the ghcr mirror. */
export interface RegistryConfig { host: string; visibility: string; namespace?: string | undefined; pushSecret?: PushSecret | undefined; pullSecret?: PullSecret | undefined; mirrorGhcr?: true | undefined }
/**
 * `deploy.renamedFrom`: the stack this environment's stack was renamed from (contexts/project/data/runtime-rename.yaml). `stack` is the old stack name, `releasesBase` its
 * release store on the manager (default /srv/<old stack>), `volumes` maps each new volume of this environment to the old volume its data is copied from.
 */
export interface RenamedFrom { stack: string; releasesBase: string; volumes: Record<string, string> }
/**
 * `deploy.dbUpgrade`: the database volume of a Postgres major upgrade that keeps the stack name (contexts/project/data/postgres-volumes.yaml). `volumes` maps the new volume
 * (one of `deploy.volumes`, the one the stack source mounts as the database data directory) to the old volume `stack db-upgrade` restores it from.
 */
export interface DbUpgrade { volumes: Record<string, string> }

/** One Kubernetes Secret the k3s deploy makes from the keys of a sealed member (the value never leaves memory: it goes to `kubectl apply` on stdin). */
export interface K3sSecret { name: string; member: string; keys: string[] }
/** The kind of one declared argument of a k3s command: `token` (^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$, a username or an id) or `text` (letters, marks, digits, space, . _ -; a display name). */
export type K3sCommandArgKind = 'token' | 'text';
/**
 * One named one-shot command of a k3s environment (`deploy.k3s.commands.<name>`, run by `starci app stack run-command`): `argv` is fixed in the repository and
 * runs inside `deployment` (its `container`, else the default one) by `kubectl exec -i`; only the declared `args` come from the caller, each as `--<name> <value>`,
 * two separate argv entries. `stdin: generated-password` is the one input source: the server makes a password, pipes it on the command's stdin, and returns it
 * only encrypted with age to `recipients`. A command that reads no password declares neither: nothing is made, stored or sent (`stdin` null, no recipients).
 */
export interface K3sCommand { deployment: string; container: string | null; argv: string[]; args: Record<string, K3sCommandArgKind>; stdin: 'generated-password' | null; recipients: string[] }
/** One reachability probe of `stack preflight`, run from inside the cluster before the images are built: an HTTP(S) `url` (2xx or 3xx) or a TCP `tcp` `host:port`. */
export interface K3sProbe { name: string; url: string | null; tcp: string | null }
/**
 * `deploy.k3s.preflight`: what `starci app stack preflight` probes from inside the cluster besides what it always checks (the render, the Secrets the rendered
 * manifests reference, the server tools): `probes` each run in a short pod of the digest-pinned `image` (a busybox-like image with `wget` and `nc`).
 */
export interface K3sPreflight { image: string | null; probes: K3sProbe[] }
/**
 * `deploy.k3s.seed`: what the seed step of a k3s deploy runs in (stack/k3s-seed.mts). `cronJob` is a CronJob of the release whose pod runs the cli image:
 * the seed pod copies its template (image, environment, Secrets) and runs the app commands of the seeds; `database` is the StatefulSet that holds the
 * receipts; `memory` is the seed pod's own limit, which holds the content of a pinned standard, else the CronJob's.
 */
export interface K3sSeed { cronJob: string; database: string; memory: string | null }
/**
 * `deploy.k3s` (contexts/release/target/k3s-declare.yaml): where and how a k3s environment is installed. `chart` is a path from the repository root, `values` the value files
 * below `.starcistacks/<env>/<stack>/infra/k3s/`; the verbs run `helm upgrade --install --atomic` of `release` in `namespace` on the server named by `remote`.
 */
export interface K3sConfig {
  namespace: string; release: string; chart: string; values: string[]; timeoutSeconds: number; kubeconfig: string; sudo: boolean; secrets: K3sSecret[];
  /** The named one-shot commands of `deploy.k3s.commands` (empty when none). */
  commands: Record<string, K3sCommand>;
  /** `deploy.k3s.preflight` (no probe and no image when none is declared). */
  preflight: K3sPreflight;
  /** `deploy.k3s.seed`, or null when it is not declared. */
  seed: K3sSeed | null;
  /** The environment names its server in `deploy.remote`: only then do the verbs that reach the server (deploy, verify, status, rollback) run; without it the
   *  release is rolled by hand on the server from what `stack render` writes. */
  remote: boolean;
}

/** The normalised `deploy` block. */
export interface DeployConfig {
  /** deploy.kind: swarm (the default) or k3s (runtime: k3s, `k3s` below). */
  kind: 'swarm' | 'k3s';
  stack: string;
  remote: RemoteConfig;
  images: Record<string, ImageEntry>;
  volumes: string[];
  secrets: SecretsConfig;
  environment: Record<string, ServiceEnvironment>;
  configs: ConfigEntry[];
  passEnv: string[];
  /** deploy.auto: a green release tag deploys here by itself. */
  auto: boolean;
  /** deploy.approval: none, or reviewers set on the GitHub Environment. */
  approval: 'none' | 'reviewers';
  /** deploy.custody: environment (the jobs bind the GitHub Environment and read its SOPS_AGE_KEY), or ci-key (unbound, the repository's CI key). */
  custody: 'environment' | 'ci-key';
  /** deploy.platforms: the platforms the images are built for (default linux/amd64). */
  platforms: string[];
  verify: VerifyConfig;
  jobs: JobsConfig | null;
  tasks: Record<string, TaskConfig>;
  postDeploy: string[];
  backup: BackupConfig | null;
  /** deploy.notify: one webhook message per deploy outcome; null (off) unless declared. */
  notify: NotifyConfig | null;
  ingress: IngressConfig | null;
  registry: RegistryConfig;
  /** deploy.renamedFrom: present only when declared, so a project without it normalises exactly as before. */
  renamedFrom?: RenamedFrom | undefined;
  /** deploy.dbUpgrade: present only when declared. */
  dbUpgrade?: DbUpgrade | undefined;
  /** deploy.k3s: present exactly when kind is k3s. */
  k3s?: K3sConfig | undefined;
}

/** What `normalizeDeploy` returns: the config (null when a problem was found) and every problem. */
export interface DeployResult { config: DeployConfig | null; problems: StackProblem[] }

/** One component-to-app tie of a stack declaration. */
export interface DeployImageTie { environment: string; service: string; app: string }

export const DEPLOY_CONFIG_CODE = 'STACKS_DEPLOY_CONFIG_INVALID';
/** A sealed member, or a key of one, the declaration names and the environment has not sealed (yet). */
export const SEALED_MEMBER_MISSING = 'STACKS_SEALED_MEMBER_MISSING';
/** A grant source declared `required: false` whose member the environment has not sealed yet: rendered without it, reported, never blocking. */
export const SEALED_MEMBER_PENDING = 'STACKS_SEALED_MEMBER_PENDING';

/** One grant source left out of the render because its member is not sealed yet. */
export interface PendingSource { service: string; member: string; keys: string[] | null }

/**
 * Splits the grants into what the render opens and what waits for its member: a source marked `optional` (an explicit `required: false`) whose member
 * is not among the sealed `members` is left out (a grant left with no source goes), and is returned in `pending`. Every other source is kept as it is.
 */
export function pendingOf<G extends { service: string; from: Array<{ member: string; keys: string[] | null; optional?: true }> }>(grants: G[], members: Set<string>): { grants: G[]; pending: PendingSource[] } {
  const pending: PendingSource[] = [];
  const kept = grants.flatMap((grant) => {
    const from = grant.from.filter((source) => {
      if (source.optional !== true || members.has(source.member)) return true;
      pending.push({ service: grant.service, member: source.member, keys: source.keys });
      return false;
    });
    if (from.length === grant.from.length) return [grant];
    return from.length === 0 ? [] : [{ ...grant, from }];
  });
  return { grants: kept, pending };
}

export const NAME = /^[a-z][a-z0-9-]*$/u;
export const KEY = /^[A-Z][A-Z0-9_]*$/u;
const VOLUME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/u;
const HOST_ALIAS = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const REMOTE_BASE = /^\/[A-Za-z0-9._/-]+$/u;
const AGE_RECIPIENT = /^age1[a-z0-9]+$/u;
const HTTP_URL = /^https?:\/\/[^\s]+$/u;
const PINNED_HELPER_IMAGE = /^[a-z0-9./_-]+(?::[A-Za-z0-9._-]+)?@sha256:(?!0{64}$)[0-9a-f]{64}$/u;
const ARGUMENT = /^[A-Za-z0-9_@%+=:,./-]+$/u;
const UPPER_ENV = KEY;

const FIELDS = {
  k3s: ['namespace', 'release', 'chart', 'values', 'timeoutSeconds', 'kubeconfig', 'sudo', 'secrets', 'commands', 'preflight', 'seed'],
  k3sSeed: ['cronJob', 'database', 'memory'],
  k3sPreflight: ['image', 'probes'],
  k3sProbe: ['name', 'url', 'tcp'],
  k3sSecret: ['name', 'member', 'keys'],
  k3sCommand: ['deployment', 'container', 'argv', 'args', 'stdin', 'recipients'],
  deploy: ['kind', 'k3s', 'stack', 'remote', 'images', 'volumes', 'secrets', 'environment', 'configs', 'passEnv', 'auto', 'dispatch', 'approval', 'custody', 'platforms', 'postDeploy', 'verify', 'jobs', 'tasks', 'backup', 'notify', 'ingress', 'registry', 'renamedFrom', 'dbUpgrade'],
  remote: ['host', 'releasesBase', 'sealed', 'serverRecipient'],
  image: ['app', 'image', 'buildArgs', 'runtimePublicEnv'],
  buildArgs: ['values', 'sealed'],
  secrets: ['grants', 'settings'],
  grant: ['service', 'filePointers', 'from'],
  source: ['member', 'keys', 'required', 'fill'],
  settings: ['member', 'keys'],
  environment: ['files', 'values', 'settings'],
  setting: ['key', 'default'],
  config: ['name', 'file', 'env'],
  verify: ['http', 'exec'],
  http: ['name', 'url', 'method', 'body', 'status', 'json', 'contains', 'retry'],
  exec: ['name', 'service', 'command', 'stdout'],
  jobs: ['service', 'command'],
  task: ['service', 'command', 'timeoutSeconds'],
  backup: ['image', 'keepDays', 'dir', 'volumes'],
  backupVolume: ['name', 'volume'],
  registry: ['host', 'visibility'],
  notify: ['webhook', 'on'],
  webhook: ['member', 'key'],
  renamedFrom: ['stack', 'releasesBase', 'volumes'],
  dbUpgrade: ['volumes'],
};

const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

const APPROVALS = ['none', 'reviewers'];
const CUSTODIES = ['environment', 'ci-key'];

/** `deploy.custody`, default environment; required reviewers live on a GitHub Environment, so ci-key refuses approval reviewers. */
function custody(c: Collector, value: unknown, approval: string): DeployConfig['custody'] {
  const chosen = choice(c, 'deploy.custody', value, CUSTODIES, 'environment') as DeployConfig['custody'];
  if (chosen === 'ci-key' && approval === 'reviewers') c.problem('deploy.custody', 'ci-key binds no GitHub Environment, so it has no required reviewers: use approval none, or custody environment');
  return chosen;
}
const PLATFORMS = ['linux/amd64', 'linux/arm64'];

function flag(c: Collector, at: string, value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') c.problem(at, 'must be true or false');
  return value === true;
}

function choice(c: Collector, at: string, value: unknown, allowed: readonly string[], fallback: string): string {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !allowed.includes(value)) { c.problem(at, `must be one of ${allowed.join(', ')}`); return fallback; }
  return value;
}

/** `deploy.platforms`: the platforms the images are built for, default linux/amd64 (the VPS's architecture). */
function platforms(c: Collector, value: unknown): string[] {
  if (value === undefined) return ['linux/amd64'];
  if (!Array.isArray(value) || value.length === 0 || new Set(value).size !== value.length || value.some((item) => typeof item !== 'string' || !PLATFORMS.includes(item))) {
    c.problem('deploy.platforms', `must be a list of ${PLATFORMS.join(' and ')}, each once`);
    return ['linux/amd64'];
  }
  return value as string[];
}

const nameField = (c: Collector, at: string, value: unknown, pattern: RegExp = NAME): boolean => patternField(c, at, value, pattern);

function stringList(c: Collector, at: string, value: unknown, itemPattern: RegExp, { nonEmpty = false }: { nonEmpty?: boolean } = {}): string[] {
  if (!Array.isArray(value) || (nonEmpty && value.length === 0)) { c.problem(at, 'must be a list'); return []; }
  value.forEach((item: unknown, index: number) => { if (typeof item !== 'string' || !itemPattern.test(item)) c.problem(`${at}[${index}]`, `must match ${itemPattern}`); });
  return value;
}

/**
 * `deploy.remote`: the ssh alias, the releases root, the sealed owner-machine session and `serverRecipient`, the public age
 * recipient of the server's own identity that `starci app secret server-key` records.
 */
export function remote(c: Collector, block: Block): RemoteConfig {
  const fallback: RemoteConfig = { host: 'vps', releasesBase: null, sealed: null, serverRecipient: null };
  if (block === undefined) return fallback;
  if (!closedFields(c, 'deploy.remote', block, FIELDS.remote)) return fallback;
  if (block.serverRecipient !== undefined) patternField(c, 'deploy.remote.serverRecipient', block.serverRecipient, AGE_RECIPIENT);
  if (block.host !== undefined) nameField(c, 'deploy.remote.host', block.host, HOST_ALIAS);
  if (block.releasesBase !== undefined && (!REMOTE_BASE.test(String(block.releasesBase)) || String(block.releasesBase).includes('..')))
    c.problem('deploy.remote.releasesBase', 'must be an absolute path without ..');
  let sealed: SealedRoles | null = null;
  // One member holds VPS_HOST, VPS_USER, privateKey and knownHosts (`sealed: vps`); it plays all three SSH roles of the transport.
  if (typeof block.sealed === 'string') {
    nameField(c, 'deploy.remote.sealed', block.sealed);
    const member: string = block.sealed;
    sealed = { ops: member, sshKey: member, knownHosts: member };
  } else if (block.sealed !== undefined) {
    c.problem('deploy.remote.sealed', 'names one member holding VPS_HOST, VPS_USER, privateKey and knownHosts (sealed: vps); fold a member per role into it with starci app secret split --env <env> <member> --group <KEY>=vps --into-existing --execute');
  }
  return { host: block.host ?? 'vps', releasesBase: block.releasesBase ?? null, sealed, serverRecipient: block.serverRecipient ?? null };
}

function imageBuildArgs(c: Collector, at: string, block: Block, members: Set<string>): ImageBuildArgs {
  const out: ImageBuildArgs = { values: {}, sealed: null };
  if (block === undefined) return out;
  if (!closedFields(c, at, block, FIELDS.buildArgs)) return out;
  for (const [key, value] of Object.entries(block.values ?? {})) {
    if (!KEY.test(key) || typeof value !== 'string') c.problem(`${at}.values.${key}`, 'must be KEY: "string"');
    else out.values[key] = value;
  }
  if (block.sealed !== undefined && closedFields(c, `${at}.sealed`, block.sealed, FIELDS.settings)) {
    memberRef(c, `${at}.sealed.member`, block.sealed.member, members);
    out.sealed = { member: block.sealed.member, keys: stringList(c, `${at}.sealed.keys`, block.sealed.keys, KEY, { nonEmpty: true }) };
  }
  return out;
}

/**
 * One image per sha. Next.js inlines every NEXT_PUBLIC_* read at build time, so a public URL
 * baked into the image ties it to one environment. An image that declares `runtimePublicEnv: true` keeps its NEXT_PUBLIC_* build values out of the
 * build: images.yml and `stack build-args` pass only the other keys, and the deploy hands the public ones to the service as runtime environment
 * (render.mts), where the app's server renders them into `window.__ENV` (@starci/next-data publicEnv). Without the opt-in both halves are what they were.
 */
export const RUNTIME_PUBLIC_KEY = /^NEXT_PUBLIC_[A-Z0-9_]+$/u;

// reason: read both from a normalised entry and from the raw YAML entry sync reads; only the fields below are touched, each checked
type ImageArgsSource = { runtimePublicEnv?: unknown; buildArgs?: any } | null | undefined;

/** The part of `buildArgs` whose keys `keep` accepts; a sealed member none of whose keys is kept is left out. */
function splitArgs(entry: ImageArgsSource, keep: (key: string) => boolean): ImageBuildArgs {
  const args = plain(entry?.buildArgs) ? entry?.buildArgs : {};
  const values = Object.fromEntries(Object.entries(plain(args.values) ? args.values : {}).filter(([key]) => keep(key))) as Record<string, string>;
  const sealed = plain(args.sealed) ? { member: args.sealed.member, keys: (Array.isArray(args.sealed.keys) ? args.sealed.keys : []).filter((key: unknown) => typeof key === 'string' && keep(key)) } : null;
  return { values, sealed: sealed !== null && sealed.keys.length > 0 ? sealed : null };
}

/** The build values an image is built with: `buildArgs` itself, or without the NEXT_PUBLIC_* keys when the image declares `runtimePublicEnv: true`. */
export function buildTimeArgs(entry: ImageArgsSource): ImageBuildArgs {
  if (entry?.runtimePublicEnv !== true) return entry?.buildArgs ?? { values: {}, sealed: null };
  return splitArgs(entry, (key) => !RUNTIME_PUBLIC_KEY.test(key));
}

/** The NEXT_PUBLIC_* build values the deploy passes to the service at runtime instead; none without `runtimePublicEnv: true`. */
export function runtimePublicArgs(entry: ImageArgsSource): ImageBuildArgs {
  if (entry?.runtimePublicEnv !== true) return { values: {}, sealed: null };
  return splitArgs(entry, (key) => RUNTIME_PUBLIC_KEY.test(key));
}

function memberRef(c: Collector, at: string, member: unknown, members: Set<string>): void {
  if (!nameField(c, at, member)) return;
  // A member the declaration names but the environment has not sealed yet is a finding of its own, so a pending cutover (contexts/project/cutover/cutover-tolerated.yaml) can report it.
  if (members.size > 0 && !members.has(member as string)) c.problem(at, `sealed member ${member} has no .starcistacks/<env>/<stack>/secrets/${member}.enc`, SEALED_MEMBER_MISSING);
}

function images(c: Collector, block: Block, services: Set<string>, members: Set<string>): Record<string, ImageEntry> {
  const out: Record<string, ImageEntry> = {};
  if (block === undefined) return out;
  if (!plain(block)) { c.problem('deploy.images', 'must be a mapping of service to image'); return out; }
  for (const [service, entry] of Object.entries(block) as Array<[string, Block]>) {
    const at = `deploy.images.${service}`;
    nameField(c, at, service);
    if (services.size > 0 && !services.has(service)) c.problem(at, `${service} is not a service of the stack source`);
    if (!closedFields(c, at, entry, FIELDS.image)) continue;
    nameField(c, `${at}.app`, entry.app);
    if (entry.image !== undefined && nameField(c, `${at}.image`, entry.image) && entry.image === entry.app) c.problem(`${at}.image`, `names the app itself: leave image out (an image is published under its app's name by default)`);
    const runtimePublic = flag(c, `${at}.runtimePublicEnv`, entry.runtimePublicEnv, false);
    out[service] = { app: entry.app, ...(typeof entry.image === 'string' ? { image: entry.image } : {}), buildArgs: imageBuildArgs(c, `${at}.buildArgs`, entry.buildArgs, members), ...(runtimePublic ? { runtimePublicEnv: true as const } : {}) };
  }
  // One published name is one build: two services of the same name must build it the same way, and a variant's name is no other image's app.
  const byName = new Map<string, [string, ImageEntry]>();
  const apps = new Set(Object.values(out).map((entry) => entry.app));
  for (const [service, entry] of Object.entries(out)) {
    const name = imageNameOf(entry);
    if (entry.image !== undefined && apps.has(entry.image)) c.problem(`deploy.images.${service}.image`, `${entry.image} is the app of another image: a variant takes a name no app has`);
    const first = byName.get(name);
    if (first === undefined) byName.set(name, [service, entry]);
    else if (first[1].app !== entry.app || JSON.stringify(buildTimeArgs(first[1])) !== JSON.stringify(buildTimeArgs(entry))) c.problem(`deploy.images.${service}`, `publishes the image ${name} as ${first[0]} does, built differently: give one of them its own image name`);
  }
  return out;
}

function sourceEntry(c: Collector, at: string, entry: Block, members: Set<string>): SourceEntry | null {
  if (!closedFields(c, at, entry, FIELDS.source)) return null;
  // An explicit `required: false` source may name a member the environment has not sealed yet: the render leaves it out and app check reports it
  // (STACKS_SEALED_MEMBER_PENDING, report only), so a grant can land before its key is sealed. A source that omits `required` still refuses.
  if (entry.required === false) nameField(c, `${at}.member`, entry.member);
  else memberRef(c, `${at}.member`, entry.member, members);
  const keys = entry.keys === undefined ? null : stringList(c, `${at}.keys`, entry.keys, KEY, { nonEmpty: true });
  for (const flag of ['required', 'fill']) if (entry[flag] !== undefined && typeof entry[flag] !== 'boolean') c.problem(`${at}.${flag}`, 'must be true or false');
  if (entry.required === true && keys === null) c.problem(`${at}.required`, 'needs an explicit keys list');
  return { member: entry.member, keys, required: entry.required === true, fill: entry.fill === true, ...(entry.required === false ? { optional: true as const } : {}) };
}

function grants(c: Collector, block: Block, services: Set<string>, members: Set<string>): GrantEntry[] {
  const out: GrantEntry[] = [];
  list(block).forEach((grant: Block, index: number) => {
    const at = `deploy.secrets.grants[${index}]`;
    if (!closedFields(c, at, grant, FIELDS.grant)) return;
    nameField(c, `${at}.service`, grant.service);
    if (services.size > 0 && !services.has(grant.service)) c.problem(`${at}.service`, `${grant.service} is not a service of the stack source`);
    if (grant.filePointers !== undefined && typeof grant.filePointers !== 'boolean') c.problem(`${at}.filePointers`, 'must be true or false');
    if (!Array.isArray(grant.from) || grant.from.length === 0) { c.problem(`${at}.from`, 'must list at least one sealed source'); return; }
    const from = grant.from.map((entry: Block, at2: number) => sourceEntry(c, `${at}.from[${at2}]`, entry, members)).filter((item: SourceEntry | null): item is SourceEntry => Boolean(item));
    out.push({ service: grant.service, filePointers: grant.filePointers === true, from });
  });
  return out;
}

/**
 * `deploy.secrets.settings`: one `{ member, keys }` or a list of them, one per member whose plain one-line values the stack
 * interpolates; a key named by two entries is refused, so every setting has one source.
 */
function secretSettings(c: Collector, block: Block, members: Set<string>): SettingsEntry[] {
  if (block === undefined) return [];
  const entries = Array.isArray(block) ? block : [block];
  const seen = new Set<string>();
  return entries.flatMap((entry: Block, index: number): SettingsEntry[] => {
    const at = Array.isArray(block) ? `deploy.secrets.settings[${index}]` : 'deploy.secrets.settings';
    if (!closedFields(c, at, entry, FIELDS.settings)) return [];
    memberRef(c, `${at}.member`, entry.member, members);
    const keys = stringList(c, `${at}.keys`, entry.keys, KEY, { nonEmpty: true });
    for (const key of keys) {
      if (seen.has(key)) c.problem(`${at}.keys`, `${key} is named by another settings entry`);
      seen.add(key);
    }
    return [{ member: entry.member, keys }];
  });
}

function secrets(c: Collector, block: Block, services: Set<string>, members: Set<string>): SecretsConfig {
  if (block === undefined) return { grants: [], settings: [] };
  if (!closedFields(c, 'deploy.secrets', block, FIELDS.secrets)) return { grants: [], settings: [] };
  if (block.grants !== undefined && !Array.isArray(block.grants)) c.problem('deploy.secrets.grants', 'must be a list');
  return { grants: grants(c, block.grants, services, members), settings: secretSettings(c, block.settings, members) };
}

function serviceEnvironment(c: Collector, at: string, entry: Block, probe: DeployProbe): ServiceEnvironment {
  const out: ServiceEnvironment = { files: [], values: {}, settings: {} };
  if (!closedFields(c, at, entry, FIELDS.environment)) return out;
  list<string>(entry.files).forEach((file: string, index: number) => { treeFile(c, `${at}.files[${index}]`, file, probe); out.files.push(file); });
  for (const [key, value] of Object.entries(entry.values ?? {})) {
    if (!UPPER_ENV.test(key) || typeof value !== 'string') c.problem(`${at}.values.${key}`, 'must be KEY: "string"');
    else out.values[key] = value;
  }
  for (const [key, setting] of Object.entries(entry.settings ?? {}) as Array<[string, Block]>) {
    if (!UPPER_ENV.test(key)) { c.problem(`${at}.settings.${key}`, `the environment name must match ${UPPER_ENV}`); continue; }
    if (!closedFields(c, `${at}.settings.${key}`, setting, FIELDS.setting) || !nameField(c, `${at}.settings.${key}.key`, setting.key, KEY)) continue;
    out.settings[key] = { key: setting.key, default: setting.default === undefined ? null : String(setting.default) };
  }
  return out;
}

function environmentBlock(c: Collector, block: Block, services: Set<string>, probe: DeployProbe): Record<string, ServiceEnvironment> {
  const out: Record<string, ServiceEnvironment> = {};
  if (block === undefined) return out;
  if (!plain(block)) { c.problem('deploy.environment', 'must be a mapping of service to environment'); return out; }
  for (const [service, entry] of Object.entries(block)) {
    if (services.size > 0 && !services.has(service)) c.problem(`deploy.environment.${service}`, `${service} is not a service of the stack source`);
    out[service] = serviceEnvironment(c, `deploy.environment.${service}`, entry, probe);
  }
  return out;
}

function configs(c: Collector, block: Block, probe: DeployProbe): ConfigEntry[] {
  const out: ConfigEntry[] = [];
  list(block).forEach((entry: Block, index: number) => {
    const at = `deploy.configs[${index}]`;
    if (!closedFields(c, at, entry, FIELDS.config)) return;
    nameField(c, `${at}.name`, entry.name);
    nameField(c, `${at}.env`, entry.env, KEY);
    treeFile(c, `${at}.file`, entry.file, probe);
    out.push({ name: entry.name, file: entry.file, env: entry.env });
  });
  const seen = new Set<string>();
  for (const entry of out) {
    if (seen.has(entry.name)) c.problem('deploy.configs', `config name ${entry.name} is declared twice`);
    seen.add(entry.name);
  }
  return out;
}

function httpChecks(c: Collector, block: Block): HttpCheck[] {
  return list(block).flatMap((entry: Block, index: number): HttpCheck[] => {
    const at = `deploy.verify.http[${index}]`;
    if (!closedFields(c, at, entry, FIELDS.http)) return [];
    if (!text(entry.name)) c.problem(`${at}.name`, 'must be a non-empty string');
    if (!HTTP_URL.test(String(entry.url))) c.problem(`${at}.url`, 'must be an http(s) URL');
    if (entry.method !== undefined && !['GET', 'POST'].includes(entry.method)) c.problem(`${at}.method`, 'must be GET or POST');
    if (entry.status !== undefined && !(Number.isInteger(entry.status) && entry.status >= 100 && entry.status <= 599)) c.problem(`${at}.status`, 'must be an HTTP status code');
    if (entry.json !== undefined && !plain(entry.json)) c.problem(`${at}.json`, 'must be a mapping of expected fields');
    return [{ name: entry.name, url: entry.url, method: entry.method ?? 'GET', body: entry.body ?? null, status: entry.status ?? 200, json: entry.json ?? null, contains: entry.contains ?? null, retry: entry.retry === true }];
  });
}

function command(c: Collector, at: string, value: unknown): string[] {
  const items = stringList(c, at, value, ARGUMENT, { nonEmpty: true });
  return items;
}

function execChecks(c: Collector, block: Block, services: Set<string>): ExecCheck[] {
  return list(block).flatMap((entry: Block, index: number): ExecCheck[] => {
    const at = `deploy.verify.exec[${index}]`;
    if (!closedFields(c, at, entry, FIELDS.exec)) return [];
    if (!text(entry.name)) c.problem(`${at}.name`, 'must be a non-empty string');
    nameField(c, `${at}.service`, entry.service);
    if (services.size > 0 && !services.has(entry.service)) c.problem(`${at}.service`, `${entry.service} is not a service of the stack source`);
    if (entry.stdout !== undefined) try { new RegExp(entry.stdout, 'u'); } catch { c.problem(`${at}.stdout`, 'must be a valid regular expression'); }
    return [{ name: entry.name, service: entry.service, command: command(c, `${at}.command`, entry.command), stdout: entry.stdout ?? null }];
  });
}

function verify(c: Collector, block: Block, services: Set<string>): VerifyConfig {
  if (block === undefined) return { http: [], exec: [] };
  if (!closedFields(c, 'deploy.verify', block, FIELDS.verify)) return { http: [], exec: [] };
  return { http: httpChecks(c, block.http), exec: execChecks(c, block.exec, services) };
}

function jobs(c: Collector, block: Block, services: Set<string>): JobsConfig | null {
  if (block === undefined) return null;
  if (!closedFields(c, 'deploy.jobs', block, FIELDS.jobs)) return null;
  nameField(c, 'deploy.jobs.service', block.service);
  if (services.size > 0 && !services.has(block.service)) c.problem('deploy.jobs.service', `${block.service} is not a service of the stack source`);
  return { service: block.service, command: command(c, 'deploy.jobs.command', block.command) };
}

const TASK_NAME = /^[a-z][a-z0-9-]{0,40}$/u;
/** The seconds a post-deploy task may run before the deploy counts it failed and rolls back. */
const DEFAULT_TASK_TIMEOUT_SECONDS = 600;

/** The one-off commands (`starci app stack task <name>`): name -> { service, command }, each run inside a running task of the service. */
function tasksOf(c: Collector, block: Block, services: Set<string>): Record<string, TaskConfig> {
  if (block === undefined) return {};
  if (!plain(block)) { c.problem('deploy.tasks', 'must be a mapping'); return {}; }
  const out: Record<string, TaskConfig> = {};
  for (const [name, entry] of Object.entries(block) as Array<[string, Block]>) {
    const at = `deploy.tasks.${name}`;
    if (!TASK_NAME.test(name)) c.problem(at, `the task name must match ${TASK_NAME}`);
    if (!closedFields(c, at, entry, FIELDS.task)) continue;
    nameField(c, `${at}.service`, entry.service);
    if (services.size > 0 && !services.has(entry.service)) c.problem(`${at}.service`, `${entry.service} is not a service of the stack source`);
    if (entry.timeoutSeconds !== undefined && !(Number.isInteger(entry.timeoutSeconds) && entry.timeoutSeconds >= 1 && entry.timeoutSeconds <= 3600)) c.problem(`${at}.timeoutSeconds`, 'must be a whole number of seconds from 1 to 3600');
    out[name] = { service: entry.service, command: command(c, `${at}.command`, entry.command), timeoutSeconds: entry.timeoutSeconds ?? DEFAULT_TASK_TIMEOUT_SECONDS };
  }
  return out;
}

/** The release tasks that run after convergence and before verification: a unique list of declared task names, in run order. */
function postDeploy(c: Collector, block: Block, declared: Record<string, TaskConfig>): string[] {
  if (block === undefined) return [];
  if (!Array.isArray(block)) { c.problem('deploy.postDeploy', 'must be a list of declared task names'); return []; }
  block.forEach((name: unknown, index: number) => {
    const at = `deploy.postDeploy[${index}]`;
    if (typeof name !== 'string' || !Object.hasOwn(declared, name)) c.problem(at, 'must name a task declared under deploy.tasks');
    else if (block.indexOf(name) !== index) c.problem(at, `${name} is listed twice`);
  });
  return block;
}

const REGISTRY_HOST = /^[a-z0-9][a-z0-9.-]*(?::\d{1,5})?$/u;
const VISIBILITY = ['public', 'private'];

/**
 * The image registry: host and the visibility the app's packages are meant to have (default public, the canon scaffold writes it and the app owns it afterwards).
 * The top-level `images.registry` (stack-images-registry.mts) is the app's default: its host, namespace, secrets and mirror apply unless this block names its own host;
 * with neither, ghcr.io.
 */
export function registry(c: Collector, block: Block, declared: ImagesRegistry | null = null): RegistryConfig {
  const fallback: RegistryConfig = declared === null ? { host: DEFAULT_REGISTRY_HOST, visibility: 'public' } : {
    host: declared.host, visibility: declared.visibility,
    ...(declared.namespace === null ? {} : { namespace: declared.namespace }),
    ...(declared.pushSecret === null ? {} : { pushSecret: declared.pushSecret }),
    ...(declared.pullSecret === null ? {} : { pullSecret: declared.pullSecret }),
    ...(declared.mirrorGhcr ? { mirrorGhcr: true as const } : {}),
  };
  if (block === undefined) return fallback;
  if (!closedFields(c, 'deploy.registry', block, FIELDS.registry)) return fallback;
  if (block.host !== undefined) patternField(c, 'deploy.registry.host', block.host, REGISTRY_HOST);
  if (block.visibility !== undefined && !VISIBILITY.includes(block.visibility)) c.problem('deploy.registry.visibility', `must be one of ${VISIBILITY.join(', ')}`);
  // An own host replaces the declared registry as a whole: its namespace and secrets belong to the host they were declared for.
  if (block.host !== undefined && block.host !== fallback.host) return { host: block.host, visibility: block.visibility ?? 'public' };
  return { ...fallback, visibility: block.visibility ?? fallback.visibility };
}

function backup(c: Collector, block: Block): BackupConfig | null {
  if (block === undefined) return null;
  if (!closedFields(c, 'deploy.backup', block, FIELDS.backup)) return null;
  if (!PINNED_HELPER_IMAGE.test(String(block.image))) c.problem('deploy.backup.image', 'must be a digest-pinned image reference (no all-zero digest)');
  if (block.keepDays !== undefined && !(Number.isInteger(block.keepDays) && block.keepDays >= 1 && block.keepDays <= 3650)) c.problem('deploy.backup.keepDays', 'must be a whole number of days from 1 to 3650');
  if (block.dir !== undefined && (!REMOTE_BASE.test(String(block.dir)) || String(block.dir).includes('..'))) c.problem('deploy.backup.dir', 'must be an absolute path without ..');
  const volumes = list(block.volumes).flatMap((entry: Block, index: number): Array<{ name: string; volume: string }> => {
    const at = `deploy.backup.volumes[${index}]`;
    if (!closedFields(c, at, entry, FIELDS.backupVolume)) return [];
    nameField(c, `${at}.name`, entry.name);
    nameField(c, `${at}.volume`, entry.volume, VOLUME);
    return [{ name: entry.name, volume: entry.volume }];
  });
  if (volumes.length === 0) c.problem('deploy.backup.volumes', 'must list at least one volume');
  return { image: block.image, keepDays: block.keepDays ?? 14, dir: block.dir ?? null, volumes };
}

/**
 * `deploy.notify`: off unless declared. The webhook URL is a sealed value (never in the declaration, the log or the journal); the default announces every
 * outcome that changed or tried to change the services (accepted, rolled-back, rollback-failed, failed), and `on` narrows or adds `refused`.
 */
function notify(c: Collector, block: Block, members: Set<string>): NotifyConfig | null {
  if (block === undefined) return null;
  if (!closedFields(c, 'deploy.notify', block, FIELDS.notify)) return null;
  if (!closedFields(c, 'deploy.notify.webhook', block.webhook, FIELDS.webhook)) return null;
  memberRef(c, 'deploy.notify.webhook.member', block.webhook.member, members);
  patternField(c, 'deploy.notify.webhook.key', block.webhook.key, KEY);
  const on = block.on === undefined ? ['accepted', 'rolled-back', 'rollback-failed', 'failed'] : stringList(c, 'deploy.notify.on', block.on, new RegExp(`^(?:${NOTIFY_OUTCOMES.join('|')})$`, 'u'), { nonEmpty: true });
  return { webhook: { member: block.webhook.member, key: block.webhook.key }, on };
}

/**
 * `deploy.renamedFrom`: the old stack (a name other than this stack's), its releases base (absolute, default /srv/<old stack>) and the volume map
 * new -> old: at least one pair, every new volume one this block declares under `volumes`, every old one named once and never a new one.
 */
function renamedFrom(c: Collector, block: Block, stack: string, volumes: string[]): RenamedFrom | null {
  if (block === undefined) return null;
  if (!closedFields(c, 'deploy.renamedFrom', block, FIELDS.renamedFrom)) return null;
  if (nameField(c, 'deploy.renamedFrom.stack', block.stack) && block.stack === stack) c.problem('deploy.renamedFrom.stack', `is this environment's own stack ${stack}: it names the old stack the data comes from`);
  if (block.releasesBase !== undefined && (!REMOTE_BASE.test(String(block.releasesBase)) || String(block.releasesBase).includes('..'))) c.problem('deploy.renamedFrom.releasesBase', 'must be an absolute path without ..');
  const map: Record<string, string> = {};
  if (!plain(block.volumes) || Object.keys(block.volumes).length === 0) c.problem('deploy.renamedFrom.volumes', 'must map at least one new volume to the old volume it is copied from');
  else for (const [next, old] of Object.entries(block.volumes as Record<string, unknown>)) {
    const at = `deploy.renamedFrom.volumes.${next}`;
    if (!VOLUME.test(next)) c.problem(at, `the new volume must match ${VOLUME}`);
    else if (!volumes.includes(next)) c.problem(at, `${next} is not a volume of deploy.volumes`);
    if (typeof old !== 'string' || !VOLUME.test(old)) { c.problem(at, `the old volume must match ${VOLUME}`); continue; }
    if (volumes.includes(old)) c.problem(at, `the old volume ${old} is a volume of this environment`);
    if (Object.values(map).includes(old)) c.problem(at, `the old volume ${old} is named twice`);
    map[next] = old;
  }
  return { stack: String(block.stack), releasesBase: typeof block.releasesBase === 'string' ? block.releasesBase : `/srv/${String(block.stack)}`, volumes: map };
}

/**
 * `deploy.dbUpgrade`: exactly one pair new -> old, the new volume one of `volumes`, the old one a different name (it may stay declared until it is retired).
 */
function dbUpgrade(c: Collector, block: Block, volumes: string[]): DbUpgrade | null {
  if (block === undefined) return null;
  if (!closedFields(c, 'deploy.dbUpgrade', block, FIELDS.dbUpgrade)) return null;
  const entries = plain(block.volumes) ? Object.entries(block.volumes as Record<string, unknown>) : [];
  if (entries.length !== 1) { c.problem('deploy.dbUpgrade.volumes', 'must map the one new database volume to the old volume it is restored from'); return null; }
  const [next, old] = entries[0] as [string, unknown];
  const at = `deploy.dbUpgrade.volumes.${next}`;
  if (!VOLUME.test(next)) c.problem(at, `the new volume must match ${VOLUME}`);
  else if (!volumes.includes(next)) c.problem(at, `${next} is not a volume of deploy.volumes`);
  if (typeof old !== 'string' || !VOLUME.test(old)) { c.problem(at, `the old volume must match ${VOLUME}`); return null; }
  if (old === next) c.problem(at, 'the old volume is the new one: an upgrade restores into a new volume and keeps the old one for rollback');
  return { volumes: { [next]: old } };
}

function ingress(c: Collector, block: Block, probe: DeployProbe): IngressConfig | null {
  if (block === undefined) return null;
  const result = normalizeIngress(block, { probe });
  for (const item of result.problems as StackProblem[]) c.problem(item.at, item.message);
  return result.ingress;
}

/** The deploy fields only a Swarm environment has; a k3s one declares none of them (its chart and values hold what they did). */
const SWARM_ONLY = ['stack', 'volumes', 'secrets', 'environment', 'configs', 'passEnv', 'postDeploy', 'jobs', 'tasks', 'backup', 'notify', 'ingress', 'renamedFrom', 'dbUpgrade'];
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const CHART_PATH = /^[A-Za-z0-9._][A-Za-z0-9._/-]*$/u;
const KUBECONFIG_PATH = /^\/[A-Za-z0-9._/-]+$/u;
const DEFAULT_KUBECONFIG = '/etc/rancher/k3s/k3s.yaml';
const DEFAULT_K3S_TIMEOUT_SECONDS = 600;
/** The tree a k3s environment keeps its value files in, below .starcistacks/<env>/<stack>/. */
export const K3S_TREE = 'infra/k3s/';

function k3sSecrets(c: Collector, block: Block, members: Set<string>): K3sSecret[] {
  if (block === undefined) return [];
  if (!Array.isArray(block)) { c.problem('deploy.k3s.secrets', 'must be a list of Secrets, each { name, member, keys }'); return []; }
  const seen = new Set<string>();
  return block.flatMap((entry: Block, index: number): K3sSecret[] => {
    const at = `deploy.k3s.secrets[${index}]`;
    if (!closedFields(c, at, entry, FIELDS.k3sSecret, 'deploy.k3s.secrets')) return [];
    nameField(c, `${at}.name`, entry.name, DNS_LABEL);
    if (typeof entry.name === 'string' && seen.has(entry.name)) c.problem(`${at}.name`, `the Secret ${entry.name} is declared twice`);
    seen.add(String(entry.name));
    memberRef(c, `${at}.member`, entry.member, members);
    return [{ name: entry.name, member: entry.member, keys: stringList(c, `${at}.keys`, entry.keys, KEY, { nonEmpty: true }) }];
  });
}

/** A Kubernetes object name (DNS-1123 subdomain): what a Deployment is called. */
const DNS_SUBDOMAIN = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/u;
/** The name of a declared command and of a declared argument (its flag is `--<name>`). */
const COMMAND_NAME = /^[a-z][a-z0-9-]{0,62}$/u;
const ARG_NAME = /^[a-z][a-z0-9-]{0,31}$/u;
const ARG_KINDS: readonly K3sCommandArgKind[] = ['token', 'text'];
/** One fixed argv entry of a command: no shell character, no space. */
const COMMAND_ARGV = ARGUMENT;
const MAX_ARGV = 32;
const MAX_ARGS = 8;
const MAX_RECIPIENTS = 16;

/**
 * `deploy.k3s.commands`: `{ <name>: { deployment, container?, argv, args?, stdin?: generated-password, recipients? } }` (`stdin` and `recipients` together or not at all). The argv is fixed here; `args` maps each
 * argument the caller gives to its kind; every recipient is an age public key and appears once.
 */
function k3sCommands(c: Collector, block: Block): Record<string, K3sCommand> {
  if (block === undefined) return {};
  if (!plain(block)) { c.problem('deploy.k3s.commands', 'must map each command name to { deployment, container?, argv, args?, stdin?: generated-password, recipients? }'); return {}; }
  const out: Record<string, K3sCommand> = {};
  for (const [name, entry] of Object.entries(block as Record<string, Block>)) {
    const at = `deploy.k3s.commands.${name}`;
    if (!COMMAND_NAME.test(name)) { c.problem(at, `a command name must match ${COMMAND_NAME}`); continue; }
    if (!closedFields(c, at, entry, FIELDS.k3sCommand, 'deploy.k3s.commands')) continue;
    patternField(c, `${at}.deployment`, entry.deployment, DNS_SUBDOMAIN);
    if (entry.container !== undefined) patternField(c, `${at}.container`, entry.container, DNS_LABEL);
    if (!Array.isArray(entry.argv) || entry.argv.length === 0 || entry.argv.length > MAX_ARGV) c.problem(`${at}.argv`, `must list the command and its fixed arguments, 1 to ${MAX_ARGV} entries`);
    const argv = stringList(c, `${at}.argv`, Array.isArray(entry.argv) ? entry.argv : [], COMMAND_ARGV);
    const args: Record<string, K3sCommandArgKind> = {};
    if (entry.args !== undefined) {
      if (!plain(entry.args) || Object.keys(entry.args).length > MAX_ARGS) c.problem(`${at}.args`, `must map at most ${MAX_ARGS} argument names to their kind (token or text)`);
      else for (const [arg, kind] of Object.entries(entry.args as Record<string, unknown>)) {
        if (!ARG_NAME.test(arg)) c.problem(`${at}.args.${arg}`, `an argument name must match ${ARG_NAME}`);
        else if (typeof kind !== 'string' || !(ARG_KINDS as readonly string[]).includes(kind)) c.problem(`${at}.args.${arg}`, `must be one of ${ARG_KINDS.join(', ')}`);
        else if (argv.includes(`--${arg}`)) c.problem(`${at}.args.${arg}`, `--${arg} is already a fixed entry of argv`);
        else args[arg] = kind as K3sCommandArgKind;
      }
    }
    const password = entry.stdin !== undefined || entry.recipients !== undefined;
    const recipients = password && Array.isArray(entry.recipients) ? entry.recipients : [];
    if (password) {
      if (entry.stdin === undefined) c.problem(`${at}.stdin`, 'recipients are named only for a password: declare `stdin: generated-password` with them, or drop `recipients`');
      else if (entry.stdin !== 'generated-password') c.problem(`${at}.stdin`, 'must be generated-password: the server makes a password, pipes it on stdin and returns it only encrypted to the recipients');
      if (recipients.length === 0 || recipients.length > MAX_RECIPIENTS || new Set(recipients).size !== recipients.length) c.problem(`${at}.recipients`, `must list 1 to ${MAX_RECIPIENTS} distinct age public keys (age1...): only their holders can read the password; a command that reads no password declares neither \`stdin\` nor \`recipients\``);
      stringList(c, `${at}.recipients`, recipients, AGE_RECIPIENT);
    }
    out[name] = { deployment: entry.deployment, container: entry.container ?? null, argv, args, stdin: password ? 'generated-password' : null, recipients };
  }
  return out;
}

/** A probe's name: what its PASS or FAIL line says. */
const PROBE_NAME = /^[a-z][a-z0-9-]{0,62}$/u;
/** A TCP target: a DNS name (a cluster service name, or service.namespace.svc) and a port. */
const TCP_TARGET = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?:[1-9][0-9]{0,4}$/u;
/** An HTTP(S) URL without spaces, quotes or shell characters ($, (, ), ;, !, *). */
const PROBE_URL = /^https?:\/\/[A-Za-z0-9.-]+(?::[0-9]{1,5})?(?:\/[A-Za-z0-9._~%/:@&+,=?-]*)?$/u;
const MAX_PROBES = 16;

/**
 * `deploy.k3s.preflight`: `{ image, probes: [{ name, url } | { name, tcp }] }`. Each probe names one target and exactly one of `url` (an HTTP(S) URL that answers
 * 2xx or 3xx from inside the cluster) and `tcp` (`host:port` that accepts a connection); `image` is the digest-pinned image the probe pod runs, required with a probe.
 */
function k3sPreflight(c: Collector, block: Block): K3sPreflight {
  if (block === undefined) return { image: null, probes: [] };
  if (!closedFields(c, 'deploy.k3s.preflight', block, FIELDS.k3sPreflight, 'deploy.k3s.preflight')) return { image: null, probes: [] };
  const list = block.probes === undefined ? [] : Array.isArray(block.probes) && block.probes.length <= MAX_PROBES ? block.probes as Block[] : (c.problem('deploy.k3s.preflight.probes', `must list at most ${MAX_PROBES} probes`), []);
  const probes: K3sProbe[] = [];
  const names = new Set<string>();
  list.forEach((entry: Block, index: number) => {
    const at = `deploy.k3s.preflight.probes[${index}]`;
    if (!closedFields(c, at, entry, FIELDS.k3sProbe, 'deploy.k3s.preflight.probes')) return;
    if (!patternField(c, `${at}.name`, entry.name, PROBE_NAME)) return;
    if (names.has(entry.name)) { c.problem(`${at}.name`, `${entry.name} is named twice`); return; }
    names.add(entry.name);
    if ((entry.url === undefined) === (entry.tcp === undefined)) { c.problem(at, 'names exactly one of url (an HTTP(S) URL) and tcp (host:port)'); return; }
    if (entry.url !== undefined && !patternField(c, `${at}.url`, entry.url, PROBE_URL)) return;
    if (entry.tcp !== undefined && !patternField(c, `${at}.tcp`, entry.tcp, TCP_TARGET)) return;
    probes.push({ name: entry.name, url: entry.url ?? null, tcp: entry.tcp ?? null });
  });
  if (block.image !== undefined && !PINNED_HELPER_IMAGE.test(String(block.image))) c.problem('deploy.k3s.preflight.image', 'must be a digest-pinned image reference (no all-zero digest)');
  if (probes.length > 0 && block.image === undefined) c.problem('deploy.k3s.preflight.image', 'a probe runs in a pod of this image: name a digest-pinned image that carries wget and nc (a busybox)');
  return { image: typeof block.image === 'string' ? block.image : null, probes };
}

/** A memory quantity of the seed pod, in MiB or GiB. */
const MEMORY = /^[1-9][0-9]{0,4}(?:Mi|Gi)$/u;

/** `deploy.k3s.seed`: `{ cronJob, database, memory? }`, the names as they are in the namespace. */
function k3sSeed(c: Collector, block: Block): K3sSeed | null {
  if (block === undefined) return null;
  if (!closedFields(c, 'deploy.k3s.seed', block, FIELDS.k3sSeed, 'deploy.k3s.seed')) return null;
  patternField(c, 'deploy.k3s.seed.cronJob', block.cronJob, DNS_SUBDOMAIN);
  patternField(c, 'deploy.k3s.seed.database', block.database, DNS_SUBDOMAIN);
  if (block.memory !== undefined) patternField(c, 'deploy.k3s.seed.memory', block.memory, MEMORY);
  return { cronJob: block.cronJob, database: block.database, memory: block.memory ?? null };
}

/**
 * `deploy.k3s`: the namespace, the release (default the namespace), the chart path from the repository root (its Chart.yaml must exist), the value files under
 * infra/k3s/ of the environment (each must exist), the atomic timeout, the kubeconfig on the server, `sudo` and the Secrets made from sealed members.
 */
function k3sBlock(c: Collector, block: Block, probe: DeployProbe, members: Set<string>): K3sConfig | undefined {
  if (block === undefined) { c.problem('deploy.k3s', 'a k3s environment declares deploy.k3s: { namespace, chart, values }'); return undefined; }
  if (!closedFields(c, 'deploy.k3s', block, FIELDS.k3s, 'deploy.k3s')) return undefined;
  nameField(c, 'deploy.k3s.namespace', block.namespace, DNS_LABEL);
  if (block.release !== undefined) nameField(c, 'deploy.k3s.release', block.release, DNS_LABEL);
  if (typeof block.release === 'string' && block.release.length > 53) c.problem('deploy.k3s.release', 'helm release names are at most 53 characters');
  if (patternField(c, 'deploy.k3s.chart', block.chart, CHART_PATH) && (String(block.chart).includes('..') || String(block.chart).endsWith('/'))) c.problem('deploy.k3s.chart', 'must be a path from the repository root without .. or a trailing /');
  else if (typeof block.chart === 'string' && probe.repoExists && !probe.repoExists(`${block.chart}/Chart.yaml`)) c.problem('deploy.k3s.chart', `${block.chart}/Chart.yaml does not exist`);
  const values = Array.isArray(block.values) && block.values.length > 0 ? block.values : (c.problem('deploy.k3s.values', 'must list at least one value file below infra/k3s/'), []);
  values.forEach((file: unknown, index: number) => {
    const at = `deploy.k3s.values[${index}]`;
    treeFile(c, at, file, probe);
    if (typeof file === 'string' && !file.startsWith(K3S_TREE)) c.problem(at, `must be below ${K3S_TREE} (the infra tree of a k3s environment)`);
  });
  if (block.timeoutSeconds !== undefined && !(Number.isInteger(block.timeoutSeconds) && block.timeoutSeconds >= 30 && block.timeoutSeconds <= 3600)) c.problem('deploy.k3s.timeoutSeconds', 'must be a whole number of seconds from 30 to 3600');
  if (block.kubeconfig !== undefined && (!KUBECONFIG_PATH.test(String(block.kubeconfig)) || String(block.kubeconfig).includes('..'))) c.problem('deploy.k3s.kubeconfig', 'must be an absolute path without ..');
  return {
    namespace: block.namespace, release: block.release ?? block.namespace, chart: block.chart, values: values.filter((file: unknown): file is string => typeof file === 'string'),
    timeoutSeconds: block.timeoutSeconds ?? DEFAULT_K3S_TIMEOUT_SECONDS, kubeconfig: block.kubeconfig ?? DEFAULT_KUBECONFIG, sudo: flag(c, 'deploy.k3s.sudo', block.sudo, false), secrets: k3sSecrets(c, block.secrets, members),
    commands: k3sCommands(c, block.commands), preflight: k3sPreflight(c, block.preflight), seed: k3sSeed(c, block.seed), remote: false,
  };
}

/** The deploy block of a k3s environment: the swarm-only fields are refused, `auto: true` needs reviewers and a sealed remote, `remote` is otherwise optional, the rest is read as a Swarm block reads it. */
/** A GitHub login: what `github.actor` holds. */
const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/u;

/**
 * `deploy.dispatch: {actors: [<login>...]}` of a k3s environment: who may deploy it. Every job of
 * k3s-deploy.yml refuses a run that another `github.actor` or `github.triggering_actor` started. Alone, it makes CI deploy only on a manual run
 * dispatched on a release tag by one of `actors`, never on a tag push. With deploy.auto beside it (releases reach prod by
 * themselves), ci.yml also deploys every green release tag that one of `actors` pushed, after the preflight and the images. Like deploy.auto, it
 * needs the Environment (custody environment) and deploy.remote.
 */
function dispatchBlock(c: Collector, block: Block): void {
  const value = block.dispatch;
  if (!plain(value) || Object.keys(value as Block).some((key) => key !== 'actors')) { c.problem('deploy.dispatch', 'must be {actors: [<GitHub login>...]}'); return; }
  const actors = (value as Block)['actors'];
  if (!Array.isArray(actors) || actors.length === 0 || actors.some((actor) => typeof actor !== 'string' || !GITHUB_LOGIN.test(actor))) c.problem('deploy.dispatch.actors', 'must list one or more GitHub logins: the accounts allowed to start the deploy');
  if (block.custody === 'ci-key') c.problem('deploy.dispatch', 'a manual CI deploy runs inside the GitHub Environment (deployment refs restricted to the tags v*): deploy.custody ci-key binds none; use custody environment');
  if (block.remote === undefined) c.problem('deploy.dispatch', 'CI reaches a k3s server over SSH: declare deploy.remote (its CI transport is the sealed member vps-ci of the environment)');
}

function k3sDeploy(c: Collector, block: Block, probe: DeployProbe, members: Set<string>, imagesRegistry: ImagesRegistry | null): DeployConfig {
  for (const key of SWARM_ONLY) if (block[key] !== undefined) c.problem(`deploy.${key}`, 'belongs to a docker-swarm environment: a k3s environment keeps it in its chart and values');
  const k3s = k3sBlock(c, block.k3s, probe, members);
  const checks = verify(c, block.verify, new Set());
  if (checks.exec.length > 0) c.problem('deploy.verify.exec', 'runs a command inside a Swarm task; a k3s environment verifies with deploy.verify.http');
  // CI deploys a k3s environment only from a release tag, inside its GitHub Environment (deployment refs v* tags; required reviewers when approval
  // reviewers, which GitHub Free refuses on a private repository: the gate is then who pushes the tag), over its sealed server (the
  // managed k3s-deploy.yml): auto needs the Environment (deploy.custody environment, never ci-key) and deploy.remote.
  if (block.dispatch !== undefined) dispatchBlock(c, block);
  if (block.auto === true) {
    if (block.custody === 'ci-key') c.problem('deploy.auto', 'CI deploys a k3s environment only inside its GitHub Environment (deployment refs restricted to the tags v*): deploy.custody ci-key binds none; use custody environment');
    if (block.remote === undefined) c.problem('deploy.auto', 'CI reaches a k3s server over SSH: declare deploy.remote (its CI transport is the sealed member vps-ci of the environment, opened with the SOPS_AGE_KEY of its GitHub Environment)');
  }
  const out: DeployConfig = {
    kind: 'k3s', stack: k3s?.release ?? 'k3s', remote: remote(c, block.remote), images: images(c, block.images, new Set(), members), volumes: [], secrets: { grants: [], settings: [] },
    environment: {}, configs: [], passEnv: [], auto: flag(c, 'deploy.auto', block.auto, false), approval: choice(c, 'deploy.approval', block.approval, APPROVALS, 'none') as DeployConfig['approval'],
    custody: custody(c, block.custody, block.approval), platforms: platforms(c, block.platforms), verify: checks, jobs: null, tasks: {}, postDeploy: [], backup: null, notify: null,
    ingress: null, registry: registry(c, block.registry, imagesRegistry),
  };
  if (k3s) out.k3s = { ...k3s, remote: block.remote !== undefined };
  return out;
}

/**
 * Validates and normalises one `deploy` block.
 *   probe.exists(rel)  does a file exist below .starcistacks/<env>/<stack>/ ?
 *   probe.services     the service names of the committed stack source (empty set = unknown, service references are not checked)
 *   probe.members      the sealed member slugs of .starcistacks/<env>/<stack>/secrets (empty set = unknown)
 * Returns { config, problems } ; config is null when a problem was found.
 */
export function normalizeDeploy(block: Block, { project, probe, imagesRegistry = null }: { project: string; probe: DeployProbe; imagesRegistry?: ImagesRegistry | null }): DeployResult {
  const c = collector();
  if (!closedFields(c, 'deploy', block, FIELDS.deploy)) return { config: null, problems: c.problems };
  if (block.kind !== undefined && block.kind !== 'swarm' && block.kind !== 'k3s') c.problem('deploy.kind', 'must be swarm (the default) or k3s');
  const services = probe.services ?? new Set();
  const members = probe.members ?? new Set();
  if (block.kind === 'k3s') {
    const k3sConfig = k3sDeploy(c, block, probe, members, imagesRegistry);
    return { config: c.problems.length === 0 ? k3sConfig : null, problems: c.problems };
  }
  if (block.k3s !== undefined) c.problem('deploy.k3s', 'belongs to a k3s environment: declare deploy.kind: k3s');
  if (block.dispatch !== undefined) c.problem('deploy.dispatch', 'belongs to a k3s environment (k3s-deploy.yml); a Swarm environment deploys by stack-deploy.yml');
  if (block.stack !== undefined) nameField(c, 'deploy.stack', block.stack);
  const tasks = tasksOf(c, block.tasks, services);
  const config: DeployConfig = {
    kind: 'swarm',
    stack: block.stack ?? project,
    remote: remote(c, block.remote),
    images: images(c, block.images, services, members),
    volumes: block.volumes === undefined ? [] : stringList(c, 'deploy.volumes', block.volumes, VOLUME),
    secrets: secrets(c, block.secrets, services, members),
    environment: environmentBlock(c, block.environment, services, probe),
    configs: configs(c, block.configs, probe),
    passEnv: block.passEnv === undefined ? [] : stringList(c, 'deploy.passEnv', block.passEnv, KEY),
    auto: flag(c, 'deploy.auto', block.auto, false),
    approval: choice(c, 'deploy.approval', block.approval, APPROVALS, 'none') as DeployConfig['approval'],
    custody: custody(c, block.custody, block.approval),
    platforms: platforms(c, block.platforms),
    verify: verify(c, block.verify, services),
    jobs: jobs(c, block.jobs, services),
    tasks,
    postDeploy: postDeploy(c, block.postDeploy, tasks),
    backup: backup(c, block.backup),
    notify: notify(c, block.notify, members),
    ingress: ingress(c, block.ingress, probe),
    registry: registry(c, block.registry, imagesRegistry),
  };
  if (block.stack === undefined && !NAME.test(String(project))) c.problem('deploy.stack', `the stack name ${project} must match ${NAME}`);
  const renamed = renamedFrom(c, block.renamedFrom, config.stack, config.volumes);
  if (renamed) config.renamedFrom = renamed;
  const upgrade = dbUpgrade(c, block.dbUpgrade, config.volumes);
  if (upgrade) config.dbUpgrade = upgrade;
  return { config: c.problems.length === 0 ? config : null, problems: c.problems };
}

/**
 * The component-to-app ties a stack declaration states: every `environments.<env>/<stack>.deploy.images.<service>` entry with a string
 * `app`, as `[{ environment, service, app }]`. Read without validating the rest of the block (`stacks-deploy-config-invalid` judges that), so a defect
 * elsewhere in a deploy block never hides the tie `service-stack-declaration` reads.
 */
export function deployImageApps(doc: Block): DeployImageTie[] {
  const ties: DeployImageTie[] = [];
  for (const [environment, spec] of Object.entries(plain(doc?.environments) ? doc.environments : {}) as Array<[string, Block]>) {
    if (!isUnitId(environment)) continue; // the one-level layout, refused by the shape rule
    const block = plain(spec) && plain(spec.deploy) && plain(spec.deploy.images) ? spec.deploy.images : {};
    for (const [service, entry] of Object.entries(block) as Array<[string, Block]>) if (plain(entry) && typeof entry.app === 'string') ties.push({ environment, service, app: entry.app });
  }
  return ties;
}
