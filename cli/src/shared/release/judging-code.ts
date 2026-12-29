import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, posix } from "node:path"
import { fileURLToPath } from "node:url"
import type { TreeView } from "./tree-view.js"

/**
 * The code that decides which verdicts of the harness gate may be kept, as one digest in every key: how a step is run and recorded, how its notes become inputs, how a
 * record is judged, and the order the gate goes by. In this repository that code is itself source, so it is read from the tree under check. The code that is running
 * is in the digest beside it: a gate started by an older CLI writes nothing a newer one would take for its own, and the other way round.
 *
 * It ends at this folder. What the files here import from elsewhere in the CLI starts a process, waits for a slot, writes a log or asks git: it decides when and
 * where a step runs, not what a verdict rests on, and a change of it voids no record. The nightly verify runs every step afresh and finds a record such code made wrong.
 */

const FOLDER = "cli/src/shared/release"
/** Where the judging starts. Everything these files import by a relative path belongs to them. */
const STARTS = ["check-cache", "check-steps", "foreign-install", "harness-gate", "judging-code", "read-names", "read-trace", "step-reads", "test-script", "tree-view"]
/** The files of @starci/hfs the records are written, read and hashed with. */
const PRIMITIVES = ["hash", "jsonl"]

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.[^"']+)["']/gu
const sha = (text: string): string => createHash("sha256").update(text).digest("hex")

/** Every file reached from `starts` through relative imports, with its text; `fileOf` names the file a specifier means, and a file `belongs` refuses is not followed. */
const reach = (starts: readonly string[], textOf: (path: string) => string | undefined, fileOf: (path: string) => string, belongs: (path: string) => boolean = () => true): Map<string, string> => {
    const found = new Map<string, string>()
    const open = [...starts]
    for (let path = open.pop(); path !== undefined; path = open.pop()) {
        if (found.has(path) || !belongs(path)) continue
        const text = textOf(path)
        if (text === undefined) continue
        found.set(path, text)
        for (const [, specifier = ""] of text.matchAll(IMPORT)) open.push(fileOf(posix.join(posix.dirname(path), specifier)))
    }
    return found
}

const digest = (files: ReadonlyMap<string, string>): string => sha([...files].toSorted(([left], [right]) => (left < right ? -1 : 1)).map(([path, text]) => `${path}\0${text}`).join("\n"))

const readIfThere = (path: string): string | undefined => (existsSync(path) ? readFileSync(path, "utf8").replaceAll("\r\n", "\n") : undefined)

/** The source files of the tree that `start` consists of: itself and all it imports by a relative path, sorted; none when the tree has no such file. */
export const sourcesFrom = (root: string, tree: Pick<TreeView, "ids">, ...starts: readonly string[]): string[] =>
    [...reach(starts, (path) => (tree.ids.has(path) ? readIfThere(join(root, path)) : undefined), (path) => path.replace(/\.js$/u, ".ts")).keys()].toSorted((left, right) => (left < right ? -1 : 1))

/** The files of the tree whose change voids every record: the judging code, sorted. */
export const judgingFiles = (root: string, tree: Pick<TreeView, "ids">): string[] => {
    const inside = reach(STARTS.map((name) => `${FOLDER}/${name}.ts`), (path) => (tree.ids.has(path) ? readIfThere(join(root, path)) : undefined), (path) => path.replace(/\.js$/u, ".ts"), (path) => posix.dirname(path) === FOLDER)
    return [...inside.keys(), ...PRIMITIVES.map((name) => `packages/hfs/cache/${name}.mts`)].toSorted((left, right) => (left < right ? -1 : 1))
}

/** The judging code of the tree: the source files, as the tree's own ids. */
const inTree = (root: string, tree: TreeView): string => digest(new Map(judgingFiles(root, tree).map((path) => [path, tree.idOf(`f ${path}`)])))

let running: string | undefined

/** The judging code that runs now: the built files beside this one, and those of the installed @starci/hfs. */
const inProcess = (): string => {
    if (running !== undefined) return running
    const here = dirname(fileURLToPath(import.meta.url)).replaceAll("\\", "/")
    const hfs = dirname(createRequire(import.meta.url).resolve("@starci/hfs/package.json"))
    const own = [...reach(STARTS.map((name) => `${here}/${name}.js`), readIfThere, (path) => path, (path) => posix.dirname(path) === here)].map(([path, text]) => [posix.relative(here, path), text] as const)
    const primitives = PRIMITIVES.map((name) => [`hfs/${name}`, readIfThere(join(hfs, "cache", `${name}.mjs`)) ?? ""] as const)
    running = digest(new Map([...own, ...primitives]))
    return running
}

/** The digest of the judging code: the tree's, and the one at work. */
export const judgeId = (root: string, tree: TreeView): string => sha(`${inTree(root, tree)}\n${inProcess()}`)
