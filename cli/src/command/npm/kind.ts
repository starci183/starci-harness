import { Refusal, UsageError, EXIT_USAGE } from "../../shared/errors.js"
import { RUN_KINDS, SMOKE_KINDS } from "../../shared/heavy/index.js"
import type { Kind } from "../../shared/heavy/index.js"

/** The scripts whose name says what they run in every StarCi repository; any other name (`build:fe`, `test:e2e`) says it by --kind. */
const SCRIPTS: Readonly<Record<string, Kind>> = { build: "build", test: "test", lint: "eslint", typecheck: "tsc" }

/** The programs whose name says what they do. */
const TOOLS: Readonly<Record<string, Kind>> = { tsc: "tsc", eslint: "eslint", stylelint: "eslint", jest: "test", vitest: "test" }

/** The kind an npm script's name states, or undefined when it is not certain. */
export const scriptKind = (script: string): Kind | undefined => (Object.hasOwn(SCRIPTS, script) ? SCRIPTS[script] : undefined)

/** The kind a command states by its program (`eslint .`, `next build`), never by a later word of its arguments; undefined when it is not certain. */
export const toolKind = (command: readonly string[]): Kind | undefined => {
    const [tool, first] = command
    if (tool === undefined) return undefined
    if ((tool === "next" || tool === "vite") && first === "build") return "appBuild"
    return Object.hasOwn(TOOLS, tool) ? TOOLS[tool] : undefined
}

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

/** What rewrites sources: a fixer's or a snapshot's flag, or a generator by name. `--fix-dry-run` counts too: a cap booked for nothing costs less than a half-written tree. */
const WRITES = /(?:^|\s)(?:--fix|--write|--updateSnapshot|--update-snapshots?|--update|-u)(?=[\s=-]|$)|codegen|\bgenerate\b/u

/** Whether a command's words say it writes sources. */
export const writesSources = (words: string): boolean => WRITES.test(words)

/** Refuses --smoke for a kind whose stop part way leaves work behind it. */
export const assertSmokeable = (kind: Kind, words: string): void => {
    if ((SMOKE_KINDS as readonly Kind[]).includes(kind)) return
    throw new Refusal("RUN_SMOKE_KIND", `"${words}" is ${kind}, which is never smoked: stopping it part way leaves work behind it. --smoke takes ${SMOKE_KINDS.join(", ")}`, EXIT_USAGE)
}
