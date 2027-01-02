// The images and charts an app declares, as the managed images.yml, ci.yml and stack-deploy.yml workflows need them.
//
// images.yml builds one image per `deploy.images` entry of .starcistacks/application-stacks.yaml (and per job image) and, on a release tag, publishes the
// charts `images.charts` lists; stack-deploy.yml, rendered only for an app with a docker-swarm environment, hands the pinned references to `starci app stack
// deploy`. Sync renders those lists into the workflows, so it reads the declaration here: the union over the declared environments of
// `environments.<env>.deploy.images` (service -> { app, buildArgs }). Only names and the presence of build arguments are read; the real validation of the
// block is stack-deploy-config.mts and stack-images-registry.mts (`starci app check`, rule `stacks-deploy-config-invalid`). Everything this module returns is pure text assembled from
// names that match the strict patterns below, so no free text reaches the rendered workflow.
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml as bundledParseYaml } from '../runtime/engine/yaml.mjs';
import { DECLARATION } from './sonar-key.mjs';
import { buildTimeArgs } from '../runtime/scripts/hfs/stack/stack-deploy-config.mjs';
import { byCodeUnit } from '../lint/order.mjs';
import { declaredBasePort, declaredGalleryHosts } from '../runtime/scripts/hfs/gallery/gallery.mjs';
import { REMOTE_BUILDER, RUNNER_FALLBACK } from '../stack/remote-builder.mjs';
import { DEFAULT_REGISTRY_HOST, imageChartsBlock, imageChecksBlock, imagePrefix, imagesRegistryBlock, normalizeImageCharts, normalizeImageChecks, normalizeImagesRegistry, type ChartPublish, type ImagesRegistry } from '../runtime/scripts/hfs/stack/stack-images-registry.mjs';
import { declaredRunner, GITHUB_RUNNER, NPM_CACHE, runsOn as runnerRunsOn, type CiRunner } from './ci-runner.mjs';
import { isUnitId, levelOf, parseUnit, unitSlug, type StackUnit } from '../runtime/scripts/lib/stack-units.mjs';

const NAME = /^[a-z][a-z0-9-]*$/u;
const KEY = /^[A-Z][A-Z0-9_]*$/u;
const INDENT = ' '.repeat(6);
const CONTINUE = '\\';
const NO_IMAGES_MESSAGE = 'no image is declared: declare environments.<env>.deploy (with images) in .starcistacks/application-stacks.yaml before running this workflow';

// reason: the stack declaration is YAML parsed from disk; every field is checked by `record` and the NAME/KEY patterns before it is used
type Declaration = any;
type ParseYaml = (text: string) => Declaration;

/** One image of the declaration: the service, its app, the name it is published under (`image`, else the app), whether it carries build arguments and whether those open a sealed member. */
export interface StackImage { service: string; app: string; /** Absent: the app's name. */ image?: string; buildArgs: boolean; sealed?: boolean; /** Per environment, the canonical text of its build-arguments declaration: two images of one Dockerfile with equal text build once (groupPlans). */ argsIds?: Record<string, string> }
/** The name a declared image is published under. */
const publishedName = (image: StackImage): string => image.image ?? image.app;
/** One environment that deploys: its deploy.kind (swarm or k3s), the deploy.auto, deploy.approval and deploy.platforms keys of its deploy block, and deploy.custody when it is ci-key (absent: environment). */
export interface DeployEnvironment { name: string; /** Absent: swarm. */ kind?: 'swarm' | 'k3s'; auto: boolean; /** deploy.dispatch.actors of a k3s environment: only a run one of them started deploys it (a manual run of k3s-deploy.yml, and with auto a release tag one of them pushed). */ actors?: string[]; approval: 'none' | 'reviewers'; platforms: string[]; custody?: 'ci-key' }
/** What the managed workflows render from the declaration. `environments` are the deploying ones in declared order; `imageCache` is ci.imageCache. */
export interface DeclaredStack { imageRunnerVps?: string; imageRegistryConflict?: boolean; images: StackImage[]; /** `images.jobs`: the job-only stack images (names), each built from .starcistacks/images/<name>/Dockerfile and published, never a Swarm service. */ jobImages?: string[]; passEnv: string[]; imageEnvironments?: Record<string, string[]>; environments?: DeployEnvironment[]; imageCache?: 'gha' | 'registry'; /** ci.imageBuilder: `remote` builds through the server's rootless BuildKit (falling back to the runner), `runner` (default) on the runner alone. */ imageBuilder?: ImageBuilder; /** ci.imageMaxParallel: how many image builds run at once (strategy.max-parallel of images.yml); absent is DEFAULT_IMAGE_MAX_PARALLEL. */ imageMaxParallel?: number; /** ci.runner: where the jobs run (ci-runner.mts); absent is the GitHub-hosted image. */ runner?: CiRunner; /** `local.basePort` of the dev environment (`stacks-base-port-undeclared`); null when none is declared. */ basePort?: number | null; /** The public hosts `local.tunnel.routes[]` named `gallery` declare (contexts/app/brand.md); empty when none. */ galleryHosts?: string[]; /** The top-level `images.registry` (stack-images-registry.mts); absent or null: ghcr.io. */ registry?: ImagesRegistry | null; /** `images.charts`: the Helm charts a release tag run publishes (an invalid list publishes none; `stacks-deploy-config-invalid` judges it). */ charts?: ChartPublish[]; /** `images.checks`: per image the script images.yml runs on what it built before the push (an invalid block checks nothing; `stacks-deploy-config-invalid` judges it). */ checks?: Record<string, string>; /** Some environment runs docker-swarm: only then is stack-deploy.yml rendered. */ swarm?: boolean; /** Some k3s environment declares deploy.auto: only then is k3s-deploy.yml rendered. */ k3sCi?: boolean }

/** Where the images job builds: on the hosted runner (default) or through the remote BuildKit of a managed VPS, with the runner as fallback. */
/** `runner`: the runner's own builder; `remote`: a managed VPS's BuildKit over ssh; `buildkit-host`: the BuildKit the app's own runner names in BUILDKIT_HOST. */
export type ImageBuilder = 'runner' | 'remote' | 'buildkit-host';

/**
 * `strategy.max-parallel` of the image matrix when the app declares no `ci.imageMaxParallel`: one job per image opened that many simultaneous ssh and buildx
 * connections to the remote BuildKit at once (NIVO v0.0.29: 13 jobs, three failed at connection setup on an idle machine). A positive integer.
 */
export const DEFAULT_IMAGE_MAX_PARALLEL = 4;
/** `ci.imageMaxParallel` as rendered: the declared positive integer, else the default (the stacks schema refuses anything else before a sync). */
export const declaredImageMaxParallel = (value: unknown): number => (typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : DEFAULT_IMAGE_MAX_PARALLEL);

/**
 * The failures an image job retries, the one list: a network error, a builder connection that did not come up, a registry that answered 5xx or 429.
 * Each is an extended regular expression alternative that `grep -E` reads in the tail of the failed attempt's output; anything else (a compile or type error, a failing test, a
 * Dockerfile error) fails the step at once. Documented in contexts/work/release.md.
 */
export const TRANSIENT_FAILURE_PATTERNS: readonly string[] = [
  // network
  'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'socket hang up', 'Connection reset by peer', 'Connection timed out',
  // the builder connection (the remote BuildKit over ssh)
  'context deadline exceeded', 'error reading server preface', 'failed to list workers', 'ssh: connect to host', 'kex_exchange_identification', 'Connection refused', 'Connection closed by',
  // the registry
  'HTTP status: 50[234]', '50[234] (Bad Gateway|Service Unavailable|Gateway Time-?out)', 'toomanyrequests', '429 Too Many Requests',
];
/** The seconds a failed attempt waits before the next one: at most two retries, so three attempts in all. */
export const RETRY_DELAYS_SECONDS: readonly number[] = [30, 60];
/** npm's own fetch retries for the image job (`npm ci` on the runner), beside the retry of the step: five tries, backing off between 20 and 120 seconds. */
export const NPM_FETCH_ENV: Readonly<Record<string, string>> = { npm_config_fetch_retries: '5', npm_config_fetch_retry_mintimeout: '20000', npm_config_fetch_retry_maxtimeout: '120000' };

const record = (value: unknown): value is Record<string, any> => value !== null && typeof value === 'object' && !Array.isArray(value); // reason: a YAML mapping
const hasBuildArgs = (args: unknown): boolean => record(args) && (Object.keys(record(args.values) ? args.values : {}).length > 0 || record(args.sealed));
const PLATFORM = /^linux\/(?:amd64|arm64)$/u;
const DEFAULT_PLATFORMS = ['linux/amd64'];

/** The `docker/login-action` inputs for the image registry: the push secrets `images.registry` names, else the actor and the workflow token (ghcr.io). */
function loginLines(registry: ImagesRegistry | null): string[] {
  const secret = (name: string | undefined, fallback: string): string => (name === undefined ? fallback : `\${{ secrets.${name} }}`);
  return [`registry: ${registry?.host ?? DEFAULT_REGISTRY_HOST}`, `username: ${secret(registry?.pushSecret?.username, '${{ github.actor }}')}`, `password: ${secret(registry?.pushSecret?.password, '${{ github.token }}')}`];
}

/** True when CI also pushes each image to ghcr.io (`images.registry.mirrorGhcr`, a registry other than ghcr.io). */
const mirrorsGhcr = (registry: ImagesRegistry | null): boolean => registry !== null && registry.mirrorGhcr && registry.host !== DEFAULT_REGISTRY_HOST;

/** One image per sha: an image with `runtimePublicEnv: true` builds without its NEXT_PUBLIC_* values (the deploy passes them at runtime). */
function buildTimeFlags(entry: Declaration): { buildArgs: boolean; sealed: boolean } {
  const args: unknown = buildTimeArgs(entry);
  return { buildArgs: hasBuildArgs(args), sealed: record(args) && record(args.sealed) };
}

function environmentImages(environment: Declaration, name = ''): StackImage[] {
  const images = environment?.deploy?.images;
  if (!record(images)) return [];
  return Object.entries(images)
    .filter(([service, entry]) => NAME.test(service) && record(entry) && NAME.test(String(entry.app)))
    .map(([service, entry]) => ({ service, app: entry.app, image: typeof entry.image === 'string' && NAME.test(entry.image) ? entry.image : entry.app, ...buildTimeFlags(entry), argsIds: { [name]: JSON.stringify(buildTimeArgs(entry) ?? null) } }));
}

/**
 * The images of a parsed declaration, [{ service, app, buildArgs }] sorted by service: the union over its environments (the first
 * environment that names a service decides its app; a later one only adds build arguments). A declaration with no deploy block has none.
 */
function declaredStackImages(declaration: Declaration): StackImage[] {
  const byService = new Map<string, StackImage>();
  for (const [name, environment] of Object.entries(record(declaration?.environments) ? declaration.environments : {})) {
    for (const image of environmentImages(environment, name)) {
      const known = byService.get(image.service);
      byService.set(image.service, known ? { ...known, buildArgs: known.buildArgs || image.buildArgs, sealed: Boolean(known.sealed || image.sealed), argsIds: { ...known.argsIds, ...image.argsIds } } : image);
    }
  }
  return [...byService.values()].sort((a, b) => byCodeUnit(a.service, b.service));
}

/** `images.jobs` of a parsed declaration: the names (a valid name, not db or storage) of the stack images that run as a job, sorted and unique. */
export function declaredJobImages(declaration: Declaration): string[] {
  const jobs = record(declaration?.images) && Array.isArray(declaration.images.jobs) ? declaration.images.jobs : [];
  return [...new Set<string>(jobs.filter((name: unknown): name is string => typeof name === 'string' && NAME.test(name) && !['db', 'storage'].includes(name)))].sort(byCodeUnit);
}

/** The host variables (names only) the declared environments interpolate into `docker stack config`: the union of `deploy.passEnv`. */
function declaredPassEnv(declaration: Declaration): string[] {
  const names = (Object.values(record(declaration?.environments) ? declaration.environments : {}) as Declaration[])
    .flatMap(environment => (Array.isArray(environment?.deploy?.passEnv) ? environment.deploy.passEnv : []))
    .filter((name: unknown): name is string => typeof name === 'string' && KEY.test(name));
  return [...new Set<string>(names)].sort(byCodeUnit);
}

/** Release builds select the sole image unit, or the first prod unit when several units deploy images (releaseEnvironment). */
function imageEnvironments(declaration: Declaration): Record<string, string[]> {
  return Object.fromEntries(Object.entries(declaration?.environments ?? {})
    .filter(([name, environment]) => isUnitId(name) && environmentImages(environment).length > 0)
    .map(([name, environment]) => [name, environmentImages(environment).map(publishedName)]));
}

