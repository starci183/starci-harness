// stack-units.mts - the two axes of an app's .starcistacks (contexts/app/stack.md): the ENVIRONMENT, one of exactly
// dev | staging | prod (the safety level), and the STACK, what runs (an app's own names: control, self-hosted, saas, app). A deployable unit is one
// (environment, stack) pair; its id is `<env>/<stack>`, which is at once its key under `environments:` of application-stacks.yaml and its folder
// below .starcistacks/ (`.starcistacks/<env>/<stack>/{infra,runtime,secrets,seeds,README.md,environment.json}`). Every reader that names "an
// environment" of the declaration names a unit id; the names that cannot carry a slash (a GitHub Environment, a CI job, a Docker stack, a
// variable suffix) use its slug `<env>-<stack>`. A path or a key that names no unit is not part of the shape: every reader refuses it, saying what the
// shape expects.
// This file imports nothing of the kernel, so the published @starci/hfs bundle carries it.

/** The environments, in promotion order: what a unit's first segment may be. */
export const ENVIRONMENT_LEVELS = Object.freeze(['dev', 'staging', 'prod'] as const);
/** One environment (the safety level). */
export type EnvironmentLevel = (typeof ENVIRONMENT_LEVELS)[number];
/** A stack name: lower case, a letter first, digits and hyphens, and none of the unit entries (infra, runtime, secrets, seeds). */
export const STACK_NAME = /^(?!(?:infra|runtime|secrets|seeds)$)[a-z][a-z0-9-]*$/u;
/**
 * The entries of a unit folder (infra, runtime, secrets, seeds, README.md, environment.json). A stack is never named after one, so none of them may
 * stand directly under `.starcistacks/<env>/`, which holds stack folders only.
 */
export const UNIT_ENTRIES: ReadonlySet<string> = Object.freeze(new Set(['infra', 'runtime', 'secrets', 'seeds', 'README.md', 'environment.json']));
/** The regex source of a unit id, for path expressions: `(?:dev|staging|prod)/<stack>` (a stack never named infra, runtime, secrets or seeds). */
export const UNIT_SOURCE = String.raw`(?:dev|staging|prod)/(?!(?:infra|runtime|secrets|seeds)(?:/|$))[a-z][a-z0-9-]*`;
/** A unit id, anchored: `<env>/<stack>`. */
export const UNIT_ID = new RegExp(`^${UNIT_SOURCE}$`, 'u');
/** One deployable unit. */
export interface StackUnit { id: string; env: EnvironmentLevel; stack: string }

/** True when `value` is a unit id `<env>/<stack>`. */
export const isUnitId = (value: unknown): value is string => typeof value === 'string' && UNIT_ID.test(value);

/** The unit `id` names, or null when it is no unit id. */
export function parseUnit(id: unknown): StackUnit | null {
  if (!isUnitId(id)) return null;
  const [env, stack] = id.split('/') as [EnvironmentLevel, string];
  return { id, env, stack };
}

/** The environment (first segment) of a unit id, or null. */
export const levelOf = (id: unknown): EnvironmentLevel | null => parseUnit(id)?.env ?? null;

/** The slug of a unit for names that carry no slash: `<env>-<stack>` (its GitHub Environment, its CI job suffix, its Docker stack suffix). */
export const unitSlug = (id: string): string => id.replace('/', '-');

/** What is said of a path or a key the shape does not declare: what was found and what the shape expects. */
export const undeclaredStackMessage = (what: string): string =>
  `${what} is not declared by the .starcistacks shape: a stack lives at .starcistacks/<env>/<stack>/ with <env> one of ${ENVIRONMENT_LEVELS.join(', ')}, `
  + `and is declared as environments.<env>/<stack> (contexts/app/stack.md)`;

