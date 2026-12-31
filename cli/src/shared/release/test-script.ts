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

/** A spec file that takes long (CONTRIBUTING.md#prove-it). */
const HEAVY = /\.heavy\.spec\.[cm]?[jt]s$/u
/** The machines the light spec files of one package are dealt out to, at most. */
const LIGHT_PARTS = 3
/** The light spec files a machine gets through in about a minute: a part with fewer is not worth a machine. */
const LIGHT_PART_FILES = 100
/** The machines the heavy spec files of one package are dealt out to, at most. */
const HEAVY_PARTS = 6
/** The runner that takes a group of the files and a part of it (packages/hfs/scripts/node-test.mts). */
const DEALS = /\bnode-test\.mjs\s/u

/** What CI runs of a package's specs: the command of its own job, empty for none, and that of each further job, named `light 2/3` or `heavy 1/6`. */
export interface CiTests {
    readonly test: string
    readonly parts: readonly { readonly part: string; readonly test: string }[]
}

/** The `of` parts of one group's command; a command that is the only light part takes the whole group. */
const partsOf = (command: string, group: "light" | "heavy", of: number): CiTests["parts"] =>
    Array.from({ length: of }, (_, at) => `${String(at + 1)}/${String(of)}`).map((shard) => ({ part: `${group} ${shard}`, test: group === "light" && of === 1 ? command : `${command} --shard ${shard}` }))

/**
 * The commands of the spec files `moved` names, or of all of them when it is undefined. `specs` are the ones the tree holds. A step whose files have no verdict of their own,
 * or one npm runs something before or after, stays `npm test`. Light files worth more than one machine take long: every part of them has a job
 * of its own, beside the heavy ones, and the package's own job runs no spec file. A single light part is its own job's. Pure.
 */
export const ciTests = (scripts: Readonly<Record<string, string>>, dir: string, specs: readonly string[] | "built" | undefined, moved: readonly string[] | undefined): CiTests => {
    const split = splitTest(scripts)
    if (split?.specs === undefined || specs === undefined || specs === "built" || scripts.pretest !== undefined || scripts.posttest !== undefined) return { test: "npm test", parts: [] }
    const files = moved ?? specs
    const deals = DEALS.test(split.rest)
    const heavy = deals ? files.filter((file) => HEAVY.test(file)) : []
    const light = files.filter((file) => !heavy.includes(file))
    const lights = deals ? Math.min(LIGHT_PARTS, Math.floor(light.length / LIGHT_PART_FILES) || 1) : 1
    if (moved === undefined && heavy.length === 0 && lights === 1) return { test: "npm test", parts: [] }
    const command = (some: readonly string[], group: string): string =>
        (moved === undefined ? `${split.rest} --group ${group}` : split.rest.replace(`"${String(split.specs)}"`, () => some.map((file) => `"${file.slice(dir.length + 1)}"`).join(" ")))
    const lightParts = light.length === 0 ? [] : partsOf(command(light, "light"), "light", lights)
    const own = lights > 1 ? undefined : lightParts[0]
    return {
        test: own?.test ?? "",
        parts: [...lightParts.slice(own === undefined ? 0 : 1), ...partsOf(command(heavy, "heavy"), "heavy", Math.min(HEAVY_PARTS, heavy.length))],
    }
}
