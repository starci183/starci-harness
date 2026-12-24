import { existsSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { readManifest } from "../../core/deps/packages.js"
import type { Manifest } from "../../core/deps/packages.js"
import { Refusal, UsageError, EXIT_USAGE, asRefusal } from "../../shared/errors.js"
import { RUN_KINDS, SMOKE_KINDS } from "../../shared/heavy/index.js"
import type { Kind } from "../../shared/heavy/index.js"

/** The scripts whose name says what they run in every StarCi repository; any other name (`build:fe`, `test:e2e`) says it by --kind. */
const SCRIPTS: Readonly<Record<string, Kind>> = { build: "build", test: "test", lint: "eslint", typecheck: "tsc" }

/** The programs whose name says what they do. */
const TOOLS: Readonly<Record<string, Kind>> = { tsc: "tsc", eslint: "eslint", stylelint: "eslint", jest: "test", vitest: "test", "node --test": "test" }

/** The kind an npm script's name states, or undefined when it is not certain. */
export const scriptKind = (script: string): Kind | undefined => (Object.hasOwn(SCRIPTS, script) ? SCRIPTS[script] : undefined)

/** The words of a command from the program it names: `node --test`, and the program of an install that node is told to start by its file. */
const programWords = (command: readonly string[]): readonly string[] => {
    const [tool = "", ...rest] = command.map((word, at) => (at === 0 ? basename(word).replace(/\.(?:exe|cmd)$/iu, "") : word))
    if (tool !== "node") return [tool, ...rest]
    const file = rest.findIndex((word) => !word.startsWith("-"))
    if ((file === -1 ? rest : rest.slice(0, file)).includes("--test")) return ["node --test"]
    const path = file === 0 ? (rest[0] ?? "").split(/[\\/]/u) : []
    const installed = path.indexOf("node_modules")
    // A program of a package lies below the package's folder, never right in node_modules.
    const named = installed !== -1 && installed < path.length - 2 ? /^([\w-]+)(?:\.[cm]?js)?$/u.exec(path.at(-1) ?? "")?.[1] : undefined
    return named === undefined ? ["node"] : [named, ...rest.slice(1)]
}

/** The kind a command states by its program (`eslint .`, `next build`, `node --test`), never by a later word of its arguments; undefined when it is not certain. */
export const toolKind = (command: readonly string[]): Kind | undefined => {
    const [tool, first] = programWords(command)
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

/** What `resolveKind` would refuse, as text: what `npm run` and `npm exec` demand of a command line before anything runs. */
export const kindFault = (certain: Kind | undefined, flag: unknown, words: string): string | undefined => {
    try {
        resolveKind(certain, typeof flag === "string" ? flag : undefined, words)
        return undefined
    } catch (error: unknown) {
        return asRefusal(error).message
    }
}

/** What rewrites sources: a fixer's or a snapshot's flag, or a generator by name. `--fix-dry-run` counts too: a cap booked for nothing costs less than a half-written tree. */
const WRITES = /(?:^|\s)(?:--fix|--write|--updateSnapshot|--update-snapshots?|--update|-u)(?=[\s=-]|$)|codegen|\bgenerate\b/u

/** Whether a command's words say it writes sources. */
export const writesSources = (words: string): boolean => WRITES.test(words)

/** The package `cwd` lies in: the nearest package.json at or above it, as npm finds it; undefined when there is none. */
export const packageAt = (cwd: string): Manifest | undefined => {
    for (let at = cwd; ; at = dirname(at)) {
        if (existsSync(join(at, "package.json"))) return readManifest(join(at, "package.json"))
        if (dirname(at) === at) return undefined
    }
}

/** The text of a script with what npm runs around it (`pre`, `post`) and the scripts it calls by `npm run`, each once. */
export const scriptText = (scripts: Readonly<Record<string, string>>, script: string, seen = new Set<string>()): string => {
    if (seen.has(script)) return ""
    seen.add(script)
    const own = [`pre${script}`, script, `post${script}`].map((name) => (Object.hasOwn(scripts, name) ? scripts[name] : "")).join("\n")
    const called = [...own.matchAll(/\bnpm(?:\.cmd)?\s+(?:run|run-script)\s+([\w:.-]+)/gu)].map((match) => scriptText(scripts, match[1] ?? "", seen))
    return [own, ...called].join("\n")
}

const WORLD_SUITE = /\b(?:integration|e2e|contract)\b/u
const UNIT_ONLY = /--selectProjects[ =]unit(?![\w,-])/u

/**
 * Whether a command may be stopped part way and run again (RunRequest `restartable`, a smoke of shared/heavy): not when its words say it writes sources, nor a
 * test run of a package with a test world (`@starci/test-world`) unless it selects only the unit project, since a world's globalSetup starts containers and
 * migrates databases that a stop leaves behind.
 */
export const mayStopPartWay = (words: string, cwd: string, kind: Kind): boolean => {
    if (writesSources(words)) return false
    if (kind !== "test") return true
    const manifest = packageAt(cwd)
    const world = manifest?.dependencies?.["@starci/test-world"] ?? manifest?.devDependencies?.["@starci/test-world"]
    return world === undefined || (!WORLD_SUITE.test(words) && UNIT_ONLY.test(words))
}

/** Refuses --smoke for a kind whose stop part way leaves work behind it. */
export const assertSmokeable = (kind: Kind, words: string): void => {
    if ((SMOKE_KINDS as readonly Kind[]).includes(kind)) return
    throw new Refusal("RUN_SMOKE_KIND", `"${words}" is ${kind}, which is never smoked: stopping it part way leaves work behind it. --smoke takes ${SMOKE_KINDS.join(", ")}`, EXIT_USAGE)
}