/** The environments that carry a deploy block, in declared order, with the auto, approval, platforms and custody keys (defaults: manual, no reviewers, linux/amd64, environment). */
function deployEnvironments(declaration: Declaration): DeployEnvironment[] {
  return Object.entries(record(declaration?.environments) ? declaration.environments : {})
    .filter(([name, environment]) => isUnitId(name) && record((environment as Declaration)?.deploy))
    .map(([name, environment]) => {
      const deploy = (environment as Declaration).deploy;
      const platforms = Array.isArray(deploy.platforms) ? deploy.platforms.filter((value: unknown): value is string => typeof value === 'string' && PLATFORM.test(value)) : [];
      const actors = deploy.kind === 'k3s' && Array.isArray(deploy.dispatch?.actors) ? deploy.dispatch.actors.filter((actor: unknown): actor is string => typeof actor === 'string' && GITHUB_LOGIN.test(actor)) : [];
      return { name, ...(deploy.kind === 'k3s' ? { kind: 'k3s' } : {}), auto: deploy.auto === true, ...(actors.length ? { actors } : {}), approval: deploy.approval === 'reviewers' ? 'reviewers' : 'none', platforms: platforms.length ? platforms : DEFAULT_PLATFORMS, ...(deploy.custody === 'ci-key' ? { custody: 'ci-key' } : {}) } as DeployEnvironment;
    });
}

/**
 * True when some environment of the declaration runs docker-swarm (its runtime, or a deploy block of the default kind swarm): the one condition under which the
 * app has a stack-deploy.yml.
 */
export function declaresSwarm(declaration: Declaration): boolean {
  const runtimes = Object.values(record(declaration?.environments) ? declaration.environments : {}).some((environment) => (environment as Declaration)?.runtime === 'docker-swarm');
  return runtimes || deployEnvironments(declaration).some((environment) => environment.kind !== 'k3s');
}

/** True when some k3s environment declares deploy.auto or deploy.dispatch (CI deploys it from a release tag): the one condition under which the app has a k3s-deploy.yml. */
export function declaresK3sCi(declaration: Declaration): boolean {
  return deployEnvironments(declaration).some((environment) => environment.kind === 'k3s' && (environment.auto || (environment.actors ?? []).length > 0));
}

/**
 * What the managed workflows render from the declaration at `root`: { images, passEnv, imageEnvironments } (empty when the app has no
 * declaration, no deploy block or a declaration that does not parse; `starci app check` judges those). `parseYaml(text)` is injected.
 */
export function readDeclaredStack(root: string, { parseYaml = bundledParseYaml as ParseYaml }: { parseYaml?: ParseYaml | undefined } = {}): DeclaredStack {
  const file = path.join(root, DECLARATION);
  if (!fs.existsSync(file)) return { images: [], passEnv: [] };
  let declaration: Declaration;
  try {
    declaration = parseYaml(fs.readFileSync(file, 'utf8'));
  } catch {
    return { images: [], passEnv: [] };
  }
  return declaredStack(declaration);
}

/** Parsed declarations share the exact image, environment and pass-env projection used by sync. */
export function declaredStack(declaration: Declaration): DeclaredStack {
  const cache = declaration?.ci?.imageCache;
  const registry = normalizeImagesRegistry(imagesRegistryBlock(declaration)).registry;
  const vps = declaration?.ci?.runner?.vps;
  const conflict = (registry?.host === DEFAULT_REGISTRY_HOST && imagesRegistryBlock(declaration)?.visibility !== 'public') ||
    Object.entries(record(declaration?.environments) ? declaration.environments : {}).some(([unit, environment]) => {
      const override = (environment as Declaration)?.deploy?.registry;
      return levelOf(unit) === 'prod' && override !== undefined && (!record(override) ||
        (override.host !== undefined && override.host !== registry?.host) ||
        (override.visibility !== undefined && override.visibility !== registry?.visibility));
    });
  return { ...(typeof vps === 'string' ? { imageRunnerVps: vps } : {}), ...(conflict ? { imageRegistryConflict: true } : {}),
    swarm: declaresSwarm(declaration), k3sCi: declaresK3sCi(declaration), charts: normalizeImageCharts(imageChartsBlock(declaration), { registry }).charts, checks: normalizeImageChecks(imageChecksBlock(declaration)).checks, images: declaredStackImages(declaration), jobImages: declaredJobImages(declaration), passEnv: declaredPassEnv(declaration), imageEnvironments: imageEnvironments(declaration), environments: deployEnvironments(declaration), imageCache: cache === 'registry' ? 'registry' : 'gha', imageBuilder: declaration?.ci?.imageBuilder === 'remote' || declaration?.ci?.imageBuilder === 'buildkit-host' ? declaration.ci.imageBuilder : 'runner', imageMaxParallel: declaredImageMaxParallel(declaration?.ci?.imageMaxParallel), runner: declaredRunner(declaration), basePort: declaredBasePort(declaration), galleryHosts: declaredGalleryHosts(declaration), registry };
}

const envName = (service: string): string => `IMAGE_${service.toUpperCase().replaceAll('-', '_')}`;
/** Lines placed at the end of a template line: each one starts with a newline, so nothing declared leaves nothing, not even a blank line. */
const block = (items: readonly string[], indent = INDENT): string => items.map(item => `\n${indent}${item}`).join('');
/** Lines of a block placed on a line of their own, each indented (an empty list is the empty string). */
const lines = (items: readonly string[], indent: string): string => items.map(item => (item === '' ? '' : `${indent}${item}`)).join('\n');

const CHECKOUT = 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0';
const SETUP_NODE = 'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0';
const SETUP_BUILDX = 'docker/setup-buildx-action@8d2750c68a42422c14e847fe6c8ac0403b4cbd6f # v3.12.0';
const SETUP_QEMU = 'docker/setup-qemu-action@29109295f81e9208d7d86ff1c6c12d2833863392 # v3.6.0';
const DOCKER_LOGIN = 'docker/login-action@184bdaa0721073962dff0199f1fb9940f07167d1 # v3.5.0';
/** Exports the runtime of the job (ACTIONS_*) to later steps: a bash `docker buildx build` reaches the GitHub Actions cache (`type=gha`) only through it. Used only with ci.imageCache gha. */
const GITHUB_RUNTIME = 'crazy-max/ghaction-github-runtime@3cb05d89e1f492524af3d41a1c98c83bc3025124 # v3.1.0';
const INSTALL_SOPS = 'mdgreenwald/mozilla-sops-action@bb2d96a13ef438ad122e5827a57ebd75d6ff118d # v2.1.0';
const SETUP_HELM = 'azure/setup-helm@2f5e7bc67f1f9972ab16657bb795f36d8f04de0e # v5.1.0';
/** The helm release the chart job installs (the action verifies its published checksum: checksum-policy required). */
export const HELM_VERSION = 'v4.3.3';
/** The age release the workflows install (the `starci` secret verbs refuse to run without `age` and `age-keygen` on PATH, `deploy-workflow` judges the step). */
export const AGE_VERSION = 'v1.2.1';
/** sha256 of age-v1.2.1-linux-amd64.tar.gz: age publishes no checksum file, so this is the digest of two independent downloads of the release asset. */
export const AGE_SHA256 = '7df45a6cc87d4da11cc03a539a7470c15b1041ab2b396af088fe9990f7c79d50';
/**
 * The step that puts `age` and `age-keygen` on the runner's PATH, placed right after "install SOPS" in every job that opens a sealed member (connect,
 * deploy, rollback, sealed build values). A pinned release tarball is downloaded and its sha256 is checked before anything is extracted or
 * put on PATH: no unpinned apt install, no streamed installer. `condition` is the job's own `if` (the deploy job's pause brake), or empty.
 */
export const installAgeSteps = (condition = ''): string[] => [
  '- name: install age',
  ...(condition ? [`  if: ${condition}`] : []),
  '  shell: bash',
  '  env:',
  `    AGE_VERSION: ${AGE_VERSION}`,
  `    AGE_SHA256: ${AGE_SHA256}`,
  '  run: |',
  '    set -euo pipefail',
  '    curl -fsSL --retry 3 -o "$RUNNER_TEMP/age.tar.gz" "https://github.com/FiloSottile/age/releases/download/${AGE_VERSION}/age-${AGE_VERSION}-linux-amd64.tar.gz"',
  '    echo "${AGE_SHA256}  $RUNNER_TEMP/age.tar.gz" | sha256sum -c -',
  '    mkdir -p "$RUNNER_TEMP/age-bin"',
  '    tar -xzf "$RUNNER_TEMP/age.tar.gz" -C "$RUNNER_TEMP/age-bin" --strip-components=1 age/age age/age-keygen',
  // A GITHUB_PATH entry reaches only the LATER steps of the job, so this step proves both binaries by their absolute path.
  '    "$RUNNER_TEMP/age-bin/age" --version',
  '    "$RUNNER_TEMP/age-bin/age-keygen" --version',
  '    echo "$RUNNER_TEMP/age-bin" >> "$GITHUB_PATH"',
];

/** A GitHub login: what `github.actor` holds (deploy.dispatch.actors). */
const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/u;

/**
 * The first step of every job of k3s-deploy.yml: an environment that declares deploy.dispatch.actors deploys
 * only by a run one of them started: a manual run (workflow_dispatch) on the tag its input `tag` names, or a release tag push by one of them for operation
 * preflight (ci.yml calls it before the images; it deploys nothing) and, when the environment also declares deploy.auto (releases reach
 * prod by themselves), for operation deploy (ci.yml calls it after a green verdict and the images). Any other event, operation or actor fails the job before
 * any secret is read. A run of an environment without actors (deploy.auto, called by ci.yml) passes, as does its manual run on a tag.
 */
export function dispatchGuardSteps(environments: readonly DeployEnvironment[]): string[] {
  const guarded = environments.filter(entry => entry.kind === 'k3s' && (entry.actors ?? []).length > 0);
  return [
    '- name: started by an allowed actor, on the tag it deploys',
    '  shell: bash',
    '  env:',
    '    ACTOR: ${{ github.actor }}',
    '    TRIGGERING_ACTOR: ${{ github.triggering_actor }}',
    '    EVENT: ${{ github.event_name }}',
    '    TAG: ${{ inputs.tag }}',
    '    OPERATION: ${{ inputs.operation }}',
    '  run: |',
    '    allowed=""',
    // on_tag: the operations a release tag push by one of the actors runs through ci.yml: the preflight always, the deploy too when the unit declares deploy.auto.
    '    on_tag=" preflight "',
    ...(guarded.length ? ['    case "$STACK_UNIT" in', ...guarded.map(entry => `      ${entry.name}) allowed=" ${(entry.actors ?? []).join(' ')} "${entry.auto ? '; on_tag=" preflight deploy "' : ''} ;;`), '    esac'] : []),
    // A release tag pushed by one of the actors (ci.yml calls this workflow, the event is that push): the preflight reads and deploys nothing and may run before
    // the images; the deploy of an auto unit runs after a green verdict and the images, its own preflight first.
    '    if [[ -n "$allowed" && "$EVENT" == push && "$on_tag" == *" $OPERATION "* ]]; then',
    '      [[ "$GITHUB_REF" == refs/tags/v* ]] || { echo "::error::the $OPERATION of $STACK_UNIT runs on a release tag push only"; exit 1; }',
    '      [[ "$allowed" == *" $ACTOR "* && "$allowed" == *" $TRIGGERING_ACTOR "* ]] || { echo "::error::$STACK_UNIT runs $OPERATION only on a release tag pushed by:$allowed- this run was started by $TRIGGERING_ACTOR"; exit 1; }',
    '    elif [[ -n "$allowed" ]]; then',
    '      [[ "$EVENT" == workflow_dispatch ]] || { echo "::error::$STACK_UNIT deploys only by a manual run of this workflow (Actions > deploy k3s > Run workflow), never by $EVENT"; exit 1; }',
    '      [[ "$allowed" == *" $ACTOR "* && "$allowed" == *" $TRIGGERING_ACTOR "* ]] || { echo "::error::$STACK_UNIT is deployed only by:$allowed- this run was started by $TRIGGERING_ACTOR"; exit 1; }',
    '    fi',
    '    if [[ "$EVENT" == workflow_dispatch ]]; then',
    '      [[ "$TAG" == v* && "$TAG" == "$GITHUB_REF_NAME" && "$GITHUB_REF" == refs/tags/* ]] || { echo "::error::run this workflow on the release tag it deploys: Use workflow from = tag $TAG (gh workflow run k3s-deploy.yml --ref <tag> -f tag=<tag> ...)"; exit 1; }',
    '    fi',
  ];
}

/** The reusable workflow that deploys a k3s environment from a release tag (slot app.ci-k3s-deploy, rendered while some k3s environment declares deploy.auto or deploy.dispatch). */
export const K3S_DEPLOY_WORKFLOW = 'k3s-deploy.yml';

const TAG_MATCHES_VERSION = 'node -e "const version=require(\'./package.json\').version;if(process.env.GITHUB_REF_NAME!==\'v\'+version)process.exit(1)"';

/** An app the images workflow builds: its Dockerfile. */
export interface ImageApp { name: string; file: string; /** A job-only stack image (`images.jobs`): built and published, never a Swarm service. */ job?: boolean }
/** What the image jobs of one app need: deployed (some deploy.images entry builds from it), args (build values), sealed (they open a sealed member); `argsId` is the canonical text of the release environment's build-arguments declaration; `aliases` the other published names that build from the same Dockerfile with the same arguments (groupPlans). */
export interface ImagePlan extends ImageApp { deployed: boolean; args: boolean; sealed: boolean; services: string[]; argsId: string; aliases: string[]; /** `images.checks` of this name: the script its built image is judged by. */ check?: string }

