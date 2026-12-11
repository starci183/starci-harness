// The two axes of an app's .starcistacks (contexts/project/stacks.md PROJECT-STACKS-1), as the CLI reads them: the ENVIRONMENT (dev | staging | prod)
// and the STACK (what runs), one deployable unit being `<env>/<stack>`. The same semantics as packages/hfs/runtime/scripts/lib/stack-units.mts, which
// the CLI does not import; the declaration and the folder `.starcistacks/<env>/<stack>/` are keyed by the unit id, and the names that carry no slash
// (a GitHub Environment, a CI job, a file suffix) use its slug `<env>-<stack>`.
export const ENVIRONMENT_LEVELS = ["dev", "staging", "prod"] as const
export type EnvironmentLevel = (typeof ENVIRONMENT_LEVELS)[number]

const UNIT_ID = /^(?:dev|staging|prod)\/(?!(?:infra|runtime|secrets|seeds)$)[a-z][a-z0-9-]*$/u

/** True when `value` is a unit id `<env>/<stack>`. */
export const isUnitId = (value: unknown): value is `${string}/${string}` => typeof value === "string" && UNIT_ID.test(value)

/** The environment (first segment) of a unit id, or null. */
export const levelOf = (id: unknown): EnvironmentLevel | null => (isUnitId(id) ? (id.split("/")[0] as EnvironmentLevel) : null)

/** The slug of a unit for names that carry no slash: `<env>-<stack>`. */
export const unitSlug = (id: string): string => id.replace("/", "-")

/** The unit ids a parsed declaration declares, in declared order (a key that is no unit id is the one-level layout, refused by the hfs shape rule, never read here). */
export const declaredUnits = (doc: unknown): string[] => {
    const environments = typeof doc === "object" && doc !== null ? (doc as Record<string, unknown>).environments : undefined
    return typeof environments === "object" && environments !== null && !Array.isArray(environments) ? Object.keys(environments).filter(isUnitId) : []
}

/**
 * The unit an operator's `--env` names: a unit id as it is, or a bare environment (`dev`, `staging`, `prod`) when the declaration declares exactly one stack
 * in it. Throws STACKS_UNIT_AMBIGUOUS when the environment holds several stacks, STACKS_UNIT_UNKNOWN when the name is neither.
 */
export const resolveUnit = (units: readonly string[], name: string): string => {
    if (isUnitId(name)) return name
    if ((ENVIRONMENT_LEVELS as readonly string[]).includes(name)) {
        const inLevel = units.filter((unit) => unit.startsWith(`${name}/`))
        const only = inLevel.at(0)
        if (only !== undefined && inLevel.length === 1) return only
        if (inLevel.length > 1) throw Object.assign(new Error(`STACKS_UNIT_AMBIGUOUS: ${name} holds the stacks ${inLevel.join(", ")}; name one as --env ${name}/<stack>`), { code: "STACKS_UNIT_AMBIGUOUS" })
    }
    throw Object.assign(new Error(`STACKS_UNIT_UNKNOWN: ${name} is no unit of the declaration (${units.join(", ") || "none declared"}); name one as --env <env>/<stack>`), { code: "STACKS_UNIT_UNKNOWN" })
}

/** Whether `name` (a unit id or a bare environment, as `--env` is typed) is in the prod environment. */
export const isProdEnv = (name: string): boolean => name === "prod" || levelOf(name) === "prod"

/** Whether the unit id or bare environment `name` is in the environment `level`. */
export const inLevel = (name: string, level: EnvironmentLevel): boolean => name === level || levelOf(name) === level

/** The unit `name` resolves to over a parsed declaration, or undefined when it is unknown or ambiguous. */
export const unitOrUndefined = (doc: unknown, name: string): string | undefined => {
    try {
        return resolveUnit(declaredUnits(doc), name)
    } catch {
        return undefined
    }
}
