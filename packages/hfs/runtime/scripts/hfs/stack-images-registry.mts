// stack-images-registry.mts - the ONE reader of the top-level `images.registry` of .starcistacks/application-stacks.yaml (R294), and the one place that
// names an image repository. The app's images come from this registry (host, namespace, a push secret for CI, a pull secret for the deploy); absent,
// they come from ghcr.io as they always did. `starci app check` (rules/stacks-deploy.mts), `starci app stack` (stack/config.mts, build.mts) and
// `starci app sync` (sync/stack-images.mts, the CI workflows) all read it here, so they cannot disagree. Pure: names and shapes only, never a value.
import { isPlainObject as plain } from '../../engine/plain-object.mjs';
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