/**
 * Which of the app's images need build values, and from where. The values of the release environment (the sole image environment, or production
 * when several deploy images) are the ones an image is built with; an app that environment does not deploy keeps its Dockerfile defaults.
 */
function imagePlans(apps: readonly ImageApp[], { images, imageEnvironments: environments = {}, checks = {} }: DeclaredStack): ImagePlan[] {
  const release = releaseEnvironment(environments);
  const selected = new Set(environments[release] ?? []);
  return apps.map((app) => {
    const own = images.filter(image => publishedName(image) === app.name);
    const args = selected.has(app.name) && own.some(image => image.buildArgs);
    const argsId = args ? own.map(image => image.argsIds?.[release] ?? '').find(id => id !== '') ?? '' : '';
    return { ...app, deployed: own.length > 0, args, sealed: args && own.some(image => image.sealed === true), services: own.map(image => image.service), argsId, aliases: [], ...(checks[app.name] === undefined ? {} : { check: checks[app.name] }) };
  });
}

/**
 * One build per Dockerfile and argument set: the plans that name one Dockerfile, are alike deployed or job-only and carry the same build-arguments declaration
 * (none, or the same text) are one image built once, tagged under every published name (`aliases` of the first, in name order). Two names of one Dockerfile whose
 * arguments differ (nivoos admin and admin-control: NEXT_PUBLIC_ADMIN_MODE) are two images, as their keys differ.
 */
export function groupPlans(plans: readonly ImagePlan[]): ImagePlan[] {
  const groups = new Map<string, ImagePlan>();
  for (const plan of plans) {
    const id = JSON.stringify([plan.file, plan.deployed, plan.job === true, plan.args, plan.sealed, plan.argsId]);
    const lead = groups.get(id);
    const checked = plan.check === undefined ? [] : [`${plan.name}=${plan.check}`];
    if (lead === undefined) groups.set(id, { ...plan, aliases: [...plan.aliases], ...(checked.length ? { check: checked[0]! } : {}) });
    else {
      lead.aliases.push(plan.name);
      if (checked.length) lead.check = [...(lead.check === undefined ? [] : [lead.check]), ...checked].join(' ');
    }
  }
  return [...groups.values()];
}

/** Whether some image of the matrix is built once for several published names (`aliases`): only then does the matrix carry the key and the job its steps. */
const sharesBuilds = (plans: readonly ImagePlan[]): boolean => plans.some(plan => plan.aliases.length > 0);

/** Whether some image of the matrix has a check (`images.checks`): only then does the matrix carry the key and the job its steps. */
const checksImages = (plans: readonly ImagePlan[]): boolean => plans.some(plan => plan.check !== undefined);

const matrixEntries = (plans: readonly ImagePlan[]): string[] => plans.flatMap(plan => [`- name: ${plan.name}`, `  file: ${plan.file}`, `  deployed: ${plan.deployed}`, `  args: ${plan.args}`, ...(plan.job === true ? ['  job: true'] : []), ...(sharesBuilds(plans) ? [`  aliases: '${plan.aliases.join(' ')}'`] : []), ...(checksImages(plans) ? [`  check: '${plan.check ?? ''}'`] : [])]);

/** The expression that says an image of the matrix is pushed: a deployed one, and a job-only one when the app declares any (images.jobs). */
// `matrix.job == true`, never a bare `matrix.job`: an entry without it reads null, `false || null` is null, and build-push-action refuses an empty push.
const pushedExpression = (plans: readonly ImagePlan[]): string => (plans.some(plan => plan.job === true) ? '(matrix.deployed || matrix.job == true)' : 'matrix.deployed');

/** The platforms every deploying environment needs, the union in a stable order (default linux/amd64: the VPS's architecture). */
function platformsOf(environments: readonly DeployEnvironment[]): string[] {
  const all = new Set(environments.flatMap(environment => environment.platforms));
  return all.size ? [...all].sort(byCodeUnit) : DEFAULT_PLATFORMS;
}

function imageCacheLines(cache: 'gha' | 'registry', publishes = true): string[] {
  if (cache === 'registry') return [
    'cache-from: type=registry,ref=${{ steps.names.outputs.repo }}:buildcache',
    !publishes ? 'cache-to: ""' : "cache-to: ${{ inputs.push && format('type=registry,ref={0}:buildcache,mode=max', steps.names.outputs.repo) || '' }}",
  ];
  return ['cache-from: type=gha,scope=${{ matrix.name }}', 'cache-to: type=gha,scope=${{ matrix.name }},mode=max'];
}

/** The loop that runs the checks of the matrix entry on one image reference, `name=script` each: a red script fails the step, so what follows it never runs. */
const RUN_CHECKS = 'for check in $CHECKS; do echo "check of ${check%%=*}: ${check#*=} $ref"; IMAGE_NAME="${check%%=*}" bash "${check#*=}" "$ref"; done';

/**
 * The commit the image is built at, as the build argument `APP_COMMIT`, for a Dockerfile that declares it; no other build changes. It is not in the source key, or every
 * push would build every image again: an image that is reused keeps the commit that built it, whose inputs are the same. A value the app declares itself comes later and wins.
 */
const COMMIT_FLAG = `if grep -qsE '^ARG APP_COMMIT([=[:space:]]|$)' "$DOCKERFILE"; then flags+=(--build-arg "APP_COMMIT=$GITHUB_SHA"); fi`;

/** The platform a check runs: the runner's own when the app builds it, else the first one it builds. */
const checkedPlatform = (platforms: readonly string[]): string => (platforms.includes('linux/amd64') ? 'linux/amd64' : platforms[0]!);

/**
 * The step that runs `images.checks` on the image before the push: the same build loaded into the runner's Docker (the push that follows takes its layers from the
 * builder), then each script with that reference. A red one fails the job here, so the image is never pushed. A run that pushes nothing is checked too.
 */
function checkStep(options: ImageJobOptions): string[] {
  return [
    '- name: check the built image',
    "  if: ${{ matrix.check != '' && steps.reuse.outputs.hit != 'true' }}",
    '  shell: bash',
    '  env:',
    '    DOCKERFILE: ${{ matrix.file }}',
    '    BUILD_ARGS: ${{ steps.args.outputs.args }}',
    '    NAME: ${{ matrix.name }}',
    '    CHECKS: ${{ matrix.check }}',
    ...imageCacheLines(options.cache).filter(line => line.startsWith('cache-from:')).map(line => `    ${line.replace(/^cache-from:/u, 'CACHE_FROM:')}`),
    '  run: |',
    '    set -euo pipefail',
    ...retryLibrary('    '),
    '    flags=()',
    `    ${COMMIT_FLAG}`,
    '    while IFS= read -r line; do if [[ -n "$line" ]]; then flags+=(--build-arg "$line"); fi; done <<<"$BUILD_ARGS"',
    '    if [[ -n "$CACHE_FROM" ]]; then flags+=(--cache-from "$CACHE_FROM"); fi',
    '    ref="starci-check:$NAME"',
    '    attempt() {',
    `      docker buildx build --file "$DOCKERFILE" --platform ${checkedPlatform(options.platforms)} --load --provenance=false --sbom=false --tag "$ref" "\${flags[@]}" . 2>&1 | tee "$ATTEMPT_LOG"`,
    '    }',
    '    with_retry "image build of $NAME for its check"',
    '    rm -f "$ATTEMPT_LOG"',
    `    ${RUN_CHECKS}`,
  ];
}

/** A public GHCR route is opt-in. An omitted registry must never publish an application's images there. */
const sharedImages = ({ registry, imageRegistryConflict }: DeclaredStack): boolean =>
  !imageRegistryConflict && registry?.host === DEFAULT_REGISTRY_HOST && registry.visibility === 'public';

/** First step of each publishing job. A reusable workflow can be called independently of ci.yml. */
export function productionImageGuard(stack: DeclaredStack, checksOnly = false): string[] {
  const { registry, imageRunnerVps: vps } = stack;
  const destinations = registry?.host === 'registry.starci.org' && registry.visibility === 'private' && registry.namespace && registry.pushSecret &&
    !registry.mirrorGhcr && !stack.imageRegistryConflict && (stack.charts ?? []).every(chart => `${chart.repository}/`.startsWith(`oci://${registry.host}/${registry.namespace}/`));
  const runner = stack.runner && stack.runner.use !== 'github' && vps && /^[a-z][a-z0-9-]{0,30}[a-z0-9]$/u.test(vps);
  const shared = checksOnly || sharedImages(stack);
  const refusal = !destinations ? 'declare images.registry private on registry.starci.org with namespace and pushSecret, without mirrors or conflicting deploy registries'
    : !runner ? 'declare ci.runner for the self-hosted CI VPS, including ci.runner.vps' : '';
  return [
    '- name: verify the publishing route',
    checksOnly ? "  if: ${{ github.ref == 'refs/heads/dev' }}" : "  if: ${{ inputs.push || inputs.release || github.ref == 'refs/heads/dev' }}",
    '  shell: bash',
    '  run: |',
    '    set -euo pipefail',
    '    [[ "$GITHUB_REF" != refs/heads/dev ]] || { echo "::error::dev images build locally"; exit 1; }',
    '    [[ "$GITHUB_EVENT_NAME" != pull_request* && "$GITHUB_REF" != refs/pull/* ]] || { echo "::error::pull requests cannot publish images"; exit 1; }',
    ...(shared ? [] : refusal ? [`    echo "::error::.starcistacks/application-stacks.yaml: ${refusal}"; exit 1`] : [
      '    [[ "$GITHUB_REF" == refs/tags/v* || "$GITHUB_REF" == refs/heads/release/candidate-* ]] || { echo "::error::expected a release tag or candidate"; exit 1; }',
      // Managed runners register as <vps>-<number> and use their own rootless Docker socket.
      `    [[ "$RUNNER_ENVIRONMENT" == self-hosted && "$RUNNER_NAME" =~ ^${vps}-[1-9][0-9]*$ ]] || { echo "::error::expected the declared CI runner"; exit 1; }`,
      '    [[ "${DOCKER_HOST:-}" == "unix:///run/user/$(id -u)/docker.sock" && -z "${DOCKER_CONTEXT:-}${BUILDX_BUILDER:-}${BUILDKIT_HOST:-}" ]] || { echo "::error::use the CI runner Docker engine without overrides"; exit 1; }',
    ]),
  ];
}

/** `ciKey`: the release environment is declared deploy.custody ci-key, so the sealed job binds no Environment and reads the repository's CI key. `builder` is the builder kind the key names (ci.imageBuilder as rendered). */
interface ImageJobOptions { guard: string[]; builder: ImageBuilder; registry: ImagesRegistry | null; project: string; nodeMajor: string; environment: string; platforms: readonly string[]; cache: 'gha' | 'registry'; remote: boolean; /** ci.imageBuilder buildkit-host on the app's own runner. */ buildkitHost: boolean; ciKey: boolean; /** strategy.max-parallel of the image matrix (ci.imageMaxParallel). */ maxParallel: number; /** The runs-on value of every job of images.yml, which a pull request's ci.yml run calls too. */ runsOn: string; /** The runs-on value of a workflow no pull request starts (the nightly image verify). */ trustedRunsOn: string }


/**
 * The step that tries the remote builder: the per-repository key and the pinned known_hosts from the repository secrets, then
 * `docker buildx create --driver remote ssh://starci-build@<alias>` and a bootstrap under a timeout (a real `buildctl dial-stdio` through the
 * server's gate). Any failure removes the builder, prints RUNNER_FALLBACK with the reason and leaves `remote=false`, so the runner's builder
 * builds instead. Nothing it prints names the host.
 *
 * Every piece of state is the job's own, because the self-hosted runners of one machine share a HOME (and so `~/.ssh` and the buildx instances): a shared key file
 * or a shared builder name is deleted by whichever sibling job finishes first, under the build of the others (ssh without an identity closes the connection, buildx
 * shows `context deadline exceeded`). So the key lives only in a private ssh-agent of this job (`ssh-add -`, never written to disk), the ssh config, the pinned
 * known_hosts and an `ssh` wrapper that names that config live under `$RUNNER_TEMP` (a runner's own directory), the wrapper comes first on PATH (buildx runs the system
 * `ssh`, which takes its options from no environment variable), and the buildx builder carries the runner's name and is selected through BUILDX_BUILDER, never `--use`.
 */
