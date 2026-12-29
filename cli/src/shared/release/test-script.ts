import { globSync } from "node:fs"
import { join } from "node:path"
import type { TreeView } from "./tree-view.js"

/**
 * How a package's `npm test` falls into the steps of the harness gate. For a person it stays one command (`npm run typecheck && npm run lint && node --test ...`); the gate runs
 * its typecheck and its lint as the steps they are and the rest as the test, so that each keeps a verdict of its own. Every part of the script runs in one of them.
 */

export interface TestSplit {
    /** Whether the script runs the package's typecheck, its lint, its build: the gate has a step for each. */
    readonly typecheck: boolean
    readonly lint: boolean
    readonly build: boolean
    /** What is left, one shell command; empty when nothing is. */
    readonly rest: string
    /** The pattern of the spec files, when the rest is one run of Node's test runner that judges each file by itself. A coverage floor judges all of them together. */
    readonly specs?: string | undefined
}

const STEPS = ["typecheck", "lint", "build"] as const

/** Whether a script is anything but commands joined by `&&`: then it is not taken apart. */
const isMore = (script: string): boolean => /[;|<>`]|(?<!&)&(?!&)/u.test(script.replaceAll(/"[^"]*"|'[^']*'/gu, ""))

const RUNNER = /^node\b.*(?:\s--test\s|\bnode-test\.mjs\s)/u
const PATTERN = /\s"([^"\s]*\*[^"\s]*\.(?:spec|test)\.[cm]?[jt]s)"$/u

/** Pure. */
export const splitTest = (scripts: Readonly<Record<string, string>>): TestSplit | undefined => {
    const script = scripts.test
    if (script === undefined) return undefined
    if (isMore(script)) return { typecheck: false, lint: false, build: false, rest: script }
    const parts = script.split("&&").map((part) => part.trim())
    const runs = (name: (typeof STEPS)[number]): boolean => scripts[name] !== undefined && parts.includes(`npm run ${name}`)
    const taken = new Set(STEPS.filter(runs).map((name) => `npm run ${name}`))
    const rest = parts.filter((part) => !taken.has(part))
    const [only = ""] = rest
    const apart = rest.length === 1 && RUNNER.test(only) && !only.includes("coverage")
    return { typecheck: runs("typecheck"), lint: runs("lint"), build: runs("build"), rest: rest.join(" && "), specs: apart ? PATTERN.exec(only)?.[1] : undefined }
}

const expression = (pattern: string): RegExp =>
    new RegExp(`^${pattern.split(/(\*\*\/|\*)/u).map((part) => (part === "**/" && "(?:.*/)?") || (part === "*" && "[^/]*") || part.replaceAll(/[.+?^${}()|[\]\\]/gu, String.raw`\$&`)).join("")}$`, "u")

/** The spec files of a node's test step, by repository path: those of the tree, `built` when a build writes them, undefined when the step has one verdict for all. */
export const specsOf = (dir: string, scripts: Readonly<Record<string, string>>, tree: Pick<TreeView, "ids">): readonly string[] | "built" | undefined => {
    const pattern = splitTest(scripts)?.specs
    if (pattern === undefined) return undefined
    if (pattern.startsWith("dist/")) return "built"
    const matches = expression(`${dir}/${pattern}`)
    return [...tree.ids.keys()].filter((path) => matches.test(path)).toSorted((left, right) => (left < right ? -1 : 1))
}

/** The spec files a build wrote for a node's test step, by repository path. */
export const builtSpecs = (root: string, dir: string, scripts: Readonly<Record<string, string>>): readonly string[] => {
    const pattern = splitTest(scripts)?.specs
    if (pattern === undefined) return []
    return globSync(pattern, { cwd: join(root, dir) }).map((file) => `${dir}/${file.replaceAll("\\", "/")}`).toSorted((left, right) => (left < right ? -1 : 1))
}

/** The names one command holds at most, in characters: with the rest of the command and what npm puts round it they stay below MOST_CHARS of read-names.ts, so its note is whole. */
const MOST_NAMED = 6000

/** The rest of the script for some of its spec files (repository paths below `dir`), as the commands to run one after the other: as many as it takes to name every file. Pure. */
export const testCommands = (split: TestSplit, dir: string, files: readonly string[] | undefined): readonly string[] => {
    if (split.specs === undefined || files === undefined || files.length === 0) return [split.rest]
    const commands: string[] = []
    for (const file of files) {
        const name = `"${file.slice(dir.length + 1)}"`
        const last = commands.at(-1)
        if (last === undefined || last.length + 1 + name.length > MOST_NAMED) commands.push(name)
        else commands[commands.length - 1] = `${last} ${name}`
    }
    return commands.map((names) => split.rest.replace(`"${String(split.specs)}"`, () => names))
}
