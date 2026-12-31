// stack-images-registry.mts - the ONE reader of the top-level `images.registry` of .starcistacks/application-stacks.yaml (`stacks-deploy-config-invalid`), and the one place that
// names an image repository. The app's images come from this registry (host, namespace, a push secret for CI, a pull secret for the deploy); absent,
// they come from ghcr.io as they always did. `starci app check` (rules/stacks-deploy.mts), `starci app stack` (stack/config.mts, build.mts) and
// the managed CI workflows (managed/stack-images.mts) all read it here, so they cannot disagree. Pure: names and shapes only, never a value.
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { closedFields, collector, patternField, type StackProblem } from './stack-config-kit.mjs';

// reason: a parsed YAML block; closedFields checks its key set and every value is validated field by field.
type Block = any;

/** The registry an app that declares none uses. */
export const DEFAULT_REGISTRY_HOST = 'ghcr.io';

/** The GitHub secret names CI logs in to the registry with (names only; the values live in GitHub). */
export interface PushSecret { username: string; password: string }
/** The sealed member and keys the deploy builds the cluster's image pull Secret from, and the name of that Secret. */
export interface PullSecret { name: string; member: string; usernameKey: string; passwordKey: string }
/** The normalised `images.registry`. */
export interface ImagesRegistry {
  host: string;
  /** The path below the host the images live under (`nivo` gives registry.nivo.vn/nivo/<app>); null keeps the ghcr form <host>/<owner>/<project>-<app>. */
  namespace: string | null;
  visibility: 'public' | 'private';
  pushSecret: PushSecret | null;
  pullSecret: PullSecret | null;
  /** true: CI also pushes every image to ghcr.io/<owner>/<project>-<app> (an optional mirror). */
  mirrorGhcr: boolean;
}

const HOST = /^[a-z0-9][a-z0-9.-]*(?::\d{1,5})?$/u;
const NAMESPACE = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/u;
const KEY = /^[A-Z][A-Z0-9_]*$/u;
const NAME = /^[a-z][a-z0-9-]*$/u;
const FIELDS = { registry: ['host', 'namespace', 'visibility', 'pushSecret', 'pullSecret', 'mirrorGhcr'], push: ['username', 'password'], pull: ['name', 'member', 'usernameKey', 'passwordKey'] };

/** The code of a problem in `images.registry`. */
export const IMAGES_REGISTRY_CODE = 'STACKS_IMAGES_REGISTRY_INVALID';

/** An absent dev registry is valid only for stacks without custom builds. Never inherit the production destination. */
export function devRegistryHost(block: unknown): string | null {
  if (!plain(block) || Object.keys(block).length !== 1 || typeof block.host !== 'string') return null;
  const match = /^127\.0\.0\.1:([1-9]\d{0,4})$/u.exec(block.host);
  return match && Number(match[1]) <= 65535 ? block.host : null;
}