function remoteBuilderSteps(): string[] {
  const { user, builder, alias, bootstrapSeconds, stateDir } = REMOTE_BUILDER;
  // A same-repository PR can inherit secrets. Skip SSH and keep credentials out of even a skipped step's environment.
  const trusted = "!startsWith(github.event_name, 'pull_request') && !startsWith(github.ref, 'refs/pull/')";
  return [
    '- name: remote builder',
    '  id: builder',
    `  if: \${{ ${trusted} }}`,
    '  shell: bash',
    '  env:',
    `    BUILDER_KEY: \${{ ${trusted} && secrets.STARCI_BUILDER_SSH_KEY || '' }}`,
    `    BUILDER_HOST: \${{ ${trusted} && secrets.STARCI_BUILDER_HOST || '' }}`,
    `    BUILDER_KNOWN_HOSTS: \${{ ${trusted} && secrets.STARCI_BUILDER_KNOWN_HOSTS || '' }}`,
    '  run: |',
    '    set -euo pipefail',
    `    dir="$RUNNER_TEMP/${stateDir}"; name="${builder}-\${RUNNER_NAME//[^A-Za-z0-9_.-]/-}"; agent_pid=''`,
    // Errexit stays on (a `set +e` is HFS_BYPASS_MARKER in the app): every command that may fail ends in `|| runner`, which stops this job's own agent, removes a half-made
    // builder and hands the build to the runner's own builder. It touches nothing a sibling job owns.
    `    runner() { echo "::notice::${RUNNER_FALLBACK} ($1)"; if docker buildx inspect "$name" >/dev/null 2>&1; then docker buildx rm "$name" >/dev/null 2>&1; fi; if [[ -n "$agent_pid" ]] && kill -0 "$agent_pid" 2>/dev/null; then SSH_AGENT_PID="$agent_pid" ssh-agent -k >/dev/null; fi; rm -rf "$dir"; echo "remote=false" >> "$GITHUB_OUTPUT"; exit 0; }`,
    '    [[ -n "$BUILDER_KEY" && -n "$BUILDER_HOST" && -n "$BUILDER_KNOWN_HOSTS" ]] || runner "the builder secrets are not set"',
    '    host="${BUILDER_HOST%:*}"; port=22; if [[ "$BUILDER_HOST" == *:* ]]; then port="${BUILDER_HOST##*:}"; fi',
    '    rm -rf "$dir"; umask 077; mkdir -p "$dir/bin"',
    `    printf '%s\\n' "$BUILDER_KNOWN_HOSTS" > "$dir/known_hosts"`,
    `    printf 'Host ${alias}\\n  HostName %s\\n  Port %s\\n  User ${user}\\n  UserKnownHostsFile %s\\n  StrictHostKeyChecking yes\\n  BatchMode yes\\n  ConnectTimeout 10\\n' "$host" "$port" "$dir/known_hosts" > "$dir/config"`,
    `    printf '#!/bin/sh\\nexec %q -F %q "$@"\\n' "$(command -v ssh)" "$dir/config" > "$dir/bin/ssh" && chmod 755 "$dir/bin/ssh"`,
    '    agent_out=$(ssh-agent -s) || runner "no ssh-agent"',
    '    eval "$agent_out" >/dev/null',
    '    agent_pid="$SSH_AGENT_PID"',
    `    printf '%s\\n' "$BUILDER_KEY" | ssh-add - >/dev/null 2>&1 || runner "the builder key was refused by ssh-add"`,
    '    export PATH="$dir/bin:$PATH"',
    '    if docker buildx inspect "$name" >/dev/null 2>&1; then docker buildx rm "$name" >/dev/null 2>&1; fi',
    `    docker buildx create --name "$name" --driver remote ssh://${user}@${alias} >/dev/null 2>&1 || runner "docker buildx create failed"`,
    `    BUILDX_BUILDER="$name" timeout ${bootstrapSeconds} docker buildx inspect --bootstrap >/dev/null 2>&1 || runner "no answer within ${bootstrapSeconds} s"`,
    `    echo "building through the remote builder ${builder}"`,
    '    { echo "SSH_AUTH_SOCK=$SSH_AUTH_SOCK"; echo "SSH_AGENT_PID=$SSH_AGENT_PID"; echo "BUILDX_BUILDER=$name"; } >> "$GITHUB_ENV"',
    '    echo "$dir/bin" >> "$GITHUB_PATH"',
    '    echo "remote=true" >> "$GITHUB_OUTPUT"',
  ];
}

/** The BuildKit daemon the app's own runner names in its environment (ci.imageBuilder buildkit-host); no fallback: an own runner without it fails the job. */
/** True on the app's own runner: a pull_request run (and a `variable` runner switched off) lands on the hosted image, which keeps its own builder. */
const OWN_RUNNER = "runner.environment != 'github-hosted'";
export const BUILDKIT_HOST_BUILDER = 'starci-buildkit-host';

/**
 * The step that builds through the BuildKit of the runner's own host (ci.imageBuilder buildkit-host: the self-hosted runner sets
 * BUILDKIT_HOST in its service environment): `docker buildx create --driver remote` on that address. The address is the runner's, never a secret or
 * workflow text, and nothing prints it. A runner without BUILDKIT_HOST fails the job by name.
 */
function buildkitHostSteps(): string[] {
  return [
    '- name: builder of the runner (BUILDKIT_HOST)',
    `  if: \${{ ${OWN_RUNNER} }}`,
    '  shell: bash',
    '  run: |',
    '    set -euo pipefail',
    '    [[ -n "${BUILDKIT_HOST:-}" ]] || { echo "::error::ci.imageBuilder buildkit-host: BUILDKIT_HOST is not set in the environment of this runner"; exit 1; }',
    `    if docker buildx inspect ${BUILDKIT_HOST_BUILDER} >/dev/null 2>&1; then docker buildx rm ${BUILDKIT_HOST_BUILDER}; fi`,
    `    docker buildx create --name ${BUILDKIT_HOST_BUILDER} --driver remote --use "$BUILDKIT_HOST" >/dev/null`,
    `    docker buildx inspect --bootstrap ${BUILDKIT_HOST_BUILDER} >/dev/null`,
  ];
}

/** The last step of a buildkit-host build: the builder entry goes (the daemon stays), whatever the build did. */
function buildkitHostCleanup(): string[] {
  return ['- name: remove the builder entry', `  if: \${{ always() && ${OWN_RUNNER} }}`, '  shell: bash', `  run: if docker buildx inspect ${BUILDKIT_HOST_BUILDER} >/dev/null 2>&1; then docker buildx rm ${BUILDKIT_HOST_BUILDER}; fi`];
}

/** The last step when the remote builder was tried: this job's builder, agent and state directory go, whatever the build did; nothing of a sibling job on the same HOME. */
function remoteBuilderCleanup(): string[] {
  return [
    '- name: remove the remote builder',
    "  if: ${{ always() && steps.builder.outputs.remote == 'true' }}",
    '  shell: bash',
    '  run: |',
    '    set -euo pipefail',
    `    if [[ "\${BUILDX_BUILDER:-}" == ${REMOTE_BUILDER.builder}-* ]] && docker buildx inspect "$BUILDX_BUILDER" >/dev/null 2>&1; then docker buildx rm "$BUILDX_BUILDER"; fi`,
    '    if [[ -n "${SSH_AGENT_PID:-}" ]] && kill -0 "$SSH_AGENT_PID" 2>/dev/null; then ssh-agent -k >/dev/null; fi',
    `    rm -rf "$RUNNER_TEMP/${REMOTE_BUILDER.stateDir}"`,
  ];
}

/**
 * The retry library at the head of every retried step of an image job, generated bash, no third-party action. `with_retry <what> [quiet]` runs the
 * function `attempt` the step defines (one pipeline that ends in `2>&1 | tee "$ATTEMPT_LOG"`, so its output is on the job log and in the file); when it fails and the tail of
 * that output matches TRANSIENT_FAILURE_PATTERNS it waits RETRY_DELAYS_SECONDS and runs it again (at most two more times), printing a `::warning::` that names the attempt and the
 * matched pattern. Any other failure returns its status at once. The step keeps `set -euo pipefail`: a status `with_retry` returns stops the step.
 */
function retryLibrary(indent: string): string[] {
  const body = [
    `TRANSIENT='${TRANSIENT_FAILURE_PATTERNS.join('|')}'`,
    'ATTEMPT_LOG="$RUNNER_TEMP/attempt.log"',
    // A bounded loop over the literal delays (0 is the first attempt): never `while true` with a sleep, which HFS_DEPLOY_SCHEDULER refuses in a deployment source.
    'with_retry() {',
    '  local what=$1 quiet=${2:-} try=0 status=0 matched=\'\' found delay',
    `  for delay in 0 ${RETRY_DELAYS_SECONDS.join(' ')}; do`,
    '    try=$(( try + 1 ))',
    '    if (( delay > 0 )); then',
    `      echo "::warning::$what: attempt $(( try - 1 )) of ${RETRY_DELAYS_SECONDS.length + 1} failed on a transient failure ($matched), waiting $delay s before attempt $try"`,
    '      sleep "$delay"',
    '    fi',
    '    status=0',
    '    attempt || status=$?',
    '    if [[ "$status" == 0 ]]; then return 0; fi',
    "    matched=''",
    '    if found=$(tail -n 200 "$ATTEMPT_LOG" | grep -Eo "$TRANSIENT" | head -n 1); then matched=$found; fi',
    '    if [[ -z "$matched" ]]; then',
    '      if [[ -z "$quiet" ]]; then echo "$what failed (exit $status): not a transient failure, not retried"; fi',
    '      return "$status"',
    '    fi',
    '  done',
    '  echo "::error::$what failed on a transient failure ($matched) in all $try attempts"',
    '  return "$status"',
    '}',
  ];
  return body.map(line => `${indent}${line}`);
}

/** `lookup_digest <ref>`: the digest of an image in the registry into `$digest`, through with_retry (a missing tag is no transient failure and returns 1 quietly). */
function lookupDigestFunction(indent: string): string[] {
  const body = [
    'lookup_digest() {',
    '  LOOKUP_REF=$1',
    '  attempt() {',
    '    local status=0',
    "    digest=$(docker buildx imagetools inspect \"$LOOKUP_REF\" --format '{{json .Manifest}}' 2>\"$ATTEMPT_LOG\" | jq -r .digest) || status=$?",
    '    [[ "$status" == 0 && "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]',
    '  }',
    '  with_retry "registry lookup of $LOOKUP_REF" quiet',
    '}',
  ];
  return body.map(line => `${indent}${line}`);
}

/** The label that says what content an image is: its source key (check/artifact-key.mts), the one `starci app artifact key` printed. */
export const SOURCE_KEY_LABEL = 'org.starci.source-key';

/** The step that derives the key of the image from what its Dockerfile reads (`starci app artifact key`); with no key (an unpinned base, a remote ADD) the image is built and never reused. */
function sourceKeySteps(options: ImageJobOptions): string[] {
  const mirror = mirrorsGhcr(options.registry);
  return [
    '- name: source key',
    '  id: key',
    '  shell: bash',
    '  env:',
    '    IMAGE_NAME: ${{ matrix.name }}',
    '    DOCKERFILE: ${{ matrix.file }}',
    '    BUILD_ARGS: ${{ steps.args.outputs.args }}',
    '    REPO: ${{ steps.names.outputs.repo }}',
    ...(mirror ? ['    MIRROR: ${{ steps.names.outputs.mirror }}'] : []),
    '  run: |',
    '    set -euo pipefail',
    ...retryLibrary('    '),
    '    printf \'%s\\n\' "$BUILD_ARGS" > "$RUNNER_TEMP/build-args"',
    '    attempt() {',
    '      local status=0',
    `      npx --no-install starci app artifact key --kind image --name "$IMAGE_NAME" --file "$DOCKERFILE" --build-args-file "$RUNNER_TEMP/build-args" --part platforms=${options.platforms.join(',')} --part builder=${options.builder} > "$RUNNER_TEMP/key.out" 2> "$ATTEMPT_LOG" || status=$?`,
    '      cat "$ATTEMPT_LOG" >&2',
    '      return "$status"',
    '    }',
    '    if with_retry "source key of $IMAGE_NAME" quiet; then',
    '      key=$(< "$RUNNER_TEMP/key.out")',
    '      {',
    '        echo "key=$key"',
    `        echo "label=${SOURCE_KEY_LABEL}=$key"`,
    '        echo "in_tag=$REPO:in-$key"',
    ...(mirror ? ['        echo "in_tag_mirror=$MIRROR:in-$key"'] : []),
    '      } >> "$GITHUB_OUTPUT"',
    '      echo "source key of $IMAGE_NAME: $key"',
    '    else',
    '      echo "::notice::$IMAGE_NAME has no source key (the reason is above): it is built, never reused"',
    '    fi',
    '    rm -f "$RUNNER_TEMP/build-args" "$RUNNER_TEMP/key.out" "$ATTEMPT_LOG"',
  ];
}

/**
 * The step that looks for a build of the same source before building: `<repo>:in-<key>` in the registry. A hit tags `sha-<sha>` onto that digest and builds nothing; a miss (or no key, or
 * `force_rebuild`, or a mirror that lacks the tag) builds. Only a run that pushes looks: a pull request or a manual run builds to prove the Dockerfile.
 */
