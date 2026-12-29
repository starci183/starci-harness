import { createHash, randomBytes } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { dirname, join, posix } from "node:path"
import { captureGit, nulPaths } from "../git.js"
import { buildCachePath } from "../state/ledger.js"

/**
 * The built files of the harness's own packages, kept on this machine (contexts/lane/cache/harness.yaml), so an equal build of any checkout takes them instead of running.
 * The key names the build by what it read (the judge's id of its standing record), since two builds that read the same wrote the same. An entry is a folder
 * `<node slug>.<sha256>` under the store holding `manifest.json` (every output by repository path, with its digest) and the outputs under `files/`.
 */

/** How many entries of one package the store keeps, the least recently used going first. */
export const KEPT_EACH = 6

const MANIFEST = "manifest.json"
const FILES = "files"
/** Path segments that are never outputs: installs and a tool's own cache. */
const NOT_OUTPUT = new Set(["node_modules", ".cache"])

/** The digest of each output, by repository path. */
type Manifest = Readonly<Record<string, string>>

const sha = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex")

/** The part of an entry's name that says whose it is. */
const ownerOf = (dir: string): string => dir.replaceAll("/", "-")

/** The key of one build: the package folder, what the build read, and the Node, platform and machine kind it ran on. Pure over its arguments. */
export const buildKey = (dir: string, read: string, node: string = process.versions.node, platform: string = process.platform, arch: string = process.arch): string =>
    `${ownerOf(dir)}.${sha([dir, read, node, platform, arch].join("\0"))}`

/** The files git ignores below `dir`, but installs and caches, by repository path. */
export const outputsOf = async (root: string, dir: string): Promise<string[]> => {
    const listed = await captureGit(["ls-files", "-o", "-i", "--exclude-standard", "-z", "--", dir, `:(exclude,glob)${dir}/**/node_modules/**`], root)
    if (listed.exitCode !== 0) throw new Error(`git ls-files failed: ${listed.stderr.trim()}`)
    return nulPaths(listed.stdout).filter((path) => !path.split("/").some((segment) => NOT_OUTPUT.has(segment)))
}

/** The files git ignored in a package folder just before its build ran, each with the times the disk gave it. */
export type Before = ReadonlyMap<string, string>

/** The three times of a file, as the disk holds them. */
const timesOf = (file: string): string => {
    const { birthtimeMs, ctimeMs, mtimeMs } = statSync(file)
    return [birthtimeMs, ctimeMs, mtimeMs].join(" ")
}

/** Looks at the outputs of `dir` before a build of it. */
export const lookBefore = async (root: string, dir: string): Promise<Before> => new Map((await outputsOf(root, dir)).map((path) => [path, timesOf(join(root, path))]))

/**
 * The first file of `outputs` the build did not write: it lay there before and none of its times moved. A local `.env`, a coverage report or a file an older
 * build left is one. All three times count, for a copied file keeps the time of its source and a file made again soon can keep its old birth. They are compared
 * with themselves and never with the clock: Linux stamps a file with a clock that may lag some milliseconds behind it.
 */
const leftOver = (root: string, outputs: readonly string[], before: Before): string | undefined => outputs.find((path) => before.get(path) === timesOf(join(root, path)))

/** Removes all but the `KEPT_EACH` most recently used entries of `dir`: only folders this file named. */
const prune = (store: string, dir: string): void => {
    const owner = `${ownerOf(dir)}.`
    const entries = readdirSync(store)
        .filter((name) => name.startsWith(owner) && /^[0-9a-f]{64}$/u.test(name.slice(owner.length)))
        .map((name) => ({ path: join(store, name), used: statSync(join(store, name)).mtimeMs }))
        .toSorted((left, right) => right.used - left.used)
    for (const { path } of entries.slice(KEPT_EACH)) rmSync(path, { recursive: true, force: true })
}

/**
 * Stores the outputs of `dir` under `key`, whole or not at all: they are copied beside the entry, which one rename then puts in place. An entry that is there stays.
 * Nothing is stored while the folder holds a file this build did not write, for every other worktree would get it. Answers a line to say when it could not, else undefined: a store that fails never fails a gate.
 */