/** `images.registry`: the normalised registry (null when absent) and every problem found. */
export function normalizeImagesRegistry(block: Block, { members }: { members?: Set<string> } = {}): { registry: ImagesRegistry | null; problems: StackProblem[] } {
  if (block === undefined) return { registry: null, problems: [] };
  const c = collector();
  const at = 'images.registry';
  if (!closedFields(c, at, block, FIELDS.registry, 'images.registry')) return { registry: null, problems: tagged(c.problems) };
  patternField(c, `${at}.host`, block.host, HOST);
  if (block.namespace !== undefined) patternField(c, `${at}.namespace`, block.namespace, NAMESPACE);
  if (block.visibility !== undefined && !['public', 'private'].includes(block.visibility)) c.problem(`${at}.visibility`, 'must be public or private');
  if (block.mirrorGhcr !== undefined && typeof block.mirrorGhcr !== 'boolean') c.problem(`${at}.mirrorGhcr`, 'must be true or false');
  if (block.host === DEFAULT_REGISTRY_HOST && block.namespace !== undefined) c.problem(`${at}.namespace`, `${DEFAULT_REGISTRY_HOST} images are <owner>/<project>-<app>: a namespace belongs to another registry`);
  if (block.host !== DEFAULT_REGISTRY_HOST && block.namespace === undefined) c.problem(`${at}.namespace`, 'is required for a registry other than ghcr.io (the images are <host>/<namespace>/<app>)');
  if (block.host !== undefined && block.host !== DEFAULT_REGISTRY_HOST && block.pushSecret === undefined) c.problem(`${at}.pushSecret`, `is required for ${block.host}: CI logs in with two GitHub secrets (username and password), named here`);
  let pushSecret: PushSecret | null = null;
  if (block.pushSecret !== undefined && closedFields(c, `${at}.pushSecret`, block.pushSecret, FIELDS.push, 'images.registry.pushSecret')) {
    const ok = patternField(c, `${at}.pushSecret.username`, block.pushSecret.username, KEY) && patternField(c, `${at}.pushSecret.password`, block.pushSecret.password, KEY);
    if (ok) pushSecret = { username: block.pushSecret.username, password: block.pushSecret.password };
  }
  let pullSecret: PullSecret | null = null;
  if (block.pullSecret !== undefined && closedFields(c, `${at}.pullSecret`, block.pullSecret, FIELDS.pull, 'images.registry.pullSecret')) {
    const entry = block.pullSecret;
    const ok = [patternField(c, `${at}.pullSecret.name`, entry.name, NAME), patternField(c, `${at}.pullSecret.member`, entry.member, NAME),
      patternField(c, `${at}.pullSecret.usernameKey`, entry.usernameKey, KEY), patternField(c, `${at}.pullSecret.passwordKey`, entry.passwordKey, KEY)].every(Boolean);
    if (ok && members !== undefined && members.size > 0 && !members.has(entry.member)) c.problem(`${at}.pullSecret.member`, `${entry.member} is not a sealed member of this environment`);
    if (ok) pullSecret = { name: entry.name, member: entry.member, usernameKey: entry.usernameKey, passwordKey: entry.passwordKey };
  }
  const registry: ImagesRegistry = {
    host: typeof block.host === 'string' ? block.host : DEFAULT_REGISTRY_HOST,
    namespace: typeof block.namespace === 'string' ? block.namespace : null,
    visibility: block.visibility === 'private' ? 'private' : 'public',
    pushSecret, pullSecret, mirrorGhcr: block.mirrorGhcr === true,
  };
  return { registry: c.problems.length === 0 ? registry : null, problems: tagged(c.problems) };
}

const tagged = (problems: StackProblem[]): StackProblem[] => problems.map((problem) => ({ ...problem, code: IMAGES_REGISTRY_CODE }));

/** The `images.registry` block of a parsed declaration, or undefined. */
export const imagesRegistryBlock = (declaration: Block): Block => (plain(declaration?.images) ? declaration.images.registry : undefined);

/** The code of a problem in `images.jobs`. */
export const IMAGE_JOBS_CODE = 'STACKS_IMAGE_JOB_INVALID';
/** Backing service names reserved for direct digest-pinned upstream images: never a job-only image. */
const RESERVED_IMAGES = ['db', 'storage'];

/**
 * `images.jobs`: the job-only stack images, each built from `.starcistacks/images/<name>/Dockerfile` and published by images.yml like any other image, but run by
 * something other than a Swarm service (a Helm Job, a one-off container), so no deploy block has to name it. `hasDockerfile(name)` says whether the folder holds the
 * Dockerfile and `sideApps` the apps the declared sides build (a job may not shadow one); both are optional, for a caller that cannot read the tree.
 */