function reuseStep(plans: readonly ImagePlan[], options: ImageJobOptions): string[] {
  const mirror = mirrorsGhcr(options.registry);
  const checked = checksImages(plans);
  return [
    '- name: reuse the build of this source',
    '  id: reuse',
    `  if: \${{ inputs.push && ${pushedExpression(plans)} && steps.key.outputs.key != '' && !inputs.force_rebuild }}`,
    '  shell: bash',
    '  env:',
    '    KEY: ${{ steps.key.outputs.key }}',
    '    REPO: ${{ steps.names.outputs.repo }}',
    ...(mirror ? ['    MIRROR: ${{ steps.names.outputs.mirror }}'] : []),
    ...(checked ? ['    CHECKS: ${{ matrix.check }}'] : []),
    '  run: |',
    '    set -euo pipefail',
    ...retryLibrary('    '),
    ...lookupDigestFunction('    '),
    '    hit=false',
    '    if lookup_digest "$REPO:in-$KEY"; then',
    '      own_digest=$digest',
    ...(mirror ? ['      if lookup_digest "$MIRROR:in-$KEY"; then mirror_digest=$digest; hit=true; fi'] : ['      hit=true']),
    '    fi',
    '    if [[ "$hit" == true ]]; then',
    // An image built before its check was declared, or before the script changed, was never judged by it: the held digest is checked before this commit names it.
    ...(checked ? [
      '      if [[ -n "$CHECKS" ]]; then',
      '        ref="$REPO@$own_digest"',
      '        attempt() {',
      `          docker pull --platform ${checkedPlatform(options.platforms)} "$ref" 2>&1 | tee "$ATTEMPT_LOG"`,
      '        }',
      '        with_retry "pull of $ref for its check"',
      `        ${RUN_CHECKS}`,
      '      fi',
    ] : []),
    '      attempt() {',
    '        docker buildx imagetools create --tag "$REPO:sha-$GITHUB_SHA" "$REPO@$own_digest" 2>&1 | tee "$ATTEMPT_LOG"',
    '      }',
    '      with_retry "tag $REPO:sha-$GITHUB_SHA"',
    ...(mirror ? [
      '      attempt() {',
      '        docker buildx imagetools create --tag "$MIRROR:sha-$GITHUB_SHA" "$MIRROR@$mirror_digest" 2>&1 | tee "$ATTEMPT_LOG"',
      '      }',
      '      with_retry "tag $MIRROR:sha-$GITHUB_SHA"',
    ] : []),
    '      echo "hit=true" >> "$GITHUB_OUTPUT"',
    '      echo "$REPO: reused $own_digest (fingerprint match: source $KEY), not rebuilt" | tee -a "$GITHUB_STEP_SUMMARY"',
    '    else',
    '      echo "hit=false" >> "$GITHUB_OUTPUT"',
    '      echo "$REPO: rebuilt (no build of the source $KEY yet)" | tee -a "$GITHUB_STEP_SUMMARY"',
    '    fi',
    '    rm -f "$ATTEMPT_LOG"',
  ];
}

/** One build job of images.yml: `image` builds with public values and no environment, `image-sealed` opens the sealed build values of the release environment. */
function imageJob(id: 'image' | 'image-sealed', plans: readonly ImagePlan[], options: ImageJobOptions): string {
  const { registry, project, nodeMajor, environment, platforms, cache, remote, buildkitHost, ciKey, maxParallel, runsOn } = options;
  const publishes = plans.some(plan => plan.deployed || plan.job);
  const sealed = id === 'image-sealed';
  const qemu = platforms.some(platform => platform !== 'linux/amd64');
  const mirror = mirrorsGhcr(registry);
  const shared = sharesBuilds(plans);
  const head = [
    `${id}:`,
    '  timeout-minutes: 30',
    `  runs-on: ${runsOn}`,
    ...(sealed ? ['  if: ${{ inputs.release }}', ...(ciKey ? [] : [`  environment: ${unitSlug(environment)}`])] : []),
    '  permissions:', '    contents: read', '    packages: write',
    // One job per image would open that many ssh and buildx connections at once: max-parallel caps them (ci.imageMaxParallel). fail-fast stays false: one failure cancels no other image.
    '  strategy:', '    fail-fast: false', `    max-parallel: ${maxParallel}`, '    matrix:', '      include:',
    ...matrixEntries(plans).map(line => `        ${line}`),
    // npm's own fetch retries, beside the retry of the step that runs it (an ECONNRESET mid-install).
    '  env:', ...Object.entries(NPM_FETCH_ENV).map(([name, value]) => `    ${name}: "${value}"`),
    '  steps:',
  ];
  const steps = [
    ...options.guard,
    `- uses: ${CHECKOUT}`,
    '- name: release tag matches package version',
    '  if: ${{ inputs.release }}',
    '  shell: bash',
    '  run: |',
    '    [[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1',
    `    ${TAG_MATCHES_VERSION}`,
    '- name: image repository',
    '  id: names',
    '  shell: bash',
    '  env:',
    '    NAME: ${{ matrix.name }}',
    ...(shared ? ['    ALIASES: ${{ matrix.aliases }}'] : []),
    '  run: |',
    '    owner="${GITHUB_REPOSITORY_OWNER,,}"',
    `    prefix="${imagePrefix(registry, project)}"`,
    '    echo "repo=${prefix}${NAME}" >> "$GITHUB_OUTPUT"',
    // The other names of a build shared by several published names (groupPlans): one repository each, tagged after the build.
    ...(shared ? [
      '    repos="${prefix}${NAME}"; others=""',
      '    for alias in $ALIASES; do repos="$repos ${prefix}${alias}"; others="$others ${prefix}${alias}"; done',
      '    echo "repos=$repos" >> "$GITHUB_OUTPUT"',
      '    echo "others=${others# }" >> "$GITHUB_OUTPUT"',
    ] : ['    echo "repos=${prefix}${NAME}" >> "$GITHUB_OUTPUT"']),
    ...(mirror ? [`    echo "mirror=${imagePrefix(null, project)}\${NAME}" >> "$GITHUB_OUTPUT"`] : []),
    ...(qemu ? [`- uses: ${SETUP_QEMU}`] : []),
    ...(buildkitHost ? [...buildkitHostSteps(), `- uses: ${SETUP_BUILDX}`, `  if: \${{ !(${OWN_RUNNER}) }}`] : remote ? [...remoteBuilderSteps(), `- uses: ${SETUP_BUILDX}`, "  if: ${{ steps.builder.outputs.remote != 'true' }}"] : [`- uses: ${SETUP_BUILDX}`]),
    ...(publishes ? [`- uses: ${DOCKER_LOGIN}`, '  if: ${{ inputs.push }}', '  with:', ...loginLines(registry).map(line => `    ${line}`)] : []),
    ...(publishes && mirror ? [`- uses: ${DOCKER_LOGIN}`, '  if: ${{ inputs.push }}', '  with:', ...loginLines(null).map(line => `    ${line}`)] : []),
    // The key is derived by the app's own CLI, so every image installs the app (the build values of a front end need it anyway).
    `- uses: ${SETUP_NODE}`,
    '  with:', `    node-version: ${nodeMajor}`, `    cache: ${NPM_CACHE}`,
    // A transient network failure of the install is retried (generated bash, no third-party action); a real one fails at once.
    '- name: install the app',
    '  shell: bash',
    '  run: |',
    '    set -euo pipefail',
    ...retryLibrary('    '),
    '    attempt() {',
    '      npm ci --ignore-scripts 2>&1 | tee "$ATTEMPT_LOG"',
    '    }',
    '    with_retry "npm ci"',
    '    rm -f "$ATTEMPT_LOG"',
    ...(sealed ? ['- name: install SOPS', '  if: ${{ matrix.args }}', `  uses: ${INSTALL_SOPS}`, '  with:', '    version: v3.13.2', ...installAgeSteps('${{ matrix.args }}')] : []),
    '- name: public build values',
    '  id: args',
    '  if: ${{ matrix.args }}',
    '  env:',
    ...(sealed ? ['    SOPS_AGE_KEY: ${{ secrets.SOPS_AGE_KEY }}'] : []),
    '    IMAGE_NAME: ${{ matrix.name }}',
    `  run: npx --no-install starci app stack build-args --env ${environment} --image "$IMAGE_NAME"`,
    ...sourceKeySteps(options),
    ...reuseStep(plans, options),
    ...(checksImages(plans) ? checkStep(options) : []),
    // The build is bash, not docker/build-push-action: a `uses:` step cannot be looped and its output cannot be read, and a failure is retried only when its output says it is
    // transient. Every input of the action is a flag here: file, build-arg, platform, tag, label, SBOM and provenance (mode=max), cache, push.
    ...(cache === 'gha' ? [`- uses: ${GITHUB_RUNTIME}`] : []),
    '- name: build and push the image',
    "  if: ${{ steps.reuse.outputs.hit != 'true' }}",
    '  shell: bash',
    '  env:',
    '    DOCKERFILE: ${{ matrix.file }}',
    '    BUILD_ARGS: ${{ steps.args.outputs.args }}',
    `    PUSH: \${{ inputs.push && ${pushedExpression(plans)} }}`,
    '    REPO: ${{ steps.names.outputs.repo }}',
    // `in-<key>` names the digest by the content it was built from: only this push writes it, and the next run of the same source finds it (reuseStep).
    '    IN_TAG: ${{ steps.key.outputs.in_tag }}',
    ...(mirror ? ['    MIRROR: ${{ steps.names.outputs.mirror }}', '    IN_TAG_MIRROR: ${{ steps.key.outputs.in_tag_mirror }}'] : []),
    '    LABEL: ${{ steps.key.outputs.label }}',
    // The reuse step logs `reused <digest>` or `rebuilt`; a build it never looked up for (no source key, force_rebuild, a run that does not push) logs its own line.
    '    LOOKED_UP: ${{ steps.reuse.outcome }}',
    ...imageCacheLines(cache, publishes).map(line => `    ${line.replace(/^cache-from:/u, 'CACHE_FROM:').replace(/^cache-to:/u, 'CACHE_TO:')}`),
    '  run: |',
    '    set -euo pipefail',
    ...retryLibrary('    '),
    '    flags=()',
    `    ${COMMIT_FLAG}`,
    '    while IFS= read -r line; do if [[ -n "$line" ]]; then flags+=(--build-arg "$line"); fi; done <<<"$BUILD_ARGS"',
    // Immutable and per commit; the release name v<version> is added below without a rebuild, so the digest the checks proved is the one that ships.
    '    tags=(--tag "$REPO:sha-$GITHUB_SHA")',
    '    if [[ -n "$IN_TAG" ]]; then tags+=(--tag "$IN_TAG"); fi',
    ...(mirror ? ['    tags+=(--tag "$MIRROR:sha-$GITHUB_SHA")', '    if [[ -n "$IN_TAG_MIRROR" ]]; then tags+=(--tag "$IN_TAG_MIRROR"); fi'] : []),
    '    if [[ -n "$LABEL" ]]; then flags+=(--label "$LABEL"); fi',
    '    if [[ "$PUSH" == true ]]; then flags+=(--push); fi',
    '    if [[ -n "$CACHE_FROM" ]]; then flags+=(--cache-from "$CACHE_FROM"); fi',
    '    if [[ -n "$CACHE_TO" ]]; then flags+=(--cache-to "$CACHE_TO"); fi',
    '    attempt() {',
    // The SBOM and the provenance are attached to the pushed digest (OCI attestations); a build that is not pushed is only a proof that the Dockerfile builds.
    `      docker buildx build --file "$DOCKERFILE" --platform ${platforms.join(',')} --sbom=true --provenance=mode=max "\${tags[@]}" "\${flags[@]}" . 2>&1 | tee "$ATTEMPT_LOG"`,
    '    }',
    '    with_retry "image build of $REPO"',
    '    if [[ "${LOOKED_UP:-}" != success ]]; then echo "$REPO: rebuilt (no fingerprint lookup: no source key, force_rebuild or a run that does not push)"; fi',
    '    rm -f "$ATTEMPT_LOG"',
    ...(shared ? [
      '- name: the other names of this build',
      `  if: \${{ inputs.push && ${pushedExpression(plans)} && steps.names.outputs.others != '' }}`,
      '  shell: bash',
      '  env:',
      '    REPO: ${{ steps.names.outputs.repo }}',
      '    OTHERS: ${{ steps.names.outputs.others }}',
      '    KEY: ${{ steps.key.outputs.key }}',
      '  run: |',
      '    set -euo pipefail',
      ...retryLibrary('    '),
      ...lookupDigestFunction('    '),
      '    if ! lookup_digest "$REPO:sha-$GITHUB_SHA"; then echo "::error::no digest for $REPO:sha-$GITHUB_SHA"; exit 1; fi',
      '    for other in $OTHERS; do',
      '      tags=(--tag "$other:sha-$GITHUB_SHA")',
      '      if [[ -n "$KEY" ]]; then tags+=(--tag "$other:in-$KEY"); fi',
      '      attempt() {',
      '        docker buildx imagetools create "${tags[@]}" "$REPO@$digest" 2>&1 | tee "$ATTEMPT_LOG"',
      '      }',
      '      with_retry "tag $other"',
      '    done',
      '    rm -f "$ATTEMPT_LOG"',
    ] : []),
    '- name: tag the release',
    `  if: \${{ inputs.release && inputs.push && ${pushedExpression(plans)} }}`,
    '  shell: bash',
    '  env:',
    '    REPOS: ${{ steps.names.outputs.repos }}',
    '  run: |',
    '    set -euo pipefail',
    ...retryLibrary('    '),
    '    for REPO in $REPOS; do',
    '      attempt() {',
    '        docker buildx imagetools create --tag "$REPO:$GITHUB_REF_NAME" "$REPO:sha-$GITHUB_SHA" 2>&1 | tee "$ATTEMPT_LOG"',
    '      }',
    '      with_retry "release tag of $REPO"',
    '    done',
    '    rm -f "$ATTEMPT_LOG"',
    ...(remote ? remoteBuilderCleanup() : []),
    ...(buildkitHost ? buildkitHostCleanup() : []),
  ];
  return lines([...head, ...steps.map(step => `    ${step}`)], '  ');
}