/** The declared environment keys that are no unit id, in declared order. An app whose declaration has any is refused by every reader that needs its units. */
export function undeclaredEnvironmentKeys(doc: unknown): string[] {
  const environments = doc !== null && typeof doc === 'object' ? (doc as Record<string, unknown>).environments : undefined;
  if (environments === null || typeof environments !== 'object' || Array.isArray(environments)) return [];
  return Object.keys(environments).filter((key) => !isUnitId(key));
}

/** The unit ids a parsed declaration declares, in declared order (keys that are no unit id are left out: undeclaredEnvironmentKeys reports them). */
export function declaredUnits(doc: unknown): string[] {
  const environments = doc !== null && typeof doc === 'object' ? (doc as Record<string, unknown>).environments : undefined;
  if (environments === null || typeof environments !== 'object' || Array.isArray(environments)) return [];
  return Object.keys(environments).filter(isUnitId);
}

/**
 * The unit an operator's `--env` names: a unit id as it is, or a bare environment (`dev`, `staging`, `prod`) when the declaration declares exactly
 * one stack in it. Throws STACKS_UNIT_AMBIGUOUS when the environment holds several stacks, STACKS_UNIT_UNKNOWN when the name is neither.
 */
export function resolveUnit(units: readonly string[], name: string): string {
  if (isUnitId(name)) return name;
  if ((ENVIRONMENT_LEVELS as readonly string[]).includes(name)) {
    const inLevel = units.filter((unit) => unit.startsWith(`${name}/`));
    if (inLevel.length === 1) return inLevel[0] as string;
    if (inLevel.length > 1) throw Object.assign(new Error(`STACKS_UNIT_AMBIGUOUS: ${name} holds the stacks ${inLevel.join(', ')}; name one as --env ${name}/<stack>`), { code: 'STACKS_UNIT_AMBIGUOUS' });
  }
  throw Object.assign(new Error(`STACKS_UNIT_UNKNOWN: ${name} is no unit of the declaration (${units.join(', ') || 'none declared'}); name one as --env <env>/<stack>`), { code: 'STACKS_UNIT_UNKNOWN' });
}

/** The regex source of a path below .starcistacks/ of one unit, capturing the unit id: `\.starcistacks/(<env>/<stack>)/`. */
export const UNIT_PATH_SOURCE = String.raw`\.starcistacks/(${UNIT_SOURCE})/`;
/** The unit id a repository-relative posix path lies in (`.starcistacks/<env>/<stack>/...`), or null. */
export const unitOfPath = (file: string): string | null => new RegExp(`^${UNIT_PATH_SOURCE}`, 'u').exec(file)?.[1] ?? null;

/**
 * The folder or file a repository-relative posix path shows to be outside the two levels of the shape, or null: a unit entry directly under
 * `.starcistacks/<env>/` (`.starcistacks/dev/infra/...`) or a top folder that is neither an environment nor in `reserved` (`.starcistacks/control/...`).
 */
export function undeclaredPathOf(file: string, reserved: ReadonlySet<string> | ReadonlyMap<string, unknown>): string | null {
  const parts = file.split('/');
  if (parts[0] !== '.starcistacks' || parts.length < 3) return null;
  const top = parts[1] as string;
  if (reserved.has(top)) return null;
  if (!(ENVIRONMENT_LEVELS as readonly string[]).includes(top)) return `.starcistacks/${top}`;
  const entry = parts[2] as string;
  return UNIT_ENTRIES.has(entry) ? `.starcistacks/${top}/${entry}` : null;
}

/**
 * The unit a slug `<env>-<stack>` names, parsed by its fixed environment prefix (dev-, staging-, prod-), so a hyphenated stack is never ambiguous
 * (`dev-self-hosted` is dev/self-hosted); null when the slug starts with no environment or the rest is no stack name.
 */
export function unitOfSlug(slug: string): string | null {
  const level = ENVIRONMENT_LEVELS.find((env) => slug.startsWith(`${env}-`));
  if (level === undefined) return null;
  const stack = slug.slice(level.length + 1);
  return STACK_NAME.test(stack) ? `${level}/${stack}` : null;
}