export const keep = async (root: string, dir: string, key: string, before: Before): Promise<string | undefined> => {
    const entry = buildCachePath(key)
    const filling = `${entry}.filling-${String(process.pid)}-${randomBytes(4).toString("hex")}`
    try {
        if (existsSync(entry)) return undefined
        const outputs = await outputsOf(root, dir)
        // A build that left nothing ignored has nothing to hand on: an entry of it would pass for one.
        if (outputs.length === 0) return undefined
        const old = leftOver(root, outputs, before)
        if (old !== undefined) return `the built files of ${dir} were not stored: this build did not write ${old}`
        const files: Record<string, string> = {}
        for (const path of outputs) {
            const bytes = readFileSync(join(root, path))
            const copy = join(filling, FILES, path)
            mkdirSync(dirname(copy), { recursive: true })
            writeFileSync(copy, bytes, { mode: statSync(join(root, path)).mode })
            files[path] = sha(bytes)
        }
        writeFileSync(join(filling, MANIFEST), JSON.stringify({ files }))
        renameSync(filling, entry)
        prune(dirname(entry), dir)
        return undefined
    } catch (error) {
        return `the built files of ${dir} were not stored: ${error instanceof Error ? error.message : String(error)}`
    } finally {
        rmSync(filling, { recursive: true, force: true })
    }
}

/** The manifest of an entry, when it names at least one file and only files an output of `dir` can be. */
const manifestOf = (entry: string, dir: string): Manifest | undefined => {
    const { files } = JSON.parse(readFileSync(join(entry, MANIFEST), "utf8")) as { readonly files?: unknown }
    if (typeof files !== "object" || files === null) return undefined
    const all = Object.entries(files as Readonly<Record<string, unknown>>)
    const fits = ([path, digest]: [string, unknown]): boolean =>
        typeof digest === "string" && posix.normalize(path) === path && path.startsWith(`${dir}/`) && !path.split("/").some((segment) => NOT_OUTPUT.has(segment))
    return all.length > 0 && all.every(fits) ? (files as Manifest) : undefined
}

/** Whether git ignores every one of `paths` in this tree: nothing else may be written over. */
const allIgnored = async (root: string, paths: readonly string[]): Promise<boolean> => {
    const checked = await captureGit(["check-ignore", "-z", "--stdin"], root, { input: `${paths.join("\0")}\0` })
    return checked.exitCode === 0 && nulPaths(checked.stdout).length === paths.length
}

/**
 * Puts the outputs of the entry `key` in place. True only when the outputs of `dir` on the disk are then exactly the entry's, by path and digest.
 * False, so the build runs, when there is no whole entry, the disk holds an output the entry does not name (nothing is deleted), or a stored file is not what
 * its manifest says: every file is checked before the first one is written. What is equal already is not written.
 */
export const restore = async (root: string, dir: string, key: string): Promise<boolean> => {
    const entry = buildCachePath(key)
    try {
        const files = manifestOf(entry, dir)
        if (files === undefined) return false
        if ((await outputsOf(root, dir)).some((path) => !Object.hasOwn(files, path))) return false
        const differs = Object.entries(files).filter(([path, digest]) => !existsSync(join(root, path)) || sha(readFileSync(join(root, path))) !== digest)
        const writes = differs.map(([path, digest]) => {
            const stored = join(entry, FILES, path)
            const bytes = readFileSync(stored)
            if (sha(bytes) !== digest) throw new Error(`${stored} is not what the manifest says`)
            return { path, bytes, mode: statSync(stored).mode }
        })
        if (writes.length > 0 && !(await allIgnored(root, writes.map(({ path }) => path)))) return false
        for (const { path, bytes, mode } of writes) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), bytes)
            chmodSync(join(root, path), mode)
        }
        // The last use is what pruning goes by.
        const now = new Date()
        utimesSync(entry, now, now)
        return true
    } catch {
        return false
    }
}