/**
 * The nightly proof of the key (the job image-verify of image-verify.yml): one deployed image with no sealed build values is picked at
 * random, its key derived, and the build the registry holds under `in-<key>` compared with a fresh build of the same source (no cache, no reuse). The two are compared by what is in
 * them (the file paths of their root filesystems, minus the folders every run rewrites, and the layer count), since a build is not bit-for-bit repeatable; a difference means a build
 * input the key does not cover (an unlisted file, a base that moved, a network step) and fails the job. An image whose key has no build in the registry yet is a notice.
 */
function imageVerifyJob(plans: readonly ImagePlan[], options: ImageJobOptions): string {
  const { registry, project, nodeMajor, environment, platforms, trustedRunsOn: runsOn } = options;
  const candidates = plans.filter(plan => plan.deployed && !plan.sealed);
  if (!candidates.length) return '';
  const platform = platforms[0] ?? 'linux/amd64';
  const listed = candidates.map(plan => `"${plan.name} ${plan.file} ${plan.args}"`).join(' ');
  return lines([
    'image-verify:',
    "  if: ${{ github.ref != 'refs/heads/dev' }}",
    '  timeout-minutes: 60',
    `  runs-on: ${runsOn}`,
    '  permissions:', '    contents: read', '    packages: read',
    '  steps:',
    `    - uses: ${CHECKOUT}`,
    `    - uses: ${SETUP_BUILDX}`,
    `    - uses: ${DOCKER_LOGIN}`,
    '      with:', ...loginLines(registry).map(line => `        ${line}`),
    `    - uses: ${SETUP_NODE}`,
    '      with:', `        node-version: ${nodeMajor}`, `        cache: ${NPM_CACHE}`,
    '    - run: npm ci --ignore-scripts',
    '    - name: pick one image at random',
    '      id: pick',
    '      shell: bash',
    '      run: |',
    '        set -euo pipefail',
    '        owner="${GITHUB_REPOSITORY_OWNER,,}"',
    `        images=(${listed})`,
    '        read -r name file args <<<"${images[RANDOM % ${#images[@]}]}"',
    '        {',
    '          echo "name=$name"; echo "file=$file"; echo "args=$args"',
    `          echo "repo=${imagePrefix(registry, project)}$name"`,
    '        } >> "$GITHUB_OUTPUT"',
    '        echo "image-verify: $name"',
    '    - name: public build values',
    '      id: args',
    "      if: ${{ steps.pick.outputs.args == 'true' }}",
    '      env:', '        IMAGE_NAME: ${{ steps.pick.outputs.name }}',
    `      run: npx --no-install starci app stack build-args --env ${environment} --image "$IMAGE_NAME"`,
    '    - name: source key and the build the registry holds for it',
    '      id: held',
    '      shell: bash',
    '      env:',
    '        IMAGE_NAME: ${{ steps.pick.outputs.name }}',
    '        DOCKERFILE: ${{ steps.pick.outputs.file }}',
    '        BUILD_ARGS: ${{ steps.args.outputs.args }}',
    '        REPO: ${{ steps.pick.outputs.repo }}',
    '      run: |',
    '        set -euo pipefail',
    '        printf \'%s\\n\' "$BUILD_ARGS" > "$RUNNER_TEMP/build-args"',
    `        key=$(npx --no-install starci app artifact key --kind image --name "$IMAGE_NAME" --file "$DOCKERFILE" --build-args-file "$RUNNER_TEMP/build-args" --part platforms=${platforms.join(',')} --part builder=${options.builder})`,
    '        echo "key=$key" >> "$GITHUB_OUTPUT"',
    '        if digest=$(docker buildx imagetools inspect "$REPO:in-$key" --format \'{{json .Manifest}}\' 2>/dev/null | jq -r .digest) && [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then',
    '          echo "digest=$digest" >> "$GITHUB_OUTPUT"',
    '        else',
    '          echo "::notice::$REPO holds no build of the source $key yet: nothing to compare"',
    '        fi',
    '    - name: build the same source again, reusing nothing',
    "      if: ${{ steps.held.outputs.digest != '' }}",
    '      shell: bash',
    '      env:',
    '        DOCKERFILE: ${{ steps.pick.outputs.file }}',
    '        BUILD_ARGS: ${{ steps.args.outputs.args }}',
    '      run: |',
    '        set -euo pipefail',
    '        flags=()',
    '        while IFS= read -r line; do if [[ -n "$line" ]]; then flags+=(--build-arg "$line"); fi; done <<<"$BUILD_ARGS"',
    `        docker buildx build --no-cache --pull --load --platform ${platform} --provenance=false --sbom=false "\${flags[@]}" -f "$DOCKERFILE" -t starci-verify:fresh .`,
    '    - name: compare it with the build the registry holds',
    "      if: ${{ steps.held.outputs.digest != '' }}",
    '      shell: bash',
    '      env:',
    '        REPO: ${{ steps.pick.outputs.repo }}',
    '        DIGEST: ${{ steps.held.outputs.digest }}',
    '      run: |',
    '        set -euo pipefail',
    `        docker pull --platform ${platform} "$REPO@$DIGEST" >/dev/null`,
    // The folders every build rewrites (caches, logs, temporary files) are no difference: the paths a build puts on the image are the comparison.
    '        paths() { local id; id=$(docker create "$1"); docker export "$id" | tar -tf - | grep -vE \'^(tmp|var/cache|var/log|root/\\.npm|root/\\.cache|run)/\' | sort; docker rm "$id" >/dev/null; }',
    '        paths "$REPO@$DIGEST" > "$RUNNER_TEMP/held.paths"',
    '        paths starci-verify:fresh > "$RUNNER_TEMP/fresh.paths"',
    '        held_layers=$(docker image inspect "$REPO@$DIGEST" --format \'{{len .RootFS.Layers}}\')',
    '        fresh_layers=$(docker image inspect starci-verify:fresh --format \'{{len .RootFS.Layers}}\')',
    '        same=true',
    '        diff -u "$RUNNER_TEMP/held.paths" "$RUNNER_TEMP/fresh.paths" > "$RUNNER_TEMP/paths.diff" || same=false',
    '        [[ "$held_layers" == "$fresh_layers" ]] || same=false',
    '        if [[ "$same" != true ]]; then',
    '          head -60 "$RUNNER_TEMP/paths.diff"',
    '          echo "::error::the build held for the source ${{ steps.held.outputs.key }} is not what a fresh build of it makes ($held_layers layers held, $fresh_layers fresh): a build input is missing from the key (an unlisted file, a base that moved, a step that reads the network)"',
    '          exit 1',
    '        fi',
    '        echo "image-verify: $REPO matches a fresh build of the source ${{ steps.held.outputs.key }} ($held_layers layers, $(wc -l < "$RUNNER_TEMP/held.paths") paths)" | tee -a "$GITHUB_STEP_SUMMARY"',
  ], '  ');
}

/** The collect job: the digests this run pushed under sha-<sha>, as the JSON the deploy takes. The images of sealed build values exist only on a release run. */
function collectJob(plans: readonly ImagePlan[], jobs: readonly string[], project: string, { runsOn, registry, guard }: ImageJobOptions): string {
  const waits = jobs.map(job => (job === 'image' ? "needs.image.result == 'success'" : "(needs.image-sealed.result == 'success' || needs.image-sealed.result == 'skipped')"));
  const list = plans.filter(plan => plan.deployed).flatMap(plan => plan.services.map(service => `${service} ${plan.name} ${plan.sealed}`));
  return lines([
    'collect:',
    `  needs: [${jobs.join(', ')}]`,
    `  if: \${{ !cancelled() && inputs.push && ${waits.join(' && ')} }}`,
    '  timeout-minutes: 10',
    `  runs-on: ${runsOn}`,
    '  permissions:', '    contents: read', '    packages: read',
    '  outputs:', '    refs: ${{ steps.refs.outputs.refs }}',
    '  steps:',
    ...guard.map(step => `    ${step}`),
    `    - uses: ${SETUP_BUILDX}`,
    `    - uses: ${DOCKER_LOGIN}`,
    '      with:', ...loginLines(registry).map(line => `        ${line}`),
    '    - name: pushed digests',
    '      id: refs',
    '      shell: bash',
    '      env:', '        RELEASE: ${{ inputs.release }}',
    '      run: |',
    '        set -euo pipefail',
    ...retryLibrary('        '),
    ...lookupDigestFunction('        '),
    '        owner="${GITHUB_REPOSITORY_OWNER,,}"',
    "        refs='{}'",
    '        while read -r service app sealed; do',
    '          if [[ "$sealed" == true && "$RELEASE" != true ]]; then continue; fi',
    `          repo="${imagePrefix(registry, project)}\${app}"`,
    '          if ! lookup_digest "$repo:sha-$GITHUB_SHA"; then echo "::error::no pushed digest for the image of ${service}"; exit 1; fi',
    "          refs=$(jq -c --arg service \"$service\" --arg ref \"$repo@$digest\" '. + {($service): $ref}' <<<\"$refs\")",
    "        done <<'LIST'",
    ...list.map(entry => `        ${entry}`),
    '        LIST',
    '        echo "refs=$refs" >> "$GITHUB_OUTPUT"',
  ], '  ');
}

/**
 * The chart job of images.yml: on a release tag run, once every image job is green (so the images the chart names are tagged v<version>), each chart of
 * `images.charts` is packaged with version and appVersion set to the release version (the tag v<version>, which the release step proved equals package.json's
 * version; the version committed in Chart.yaml is not read), the job logs in to the images' registry with the same login as the image push and `helm push`es it.
 */
function chartJob(charts: readonly ChartPublish[], imageJobs: readonly string[], { runsOn, registry, guard }: ImageJobOptions): string {
  const waits = imageJobs.map(job => (job === 'image' ? "needs.image.result == 'success'" : "(needs.image-sealed.result == 'success' || needs.image-sealed.result == 'skipped')"));
  const [host = '', user = '', password = ''] = loginLines(registry).map(line => line.slice(line.indexOf(': ') + 2));
  return lines([
    'chart:',
    ...(imageJobs.length ? [`  needs: [${imageJobs.join(', ')}]`] : []),
    `  if: \${{ !cancelled() && inputs.release && inputs.push${waits.map(wait => ` && ${wait}`).join('')} }}`,
    '  timeout-minutes: 10',
    `  runs-on: ${runsOn}`,
    '  permissions:', '    contents: read', '    packages: write',
    '  strategy:', '    fail-fast: false', '    matrix:', '      include:',
    ...charts.flatMap(chart => [`        - path: ${chart.path}`, `          repository: ${chart.repository}`]),
    '  steps:',
    ...guard.map(step => `    ${step}`),
    `    - uses: ${CHECKOUT}`,
    '    - name: release tag matches package version',
    '      shell: bash',
    '      run: |',
    '        [[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1',
    `        ${TAG_MATCHES_VERSION}`,
    `    - uses: ${SETUP_HELM}`,
    '      with:', `        version: ${HELM_VERSION}`, '        checksum-policy: required',
    '    - name: package the chart at the release version',
    '      id: package',
    '      shell: bash',
    '      env:', '        CHART: ${{ matrix.path }}',
    '      run: |',
    '        set -euo pipefail',
    '        version="${GITHUB_REF_NAME#v}"',
    '        dest="$RUNNER_TEMP/chart"',
    '        mkdir -p "$dest"',
    // A chart with dependencies (an umbrella: its Chart.lock pins them, its charts/*.tgz are not committed) gets them first, exactly as locked.
    '        if [[ -f "$CHART/Chart.lock" ]]; then helm dependency build "$CHART"; fi',
    '        helm package "$CHART" --version "$version" --app-version "$version" --destination "$dest"',
    '        files=("$dest"/*.tgz)',
    '        [[ ${#files[@]} == 1 && -f "${files[0]}" ]] || { echo "::error::helm package wrote no single archive for $CHART"; exit 1; }',
    '        echo "file=${files[0]}" >> "$GITHUB_OUTPUT"',
    '    - name: push the chart',
    '      shell: bash',
    '      env:',
    `        REGISTRY_USER: ${user}`,
    `        REGISTRY_PASSWORD: ${password}`,
    '        REPOSITORY: ${{ matrix.repository }}',
    '        FILE: ${{ steps.package.outputs.file }}',
    '      run: |',
    '        set -euo pipefail',
    `        printf '%s' "$REGISTRY_PASSWORD" | helm registry login ${host} --username "$REGISTRY_USER" --password-stdin`,
    '        helm push "$FILE" "$REPOSITORY"',
  ], '  ');
}

/**
 * The text blocks of images.yml, the reusable workflow ci.yml calls. imageJobs holds the build jobs (public values; sealed values bound to the
 * release environment, release runs only) and the collect job when an image is deployed; imageWorkflowOutputs the `refs` output of the call.
 */