export function normalizeImageJobs(block: Block, { hasDockerfile, sideApps }: { hasDockerfile?: (name: string) => boolean; sideApps?: ReadonlySet<string> } = {}): { jobs: string[]; problems: StackProblem[] } {
  if (block === undefined) return { jobs: [], problems: [] };
  const c = collector();
  const at = 'images.jobs';
  if (!Array.isArray(block)) return { jobs: [], problems: [{ at, message: 'must be a list of image names', code: IMAGE_JOBS_CODE } as StackProblem] };
  const jobs: string[] = [];
  block.forEach((name: unknown, index: number) => {
    if (!patternField(c, `${at}[${index}]`, name, NAME)) return;
    const value = name as string;
    if (RESERVED_IMAGES.includes(value)) c.problem(`${at}[${index}]`, `${value} is reserved for the direct upstream backing image, not a job image`);
    else if (sideApps?.has(value)) c.problem(`${at}[${index}]`, `${value} is an app of a declared side: a job image takes a name no app has`);
    else if (jobs.includes(value)) c.problem(`${at}[${index}]`, `${value} is listed twice`);
    else if (hasDockerfile !== undefined && !hasDockerfile(value)) c.problem(`${at}[${index}]`, `.starcistacks/images/${value}/Dockerfile does not exist`);
    else jobs.push(value);
  });
  return { jobs, problems: c.problems.map((problem) => ({ ...problem, code: IMAGE_JOBS_CODE })) };
}

/** The `images.jobs` block of a parsed declaration, or undefined. */
export const imageJobsBlock = (declaration: Block): Block => (plain(declaration?.images) ? declaration.images.jobs : undefined);

/** The code of a problem in `images.charts`. */
export const IMAGE_CHARTS_CODE = 'STACKS_IMAGE_CHART_INVALID';
/** One chart the release publishes: its folder below the repository root and the OCI repository `helm push` sends it to. */
export interface ChartPublish { path: string; repository: string }

