import { Refusal, UsageError, EXIT_USAGE, asRefusal } from "../../shared/errors.js"
import { RUN_KINDS, SMOKE_KINDS } from "../../shared/heavy/index.js"
import type { Kind } from "../../shared/heavy/index.js"

const isKind = (value: string): value is Kind => (RUN_KINDS as readonly string[]).includes(value)

/** What each kind stands for, for the refusal that asks for one. */
const MEANS: Readonly<Record<Kind, string>> = {
    tsc: "a typecheck",
    eslint: "a lint",
    test: "a test run",
    build: "a package build",
    appBuild: "an app's own build, or a container build",
    install: "an install",
    uat: "a browser walk in a container",
}
const kindList = (): string => RUN_KINDS.map((kind) => `${kind} (${MEANS[kind]})`).join(", ")

/**
 * The kind a command runs as: the one it states, else the one --kind names. A --kind that contradicts what the command states is refused, since the kind decides
 * the limits and whether it may be smoked; only a `build` may be named the heavier `appBuild`, which the word `build` alone cannot tell apart.
 */
export const resolveKind = (certain: Kind | undefined, flag: string | undefined, words: string): Kind => {
    if (flag !== undefined && !isKind(flag)) throw new UsageError(`--kind takes one of ${kindList()}, not "${flag}"`)
    if (certain === undefined) {
        if (flag === undefined) throw new Refusal("RUN_KIND_REQUIRED", `"${words}" does not say what kind of work it is; add --kind with one of ${kindList()}`, EXIT_USAGE)
        return flag
    }
    if (flag === undefined || flag === certain || (certain === "build" && flag === "appBuild")) return flag ?? certain
    throw new Refusal("RUN_KIND_CONTRADICTED", `"${words}" is ${certain} (${MEANS[certain]}), not ${flag}; leave --kind out`, EXIT_USAGE)
}

/** What `resolveKind` would refuse, as text: what `npm run` and `npm exec` demand of a command line before anything runs. */
export const kindFault = (certain: Kind | undefined, flag: unknown, words: string): string | undefined => {
    try {
        resolveKind(certain, typeof flag === "string" ? flag : undefined, words)
        return undefined
    } catch (error: unknown) {
        return asRefusal(error).message
    }
}

/** Refuses --smoke for a kind whose stop part way leaves work behind it. */
export const assertSmokeable = (kind: Kind, words: string): void => {
    if ((SMOKE_KINDS as readonly Kind[]).includes(kind)) return
    throw new Refusal("RUN_SMOKE_KIND", `"${words}" is ${kind}, which is never smoked: stopping it part way leaves work behind it. --smoke takes ${SMOKE_KINDS.join(", ")}`, EXIT_USAGE)
}