function imageWorkflowVariables(stack: DeclaredStack, project: string, apps: readonly ImageApp[], nodeMajor: string, environment: string): Record<string, string> {
  const plans = imagePlans(apps, stack);
  // One build per Dockerfile and arguments; the collect job still lists every published name.
  const built = groupPlans(plans);
  const publicPlans = built.filter(plan => !plan.sealed);
  const sealedPlans = built.filter(plan => plan.sealed);
  const platforms = platformsOf(stack.environments ?? []);
  // The remote builder is the server's own architecture, amd64; a multi-architecture build stays on the runner with QEMU.
  const shared = sharedImages(stack);
  const remote = shared && stack.imageBuilder === 'remote' && platforms.every(platform => platform === 'linux/amd64');
  // The runner's own BuildKit only on the app's own runner, which alone can set BUILDKIT_HOST; on the hosted image the runner's builder stays.
  const buildkitHost = shared && stack.imageBuilder === 'buildkit-host' && (stack.runner ?? GITHUB_RUNNER).use !== 'github';
  const ciKey = (stack.environments ?? []).some(entry => entry.name === environment && entry.custody === 'ci-key');
  // A remote BuildKit caches in the registry: the GitHub Actions cache answers a daemon off the runner with an error page (nivoos v0.0.23, 2026-12-12).
  const cache = remote ? 'registry' : stack.imageCache ?? 'gha';
  const registry = stack.registry?.mirrorGhcr && !shared ? { ...stack.registry, mirrorGhcr: false } : stack.registry ?? null;
  const checksOnly = !plans.some(plan => plan.deployed || plan.job) && !stack.charts?.length;
  const options: ImageJobOptions = { guard: productionImageGuard(stack, checksOnly), builder: remote ? 'remote' : buildkitHost ? 'buildkit-host' : 'runner', registry, project, nodeMajor, environment, platforms, cache, remote, buildkitHost, ciKey, maxParallel: declaredImageMaxParallel(stack.imageMaxParallel), runsOn: runnerRunsOn(stack.runner ?? GITHUB_RUNNER, { pullRequests: true }), trustedRunsOn: runnerRunsOn(stack.runner ?? GITHUB_RUNNER) };
  const jobs = [...(publicPlans.length ? ['image'] : []), ...(sealedPlans.length ? ['image-sealed'] : [])];
  const collect = plans.some(plan => plan.deployed) && jobs.length > 0;
  const charts = stack.charts ?? [];
  // The push login of a registry other than ghcr.io is two repository secrets (images.registry.pushSecret): a called workflow reads them only by inheritance.
  const pushLogin = (options.registry?.pushSecret ?? null) !== null && (jobs.length > 0 || charts.length > 0);
  return {
    imageJobs: [
      ...(publicPlans.length ? [imageJob('image', publicPlans, options)] : []),
      ...(sealedPlans.length ? [imageJob('image-sealed', sealedPlans, options)] : []),
      ...(collect ? [collectJob(plans, jobs, project, options)] : []),
      ...(charts.length ? [chartJob(charts, jobs, options)] : []),
    ].join('\n\n'),
    imageWorkflowOutputs: collect ? lines(['outputs:', '  refs:', '    description: JSON object, service -> repository@sha256:digest of the images this run pushed', '    value: ${{ jobs.collect.outputs.refs }}'], '    ') : '',
    // The builder secrets and the registry's push login reach the reusable workflow by inheritance: declaring them under workflow_call.secrets would
    // hide the release environment's own SOPS_AGE_KEY from the sealed job's expressions. A ci-key release environment's sealed job reads the repository's
    // SOPS_AGE_KEY, and a sealed job bound to its Environment that Environment's SOPS_AGE_KEY: a called workflow sees either only by inheritance.
    ciImageSecrets: (remote && jobs.length > 0) || sealedPlans.length > 0 || pushLogin ? block(['secrets: inherit'], '    ') : '',
    imagesCollected: collect ? 'true' : '',
    // The nightly proof of the keys (image-verify.yml).
    imageVerifyJob: jobs.length > 0 ? imageVerifyJob(built, options) : '',
  };
}

/**
 * The environments CI deploys from a release tag: every one with deploy.auto, in declared order. A Swarm one through stack-deploy.yml, a k3s one through
 * k3s-deploy.yml (`stacks-deploy-config-invalid` admits auto on a k3s environment only inside its GitHub Environment and with a sealed remote; with deploy.dispatch.actors beside it,
 * the guard of k3s-deploy.yml deploys only a release tag one of them pushed).
 */
const autoDeployed = (environments: readonly DeployEnvironment[]): DeployEnvironment[] => environments.filter(environment => environment.auto);
const isK3s = (environment: DeployEnvironment): boolean => environment.kind === 'k3s';

const VERDICT_INDENT = ' '.repeat(10);
/**
 * The text of ci.yml that says what a release tag run does, from what is rendered: the images retagged v<version>, the charts when `images.charts` lists some,
 * the deploy jobs when an environment declares deploy.auto. `ciReleaseSummary` closes the header's first line, `ciReleaseRun` the `tag v*` line, and
 * `verdictDeploy` the verdict's summary lines (with no deploy job the run says that it deploys nothing, never that a deploy runs).
 */
function releaseTextVariables(auto: readonly DeployEnvironment[], charts: boolean): Record<string, string> {
  const names = auto.map(environment => environment.name).join(', ');
  const published = `the images are tagged v<version>${charts ? ' and the Helm charts of images.charts are published at that version' : ''}`;
  const verdictDeploy = auto.length ? [
    '# The deploy jobs run only on a release run with this verdict green; the summary says which, so a deploy that does not run is never silent.',
    'if [[ "$RELEASE" != true ]]; then echo "deploy: not run, because this is not a release tag run" >> "$GITHUB_STEP_SUMMARY"',
    'elif [[ "$fail" != 0 ]]; then echo "::error::deploy blocked, because the verdict failed (see the errors above)"; echo "deploy: blocked, because the verdict failed" >> "$GITHUB_STEP_SUMMARY"',
    'else',
    '  runs="" held=""',
    `  for unit in ${auto.map(environment => environment.name).join(' ')}; do`,
    '    if waits "$unit"; then held="$unit"; fi',
    '    if [[ -z "$held" ]]; then runs="$runs $unit"; else echo "deploy: $unit is not deployed, because $held waits for its cutover" >> "$GITHUB_STEP_SUMMARY"; fi',
    '  done',
    '  if [[ -n "$runs" ]]; then echo "deploy: runs (release tag run, verdict green):$runs" >> "$GITHUB_STEP_SUMMARY"; fi',
    'fi',
  ] : [
    '# No environment declares deploy.auto, so no run of this workflow deploys; the summary says so, so a missing deploy is never mistaken for a skipped one.',
    'echo "deploy: none, no environment declares deploy.auto (it is rolled by starci app stack deploy)" >> "$GITHUB_STEP_SUMMARY"',
  ];
  return {
    ciReleaseSummary: auto.length ? `on a release tag ${published}, and a green verdict deploys ${names}${auto.some(entry => isK3s(entry) && entry.approval === 'reviewers') ? ' (a k3s environment with approval reviewers once a reviewer of its GitHub Environment approves)' : ''}.` : `on a release tag ${published}; nothing deploys from CI (no environment declares deploy.auto).`,
    ciReleaseRun: `plan, checks and images in parallel (${published}), the verdict${auto.length ? `, then the deploy of ${names}` : ''}`,
    verdictDeploy: lines(verdictDeploy, VERDICT_INDENT),
  };
}

/**
 * The deploy jobs of ci.yml: one call per environment with deploy.auto, in declared order, each after the one before it: the reusable stack-deploy.yml
 * for a Swarm environment, k3s-deploy.yml for a k3s one (its job binds the GitHub Environment: its v* tag rule, and its required reviewers when declared, hold it before any step runs).
 */
function ciDeployVariables(stack: DeclaredStack, collected: boolean): Record<string, string> {
  const auto = autoDeployed(stack.environments ?? []);
  const jobs = auto.map((environment, index) => {
    const before = index > 0 ? `deploy-${unitSlug(auto[index - 1]!.name)}` : '';
    const previous = before ? `, ${before}` : '';
    // A skipped need skips its dependents through the whole chain, even past the verdict's always(): a gate switched off (lint, test, coverage
    // left out on purpose) silently cancelled the release deploy. So the deploy runs on its own status check and names every result it needs:
    // the verdict green (it judged the gates, the off ones included), the images pushed, the environment before it deployed. A unit pending its
    // cutover is not deployed (cutoverVariables), and neither is one after it: the order of the declaration is the order of the promotion.
    const results = ['verdict', ...(collected ? ['images'] : []), ...(before ? [before] : [])].map(job => ` && needs.${job}.result == 'success'`).join('');
    return lines([
      `deploy-${unitSlug(environment.name)}:`,
      `  needs: [plan, verdict${collected ? ', images' : ''}${previous}]`,
      `  if: \${{ !cancelled() && needs.plan.outputs.release == 'true' && ${notPending(environment.name)}${results} }}`,
      '  permissions:', '    contents: read', '    packages: read', '    actions: read',
      '  concurrency:', `    group: deploy-${unitSlug(environment.name)}`, '    cancel-in-progress: false',
      `  uses: ./.github/workflows/${isK3s(environment) ? K3S_DEPLOY_WORKFLOW : 'stack-deploy.yml'}`,
      // A called workflow reads only the secrets its caller passes, an Environment secret of its bound job included (`deploy-workflow` stackDeployCaller):
      // without the inheritance SOPS_AGE_KEY is empty. A bound job reads its Environment's key, a ci-key one the repository's.
      '  secrets: inherit',
      '  with:',
      `    environment: ${(parseUnit(environment.name) as StackUnit).env}`,
      `    stack: ${(parseUnit(environment.name) as StackUnit).stack}`,
      '    operation: deploy',
      // A k3s release deploys the images CI tagged with the release tag (the chart's image.tag); a Swarm one the digests the images job collected.
      ...(isK3s(environment) ? [] : ['    auto: true', ...(collected ? ['    images: ${{ needs.images.outputs.refs }}'] : []), '    ci_run: ${{ needs.plan.outputs.ci_run }}']),
    ], '  ');
  });
  return { ciDeployJobs: jobs.length ? `\n${jobs.join('\n\n')}\n` : '', ...ciPreflightVariables(stack.environments ?? []) };
}

/**
 * The k3s units a release tag run of ci.yml preflights: the ones it deploys (deploy.auto) and the ones only a manual run by their actors deploys (deploy.dispatch).
 * A unit with approval reviewers is left out: its GitHub Environment would hold the images for a reviewer; its deploy job still runs the preflight first.
 */
export const preflightUnits = (environments: readonly DeployEnvironment[]): DeployEnvironment[] => environments.filter(environment => isK3s(environment) && environment.approval !== 'reviewers' && (environment.auto || (environment.actors ?? []).length > 0));

/**
 * The preflight of ci.yml (contexts/work/release.md): one call of k3s-deploy.yml with operation preflight per k3s unit a release deploys, on a release
 * tag run only, and the images job waits for every one of them, so a cluster that cannot take the release (a chart that does not render, a Secret or key missing, a
 * probe that fails, a server tool missing) fails the run with a named reason before anything is built. On any other run the preflight jobs are skipped and the
 * images job runs as before; without a k3s unit nothing changes. A unit the plan found pending its cutover (cutoverVariables) is not preflighted either:
 *   ciPreflightJobs  the jobs, before the images job
 *   ciImagesNeeds    the needs of the images job
 *   ciImagesIf       its condition: a skipped preflight lets it run, a failed one stops it
 *   verdictPreflightNeed, verdictPreflightCheck   the verdict needs every preflight and wants it green on a release tag, idle on any other run and for a
 *                    unit pending its cutover, and for no other
 */
function ciPreflightVariables(environments: readonly DeployEnvironment[]): Record<string, string> {
  const units = preflightUnits(environments);
  if (units.length === 0) return { ciPreflightJobs: '', ciImagesNeeds: 'plan', ciImagesIf: "${{ needs.plan.outputs.images == 'true' }}", verdictPreflightNeed: '', verdictPreflightCheck: '' };
  const ids = units.map(environment => `preflight-${unitSlug(environment.name)}`);
  const jobs = units.map((environment, index) => lines([
    `${ids[index]}:`,
    '  needs: plan',
    `  if: \${{ needs.plan.outputs.release == 'true' && ${notPending(environment.name)} }}`,
    '  permissions:', '    contents: read',
    `  uses: ./.github/workflows/${K3S_DEPLOY_WORKFLOW}`,
    // The preflight reads the unit's sealed CI transport like the deploy does: the Environment's SOPS_AGE_KEY reaches the called workflow only inherited.
    '  secrets: inherit',
    '  with:',
    `    environment: ${(parseUnit(environment.name) as StackUnit).env}`,
    `    stack: ${(parseUnit(environment.name) as StackUnit).stack}`,
    '    operation: preflight',
  ], '  '));
  const passed = ids.map(id => `(needs.${id}.result == 'success' || needs.${id}.result == 'skipped')`).join(' && ');
  return {
    ciPreflightJobs: `${jobs.join('\n\n')}\n\n`,
    ciImagesNeeds: `[plan, ${ids.join(', ')}]`,
    ciImagesIf: `\${{ !cancelled() && needs.plan.result == 'success' && needs.plan.outputs.images == 'true' && ${passed} }}`,
    verdictPreflightNeed: ids.map(id => `, ${id}`).join(''),
    verdictPreflightCheck: `\n          for unit in ${units.map(environment => environment.name).join(' ')}; do if [[ "$RELEASE" == true ]] && ! waits "$unit"; then expect "preflight-\${unit/\\//-}" success; else expect "preflight-\${unit/\\//-}" idle; fi; done`,
  };
}