const CHART_PATH = /^charts\/[a-z0-9][a-z0-9-]*$/u;
const OCI_REPOSITORY = /^oci:\/\/([a-z0-9][a-z0-9.-]*(?::\d{1,5})?)\/([a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*)$/u;
const CHART_FIELDS = ['path', 'repository'];

/**
 * `images.charts`: the Helm charts a release tag run publishes beside the images (images.yml packages each one at the release version, logs in with the
 * registry's push login and runs `helm push`). Each entry is `{ path, repository }`: `path` a folder `charts/<name>` whose `Chart.yaml` exists (`hasChart`, optional for
 * a caller that cannot read the tree), `repository` an `oci://` repository on the host of `registry` (ghcr.io when null), so the one login of the images serves the
 * charts too; with a namespace it lies below `<host>/<namespace>/` (a project's charts sit beside its images).
 */
export function normalizeImageCharts(block: Block, { registry, hasChart }: { registry: Pick<ImagesRegistry, 'host' | 'namespace'> | null; hasChart?: (path: string) => boolean }): { charts: ChartPublish[]; problems: StackProblem[] } {
  if (block === undefined) return { charts: [], problems: [] };
  const c = collector();
  const at = 'images.charts';
  if (!Array.isArray(block)) return { charts: [], problems: [{ at, message: 'must be a list of charts, each { path, repository }', code: IMAGE_CHARTS_CODE } as StackProblem] };
  const host = registry?.host ?? DEFAULT_REGISTRY_HOST;
  const charts: ChartPublish[] = [];
  block.forEach((entry: Block, index: number) => {
    const where = `${at}[${index}]`;
    if (!closedFields(c, where, entry, CHART_FIELDS, 'images.charts[]')) return;
    const pathOk = patternField(c, `${where}.path`, entry.path, CHART_PATH);
    const repositoryOk = patternField(c, `${where}.repository`, entry.repository, OCI_REPOSITORY);
    if (pathOk && charts.some((chart) => chart.path === entry.path)) { c.problem(`${where}.path`, `${entry.path} is listed twice`); return; }
    if (pathOk && hasChart !== undefined && !hasChart(entry.path)) { c.problem(`${where}.path`, `${entry.path}/Chart.yaml does not exist`); return; }
    if (!repositoryOk) return;
    const [, repoHost, repoPath] = OCI_REPOSITORY.exec(entry.repository) as RegExpExecArray;
    if (repoHost !== host) { c.problem(`${where}.repository`, `must be on ${host}, the registry the images push to (images.registry), so one login publishes both`); return; }
    if (registry?.namespace && !`${repoPath}/`.startsWith(`${registry.namespace}/`)) { c.problem(`${where}.repository`, `must lie below oci://${host}/${registry.namespace}/, beside the project's images`); return; }
    if (pathOk) charts.push({ path: entry.path, repository: entry.repository });
  });
  return { charts: c.problems.length === 0 ? charts : [], problems: c.problems.map((problem) => ({ ...problem, code: IMAGE_CHARTS_CODE })) };
}

/** The `images.charts` block of a parsed declaration, or undefined. */
export const imageChartsBlock = (declaration: Block): Block => (plain(declaration?.images) ? declaration.images.charts : undefined);

/** What names an image: the registry the app declares (or null: ghcr.io), the GitHub owner of origin, the project and the app. */
export interface ImageName { registry: Pick<ImagesRegistry, 'host' | 'namespace'> | null; owner: string; project: string; app: string }

/** The repository of one app image (no tag, no digest): `<host>/<namespace>/<app>`, or the ghcr form `<host>/<owner>/<project>-<app>`. */
export function imageRepository({ registry, owner, project, app }: ImageName): string {
  if (registry?.namespace) return `${registry.host}/${registry.namespace}/${app}`;
  return `${registry?.host ?? DEFAULT_REGISTRY_HOST}/${owner}/${project}-${app}`;
}

/** The reference prefix a shell appends the app to: `<host>/<namespace>/`, or `ghcr.io/${owner}/<project>-` where the shell has `owner`. */
export function imagePrefix(registry: Pick<ImagesRegistry, 'host' | 'namespace'> | null, project: string): string {
  return registry?.namespace ? `${registry.host}/${registry.namespace}/` : `${registry?.host ?? DEFAULT_REGISTRY_HOST}/\${owner}/${project}-`;
}

/** The code of a problem in `images.checks`. */
export const IMAGE_CHECKS_CODE = 'STACKS_IMAGE_CHECK_INVALID';
// A repository-relative bash script: no leading slash, no `..`, no blank and no character a shell or a YAML scalar would read.
const CHECK_SCRIPT = /^(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9_.][A-Za-z0-9_./-]*\.sh$/u;

/**
 * `images.checks`: per published image the bash script images.yml runs on the image it built, before it pushes it, with the image's reference as the argument. `hasScript` says
 * whether the file exists in the repository and `images` names the images the app declares; a caller that cannot read the tree leaves both out. An invalid block declares no check.
 */
export function normalizeImageChecks(block: Block, { hasScript, images }: { hasScript?: (path: string) => boolean; images?: ReadonlySet<string> } = {}): { checks: Record<string, string>; problems: StackProblem[] } {
  if (block === undefined) return { checks: {}, problems: [] };
  const at = 'images.checks';
  const problems: StackProblem[] = [];
  const problem = (where: string, message: string): void => { problems.push({ at: where, message, code: IMAGE_CHECKS_CODE } as StackProblem); };
  if (!plain(block)) { problem(at, 'must map an image name to the script that checks it'); return { checks: {}, problems }; }
  const checks: Record<string, string> = {};
  for (const [name, script] of Object.entries(block as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const where = `${at}.${name}`;
    if (images !== undefined && !images.has(name)) problem(where, `${name} is no image of the app: name an app of a side or a job of images.jobs`);
    else if (typeof script !== 'string' || !CHECK_SCRIPT.test(script)) problem(where, 'must be the path of a .sh script below the repository root (no blank, no "..")');
    else if (hasScript !== undefined && !hasScript(script)) problem(where, `${script} does not exist`);
    else checks[name] = script;
  }
  return { checks: problems.length === 0 ? checks : {}, problems };
}

/** The `images.checks` block of a parsed declaration, or undefined. */
export const imageChecksBlock = (declaration: Block): Block => (plain(declaration?.images) ? declaration.images.checks : undefined);