/** The condition of a job that reaches `unit`: it is no key of the JSON map of the pending units. `"<unit>":` is only ever a key: a quote inside a reason is escaped there. */
const notPending = (unit: string): string => `!contains(needs.plan.outputs.cutover, '"${unit}":')`;

/**
 * The cutovers of ci.yml (contexts/app/stack.md): on a release tag the plan job asks `starci app stack cutover` which units wait for
 * their cutover, and no job of the run contacts one of them. The question is asked at run time because its answer changes without a sync: a declaration
 * expires, and the runbook removes it. So the steps are rendered for every app whose release reaches a unit, whatever it declares at the sync. An expired or
 * unsound declaration fails the plan, so no job that reaches a server, builds an image or reads a secret starts. Empty when a release reaches no unit:
 *   planCutoverOutput     the output `cutover`, the JSON map of the pending units ({} on a run that is no release)
 *   planCutoverSteps      the install and the question, on a release only
 *   verdictCutoverEnv     that map for the verdict
 *   verdictCutover        `waits <unit>`, true for a pending unit. It reads the date again: a re-run of failed jobs keeps the plan's old answer
 */
function cutoverVariables(environments: readonly DeployEnvironment[], nodeMajor: string): Record<string, string> {
  if (autoDeployed(environments).length === 0 && preflightUnits(environments).length === 0) return { planCutoverOutput: '', planCutoverSteps: '', verdictCutoverEnv: '', verdictCutover: '' };
  const release = "  if: ${{ steps.plan.outputs.release == 'true' }}";
  return {
    planCutoverOutput: block(["cutover: ${{ steps.cutover.outputs.cutover || '{}' }}"], ' '.repeat(6)),
    planCutoverSteps: block([
      '# A unit that declares a pending cutover is not contacted by a release; an expired or unsound declaration fails here, before any unit is.',
      `- uses: ${SETUP_NODE}`, release, '  with:', `    node-version: ${nodeMajor}`, `    cache: ${NPM_CACHE}`,
      '- run: npm ci --ignore-scripts', release,
      '- name: units pending their cutover', '  id: cutover', release, '  run: npx --no-install starci app stack cutover',
    ], ' '.repeat(6)),
    verdictCutoverEnv: block(['CUTOVER: ${{ needs.plan.outputs.cutover }}'], ' '.repeat(10)),
    verdictCutover: block([
      'today=$(date -u +%F)',
      `waits() { jq -e --arg unit "$1" --arg today "$today" '.[$unit] != null and .[$unit].until >= $today' <<<"$CUTOVER" >/dev/null; }`,
      `while IFS= read -r line; do [[ -z "$line" ]] || { echo "::error::HFS_CUTOVER_EXPIRED: $line"; fail=1; }; done < <(jq -r --arg today "$today" 'to_entries[] | select(.value.until < $today) | "\\(.key) was pending its cutover until \\(.value.until), which has passed"' <<<"$CUTOVER")`,
    ], ' '.repeat(10)),
  };
}

/** The repository variable that pauses the automatic deploy of a ci-key unit: STARCI_DEPLOY_PAUSED_<ENV>_<STACK>, its slug upper-cased, - as _. */
export const pausedVariable = (name: string): string => `STARCI_DEPLOY_PAUSED_${unitSlug(name).toUpperCase().replaceAll('-', '_')}`;

/**
 * The custody blocks of stack-deploy.yml. With every environment in environment custody they are the text of the template as it was: the dispatch
 * input is `type: environment`, each job binds `environment: ${{ inputs.environment }}` and the pause reads the Environment variable. With one
 * environment in ci-key custody (a private repository on a plan without Environments):
 *   stackDispatchEnvironment   `choice` with the declared names as options (such a repository has no environment list)
 *   stackJobEnvironment        the binding: the name itself, or '' for a ci-key name, so that job binds no Environment and reads the repository
 *                              secret SOPS_AGE_KEY (the app's CI key)
 *   stackPausedVariable        the pause: STARCI_DEPLOY_PAUSED_<ENV> of the repository for a ci-key name ('false' when unset), else the Environment's
 */
/** The GitHub Environment of the unit a deploy workflow runs: `<env>-<stack>` of its inputs (stack-units.mts unitSlug). */
export const GITHUB_ENVIRONMENT = "format('{0}-{1}', inputs.environment, inputs.stack)";

function custodyVariables(environments: readonly DeployEnvironment[]): Record<string, string> {
  const swarm = environments.filter(environment => environment.kind !== 'k3s');
  const units = swarm.map(environment => parseUnit(environment.name) as StackUnit);
  const choices = {
    stackDispatchEnvironment: `choice${block(['options:', ...[...new Set(units.map(unit => unit.env))].map(env => `  - ${env}`)], ' '.repeat(8))}`,
    stackDispatchStack: `choice${block(['options:', ...[...new Set(units.map(unit => unit.stack))].map(stack => `  - ${stack}`)], ' '.repeat(8))}`,
  };
  const ciKey = units.filter((_, index) => swarm[index]!.custody === 'ci-key');
  if (!ciKey.length) return {
    ...choices,
    stackJobEnvironment: block([`environment: \${{ ${GITHUB_ENVIRONMENT} }}`], '    '),
    stackPausedVariable: '${{ vars.STARCI_DEPLOY_PAUSED }}',
  };
  const bound = ciKey.map(unit => `${GITHUB_ENVIRONMENT} != '${unitSlug(unit.id)}'`).join(' && ');
  const paused = ciKey.map(unit => `(${GITHUB_ENVIRONMENT} == '${unitSlug(unit.id)}' && (vars.${pausedVariable(unit.id)} || 'false'))`).join(' || ');
  return {
    ...choices,
    stackJobEnvironment: block([`environment: \${{ (${bound}) && ${GITHUB_ENVIRONMENT} || '' }}`], '    '),
    stackPausedVariable: `\${{ ${paused} || vars.STARCI_DEPLOY_PAUSED }}`,
  };
}

/** The release unit: the sole image unit, else the first prod unit that deploys images, else the first image unit (empty when none). */
function releaseEnvironment(environments: Record<string, string[]>): string {
  const names = Object.keys(environments);
  return names.length > 1 ? names.find(name => levelOf(name) === 'prod') ?? names[0] as string : names[0] ?? '';
}

/**
 * The text blocks the managed workflows place at the end of a line or on a line of their own (empty when there is nothing to place):
 *   stackInstallAge, stackInstallAgeRollback   the install age step of the deploy job (behind the pause brake) and of the rollback job
 *   k3sInstallAge    the install age step of the deploy and rollback jobs of k3s-deploy.yml
 *   k3sDispatchGuard the first step of every job of k3s-deploy.yml: the actor and tag guard of deploy.dispatch environments
 *   stackGuard       the first step of the deploy job when the app declares no image (it fails with the reason)
 *   imageRegistryHost, imageRegistryUsername, imageRegistryPassword   the registry login of the deploy and rollback jobs (images.registry; ghcr.io with the actor and the workflow token when none)
 *   imageRepoPrefix, imageRefPattern   what an image repository starts with (`<host>/<namespace>/` or `ghcr.io/${owner}/<project>-`), and that host escaped for the immutable-reference check
 *   stackImageList   the `<service> <app>` lines the image step of stack-deploy.yml reads (the registry holds sha-<sha> of each)
 *   stackImageEnv    the env entries of the deploy step: IMAGE_<SERVICE> = repository@digest, from the image step
 *   stackImageArgs   the `--image "<service>=$IMAGE_<SERVICE>" \` continuation lines of the deploy command
 *   stackPassEnv     the env entries of the deploy step for the declared host variables (vars.<NAME>)
 *   imageJobs, imageWorkflowOutputs   the build and collect jobs and the output of images.yml
 *   ciImageSecrets   with ci.imageBuilder remote: `secrets: inherit` on the images call of ci.yml, so images.yml reads the builder secrets
 *   ciDeployJobs     the deploy jobs of ci.yml (one per environment with deploy.auto: stack-deploy.yml for Swarm, k3s-deploy.yml for k3s)
 *   planCutoverOutput, planCutoverSteps, verdictCutoverEnv, verdictCutover   the units a release leaves alone, pending their cutover (cutoverVariables)
 *   ciPreflightJobs, ciImagesNeeds, ciImagesIf   the preflight jobs of ci.yml and the images job waiting for them (ciPreflightVariables)
 *   stackDispatchEnvironment, stackDispatchStack, stackJobEnvironment, stackPausedVariable   the dispatch choices and the custody of the swarm units (custodyVariables)
 *   k3sDispatchEnvironment, k3sDispatchStack   the dispatch choices of k3s-deploy.yml (the environments and stacks of the k3s units)
 *   k3sUnits, stackUnits   the declared units (`<env>/<stack>`, space-separated) the first step of each deploy job admits
 * `apps` are the apps images.yml builds, each with its Dockerfile (the sync module knows the layout).
 */
export function stackWorkflowVariables(declaration: DeclaredStack, project: string, apps: readonly ImageApp[] = [], nodeMajor = '22'): Record<string, string> {
  const { images = [], passEnv = [], imageEnvironments: environments = {}, environments: deploying = [], imageCache = 'gha', imageBuilder = 'runner', imageMaxParallel = DEFAULT_IMAGE_MAX_PARALLEL, runner = GITHUB_RUNNER, registry = null, charts = [], checks = {} } = declaration;
  const guard = images.length ? '' : block([
    '- name: require a declared image',
    '  shell: bash',
    `  run: 'echo "::error::${NO_IMAGES_MESSAGE}"; exit 1'`,
  ]);
  const stack: DeclaredStack = { ...declaration, images, passEnv, imageEnvironments: environments, environments: deploying, imageCache, imageBuilder, imageMaxParallel, runner, registry, charts, checks };
  const [, loginUser = '', loginPassword = ''] = loginLines(registry).map(line => line.slice(line.indexOf(': ') + 2));
  const image = imageWorkflowVariables(stack, project, apps, nodeMajor, releaseEnvironment(environments));
  return {
    imageEnvironment: unitSlug(releaseEnvironment(environments)),
    ciSetupHelm: SETUP_HELM,
    ciHelmVersion: HELM_VERSION,
    ...image,
    ...releaseTextVariables(autoDeployed(deploying), charts.length > 0),
    ...ciDeployVariables(stack, image.imagesCollected === 'true'),
    ...cutoverVariables(deploying, nodeMajor),
    ...custodyVariables(deploying),
    imageRegistryHost: registry?.host ?? DEFAULT_REGISTRY_HOST,
    imageRegistryUsername: loginUser,
    imageRegistryPassword: loginPassword,
    imageRepoPrefix: imagePrefix(registry, project),
    imageRefPattern: (registry?.host ?? DEFAULT_REGISTRY_HOST).replaceAll('.', String.raw`\.`),
    stackGuard: guard,
    stackInstallAge: block(installAgeSteps("${{ steps.pause.outputs.paused != 'true' }}"), ' '.repeat(6)),
    stackInstallAgeRollback: block(installAgeSteps(), ' '.repeat(6)),
    k3sInstallAge: block(installAgeSteps(), ' '.repeat(6)),
    k3sDispatchGuard: lines(dispatchGuardSteps(deploying), ' '.repeat(6)),
    k3sDispatchEnvironment: `choice${block(['options:', ...[...new Set(deploying.filter(entry => entry.kind === 'k3s').map(entry => parseUnit(entry.name) as StackUnit).map(unit => unit.env))].map(env => `  - ${env}`)], ' '.repeat(8))}`,
    k3sDispatchStack: `choice${block(['options:', ...[...new Set(deploying.filter(entry => entry.kind === 'k3s').map(entry => parseUnit(entry.name) as StackUnit).map(unit => unit.stack))].map(stack => `  - ${stack}`)], ' '.repeat(8))}`,
    k3sUnits: deploying.filter(entry => entry.kind === 'k3s').map(entry => parseUnit(entry.name) as StackUnit).map(unit => unit.id).join(' '),
    stackUnits: deploying.filter(entry => entry.kind !== 'k3s').map(entry => parseUnit(entry.name) as StackUnit).map(unit => unit.id).join(' '),
    stackImageList: images.map(entry => `${entry.service} ${publishedName(entry)}`).join('\n          '),
    stackImageEnv: block(images.map(entry => `${envName(entry.service)}: \${{ steps.images.outputs.${entry.service} }}`), ' '.repeat(10)),
    stackImageArgs: block(images.map(entry => `--image "${entry.service}=$${envName(entry.service)}" ${CONTINUE}`), ' '.repeat(12)),
    stackPassEnv: block(passEnv.map(name => `${name}: \${{ vars.${name} }}`), ' '.repeat(10)),
  };
}
