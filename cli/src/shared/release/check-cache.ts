import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { captureGit } from "../git.js"
import { captureTool, npmVersion } from "../exec.js"
import type { GraphNode } from "./affected.js"
import { inOrder } from "../sequential.js"
import { judgeId } from "./judging-code.js"
import { builtId, nodeOf } from "./step-reads.js"
import type { OwnerReads } from "./step-reads.js"
import { specsOf, splitTest } from "./test-script.js"
import { viewTree } from "./tree-view.js"
import type { TreeView } from "./tree-view.js"

/**
 * The committed check cache of the harness repository itself (contexts/work/lane.md), the harness counterpart of an app's
 * `.starcistacks/cache/` (contexts/work/lane.md). It keeps, per CI node (a package folder or `cli`) and per step of the harness gate, the green
 * verdict of the last real run in `.cache/check/<step>/<node slug>.jsonl`, with what that run READ: the gate starts each step with a recorder
 * (read-trace.ts), and the verdict stands while everything it read and the code that judges (judging-code.ts) are as they were. A test step that starts one
 * process for each spec file keeps that for each file, so an edit runs the files that read it. What a build wrote counts by its content, not by the sources behind it.
 * What the recorder cannot name counts as the whole source of the node and of all it can reach. The record format, the canonical JSON Lines writer and the hash combiner
 * are `@starci/hfs`'s own (`cache/jsonl.mjs`, `cache/hash.mjs`), loaded from the installed package, so the two caches share one format.
 */

/** Where the harness's committed cache lives, repository-relative. */
export const CACHE_ROOT = ".cache"
/** The folder of the per-node step verdicts. */
export const CHECK_FOLDER = `${CACHE_ROOT}/check`
/** An edited, malformed or contradicted record: an error finding wherever it is read. */
export const FORGED = "HARNESS_CHECK_CACHE_FORGED"

/** The gate step kinds that keep a verdict for each node, and the folder each is kept under. `install` (preparation) and `check` (the repository-wide light gates, but `LOADS`) keep none. */
export const CACHED_STEPS = {
    build: "build",
    typecheck: "types",
    declarations: "declarations",
    lint: "lint",
    test: "test",
} as const
export type CachedKind = keyof typeof CACHED_STEPS
export type CacheStep = (typeof CACHED_STEPS)[CachedKind]
/** The one repository-wide check with a record: `check esm-dist`, one verdict for all the packages it loads. */
export const LOADS = { dir: "packages", step: "esm-dist" } as const

/** Whether a gate step kind keeps a verdict. */
export const isCachedKind = (kind: string): kind is CachedKind => Object.hasOwn(CACHED_STEPS, kind)

/** The node and the step a gate step keeps its verdict under, or undefined when it keeps none. */
export const recordOf = (step: { readonly kind: string; readonly dir: string; readonly args?: readonly string[] | undefined }): StepRef | undefined => {
    if (isCachedKind(step.kind)) return { dir: step.dir, step: CACHED_STEPS[step.kind] }
    return step.kind === "check" && step.args?.join(" ") === `check ${LOADS.step}` ? LOADS : undefined
}

/** Path segments whose files never join a key: install and build output, and the cache itself. */
const EXCLUDED_SEGMENTS = new Set(["node_modules", "dist", CACHE_ROOT])

/** One record, in `@starci/hfs`'s record shape (cache/types.mts CacheRecord). */
export interface HarnessRecord {
    readonly path: string
    readonly step: string
    readonly hash: string
    readonly findings: readonly unknown[]
    readonly data?: unknown
}

/** What a record's hash is made of, kept in the record so a reader can recompute it and see an edit. */
export interface KeyParts {
    /** The digest of the code that decides what may be kept. */
    readonly judge: string
    readonly tool: string
    /** The digest of what the step read and of what it was then (`Proof`). */
    readonly proof: string
}

/** What one unit of a step (a spec file, or the whole step under `""`) read, against the list `reads` of its record. */
export interface Unit {
    /** Which entries of `reads` it read: a bit for each, base64. */
    readonly read: string
    /** The digest of all of them the tree itself answers. */
    readonly own: string
    /** For each node whose built files it read, the digest of those files. */
    readonly built: Readonly<Record<string, string>>
}

/** What a green step rests on. */
export interface Proof {
    /** The inputs any unit read (step-reads.ts), sorted. */
    readonly reads: readonly string[]
    readonly units: Readonly<Record<string, Unit>>
    /** For each node whose built files were read, what the build that wrote them had read: while a build of that stands, its files are the same without looking. */
    readonly builds: Readonly<Record<string, string>>
}

/** The `@starci/hfs` cache primitives the harness cache reuses. */
interface Primitives {
    readonly combineHashes: (parts: Readonly<Record<string, string>>) => string
    readonly serializeRecords: (records: readonly HarnessRecord[]) => string
    readonly parseRecords: (text: string) => { readonly records: HarnessRecord[]; readonly invalid: number }
}

let primitives: Primitives | undefined

/** Loads the record writer, parser and hash combiner of the installed `@starci/hfs` (its cache/ files, by path: the package exports no subpath for them). */
export const loadPrimitives = async (): Promise<Primitives> => {
    if (primitives !== undefined) return primitives
    const hfs = dirname(createRequire(import.meta.url).resolve("@starci/hfs/package.json"))
    const jsonl = (await import(pathToFileURL(join(hfs, "cache", "jsonl.mjs")).href)) as Pick<Primitives, "serializeRecords" | "parseRecords">
    const hash = (await import(pathToFileURL(join(hfs, "cache", "hash.mjs")).href)) as Pick<Primitives, "combineHashes">
    primitives = { combineHashes: hash.combineHashes, serializeRecords: jsonl.serializeRecords, parseRecords: jsonl.parseRecords }
    return primitives
}

/** The file name of a node's records: its folder with `/` as `-` (`packages/hfs` -> `packages-hfs`). */
export const slugOf = (dir: string): string => dir.replaceAll("/", "-")

/** The repository-relative file of one node's records of one step. */
export const recordFile = (step: string, dir: string): string => `${CHECK_FOLDER}/${step}/${slugOf(dir)}.jsonl`

/** Whether a repository path joins a key: it lies under no node_modules, dist or .cache segment. */
export const keyed = (path: string): boolean => !path.split("/").some((segment) => EXCLUDED_SEGMENTS.has(segment))

/** Whether a tracked path is excluded only for a `node_modules` it lies under: git holds no real install, so it is a fixture somebody wrote. */
const isFixtureInstall = (path: string): boolean => path.includes("/node_modules/") && keyed(path.replaceAll("/node_modules/", "/"))

/** The top-level entry a repository path sits under: `packages/<name>` for a package's files, else its first segment. */
export const treeOf = (path: string): string => {
    const [first = "", second] = path.split("/")
    return first === "packages" && second !== undefined && path.includes("/", "packages/".length) ? `packages/${second}` : first
}

/**
 * The content id of every keyed file of the work tree, by repository path: git's blob id from the index (`git ls-files -s`, the bytes a commit carries,
 * the same on every host whatever its line endings), and for a file the work tree changed or git does not track yet, the id `git hash-object` gives its
 * current bytes (the blob it would commit); `absent` for a deleted one. A clean checkout (CI) takes the index alone.
 */
export const fileIds = async (root: string): Promise<Map<string, string>> => {
    const ids = new Map<string, string>()
    const listed = await captureGit(["ls-files", "-s", "-z"], root)
    if (listed.exitCode !== 0) throw new Error(`git ls-files failed: ${listed.stderr.trim()}`)
    for (const entry of listed.stdout.split("\0")) {
        const tab = entry.indexOf("\t")
        if (tab < 0) continue
        const path = entry.slice(tab + 1)
        const id = entry.slice(0, tab).split(" ")[1]
        // A fixture may hold a `node_modules` of its own in git: those files are source like any other.
        if (id !== undefined && (keyed(path) || isFixtureInstall(path))) ids.set(path, id)
    }
    const status = await captureGit(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"], root)
    if (status.exitCode !== 0) throw new Error(`git status failed: ${status.stderr.trim()}`)
    const dirty: string[] = []
    for (const entry of status.stdout.split("\0")) {
        // `XY path`; the capture trims the output, so the first entry may have lost the space a clean index column starts with.
        const path = /^[ MADRCUT?!]{1,2} (.+)$/u.exec(entry)?.[1]
        if (path === undefined) continue
        if (!keyed(path) && !ids.has(path)) continue
        if (!existsSync(join(root, path))) ids.set(path, "absent")
        else dirty.push(path)
    }
    if (dirty.length > 0) {
        const hashed = await captureTool("git", ["hash-object", "--stdin-paths"], root, { input: `${dirty.join("\n")}\n` })
        const lines = hashed.stdout.split(/\r?\n/u).filter((line) => line.trim() !== "")
        if (hashed.exitCode !== 0 || lines.length !== dirty.length) throw new Error(`git hash-object failed: ${hashed.stderr.trim()}`)
        dirty.forEach((path, index) => ids.set(path, lines[index] ?? "absent"))
    }
    return ids
}

/** The digest of every top-level tree (`packages/<name>` counting as its own): each its files' ids by path. */
export const treeDigests = (ids: ReadonlyMap<string, string>, combine: Primitives["combineHashes"]): Map<string, string> => {
    const byTree = new Map<string, Record<string, string>>()
    for (const [path, id] of ids) {
        const tree = treeOf(path)
        const files = byTree.get(tree) ?? {}
        files[path] = id
        byTree.set(tree, files)
    }
    return new Map([...byTree].map(([tree, files]) => [tree, combine(files)]))
}

/** The nodes `dir`'s steps can read: itself and every node its needs reach, transitively (cycles allowed), sorted. Pure. */
export const closureOf = (dir: string, graph: readonly GraphNode[]): string[] => {
    const byDir = new Map(graph.map((node) => [node.dir, node]))
    const seen = new Set<string>()
    const visit = (at: string): void => {
        if (seen.has(at)) return
        seen.add(at)
        for (const need of byDir.get(at)?.needs ?? []) visit(need)
    }
    visit(dir)
    return [...seen].toSorted((left, right) => left.localeCompare(right))
}

/** The Node and npm majors the steps run on, whoever started the gate: the tool part of every key (each tool a step runs is pinned by the node's own lockfile, inside its source). */
export const toolPart = (node: string = process.versions.node, npm: string | undefined = npmVersion()): string => `node${node.split(".")[0] ?? node} npm${npm?.split(".")[0] ?? "-"}`

/** The digest of everything `dir`'s steps can reach: the tracked trees of its closure and the top-level trees those read. Pure over its inputs. */
export const wholeSource = (dir: string, graph: readonly GraphNode[], trees: ReadonlyMap<string, string>, combine: Primitives["combineHashes"]): string => {
    const closure = closureOf(dir, graph)
    const byDir = new Map(graph.map((node) => [node.dir, node]))
    const reads = [...new Set(closure.flatMap((node) => byDir.get(node)?.reads ?? []))]
    return combine(Object.fromEntries([...closure, ...reads].map((each) => [each, trees.get(each) ?? "absent"])))
}

const sha = (text: string): string => createHash("sha256").update(text).digest("hex")

/** The digest of a proof, whatever the order of its keys. */
const proofId = ({ reads, units, builds }: Proof): string => {
    const sorted = <Value>(record: Readonly<Record<string, Value>>): (readonly [string, Value])[] => Object.entries(record).toSorted(([left], [right]) => (left < right ? -1 : 1))
    return sha(JSON.stringify([reads, sorted(units).map(([name, unit]) => [name, unit.read, unit.own, sorted(unit.built)]), sorted(builds)]))
}

/** The hash of a record: its parts with the node and the step. Pure. */
export const keyOf = (parts: KeyParts, dir: string, step: string, combine: Primitives["combineHashes"]): string => combine({ ...parts, path: dir, step })

/** What every key of one gate has in common. */
export type KeyBase = Pick<KeyParts, "judge" | "tool">

/** Consecutive sorted paths share their leading characters. The length is in UTF-16 code units, like slice. */
const frontCode = (input: string, previous: string): string => {
    let shared = 0
    while (shared < input.length && input[shared] === previous[shared]) shared++
    return `${String(shared)}:${input.slice(shared)}`
}

/** A spec typically sees very few or almost all of a block of inputs. Only runs of empty or full bits are shortened. */
const packBits = (bits: string): string => bits.replace(/A{6,}|\/{6,}/gu, (run) => `!${run.charAt(0)}${String(run.length)}.`)

/** The green record of one step that rests on `proof`. */
export const greenRecord = (dir: string, step: string, base: KeyBase, proof: Proof, combine: Primitives["combineHashes"]): HarnessRecord => {
    const parts: KeyParts = { ...base, proof: proofId(proof) }
    const reads = proof.reads.map((input, index) => frontCode(input, proof.reads[index - 1] ?? ""))
    const units = Object.fromEntries(Object.entries(proof.units).map(([name, unit]) => [name, { ...unit, read: packBits(unit.read) }]))
    return { path: dir, step, hash: keyOf(parts, dir, step, combine), findings: [], data: { parts, reads, units, builds: proof.builds, verdict: "green" } }
}

/** One error finding about the cache, in the shape the gate reports. */
export interface CacheFinding {
    readonly level: "error"
    readonly code: string
    readonly path: string
    readonly message: string
}

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value)
const isTexts = (value: unknown): value is Readonly<Record<string, string>> => isObject(value) && Object.values(value).every((each) => typeof each === "string")
const isParts = (value: unknown): value is KeyParts => isObject(value) && typeof value.judge === "string" && typeof value.proof === "string" && typeof value.tool === "string"
const isUnit = (value: unknown): value is Unit => isObject(value) && typeof value.read === "string" && typeof value.own === "string" && isTexts(value.built)

/** Bound expansion before allocating even when the record is damaged. A bitmap has exactly one bit per input, padded to base64. */
const unpackBits = (packed: string, length: number): string | undefined => {
    let left = length
    const bits = packed.replace(/!([A/])(\d+)\./gu, (_run, bit: string, count: string) => {
        const size = Number(count)
        if (size > left) return "!"
        left -= size
        return bit.repeat(size)
    })
    return bits.length === length && !bits.includes("!") && packBits(bits) === packed ? bits : undefined
}

/** The proof a record's data holds, or undefined when it holds none. The digest covers the original names and bitmaps. */
const proofIn = (data: unknown): Proof | undefined => {
    if (!isObject(data) || !Array.isArray(data.reads) || !data.reads.every((each) => typeof each === "string")) return undefined
    if (!isObject(data.units) || !Object.values(data.units).every(isUnit) || !isTexts(data.builds)) return undefined
    const width = Math.ceil(data.reads.length / 24) * 4
    let left = 16 * 1024 * 1024 - width * Object.keys(data.units).length
    if (left < 0) return undefined
    const reads: string[] = []
    let previous = ""
    for (const line of data.reads) {
        const colon = line.indexOf(":")
        const shared = Number(line.slice(0, colon))
        if (colon < 1 || !Number.isSafeInteger(shared) || shared < 0 || shared > previous.length) return undefined
        left -= shared + line.length - colon - 1
        if (left < 0) return undefined
        const input = previous.slice(0, shared) + line.slice(colon + 1)
        if (frontCode(input, previous) !== line) return undefined
        reads.push(input)
        previous = input
    }
    const units = new Map<string, Unit>()
    for (const [name, unit] of Object.entries(data.units as Proof["units"])) {
        const read = unpackBits(unit.read, width)
        if (read === undefined) return undefined
        units.set(name, { ...unit, read })
    }
    return { reads, units: Object.fromEntries(units), builds: data.builds }
}

const extraFields = (value: unknown, names: readonly string[]): boolean => isObject(value) && Object.keys(value).some((key) => !names.includes(key))

/**
 * The key parts to verify, a fault, or undefined for a different shape. Every line must belong to its file and claim a green result.
 * Unknown fields describe another layout. Missing evidence in the layout we write is damage, never a reason to trust the record.
 */
const partsOf = (record: HarnessRecord, file: string): KeyParts | string | undefined => {
    if (file !== recordFile(record.step, record.path)) return `names ${record.path} ${record.step}, not the node and step of its file`
    const data = record.data
    if (!isObject(data) || data.verdict !== "green" || record.findings.length !== 0) return "is not a green verdict: only green records are written"
    if (extraFields(record, ["path", "step", "hash", "findings", "data"]) || extraFields(data, ["parts", "verdict", "reads", "units", "builds"])) return undefined
    if (extraFields(data.parts, ["judge", "proof", "tool"])) return undefined
    if (isObject(data.units) && Object.values(data.units).some((unit) => extraFields(unit, ["read", "own", "built"]))) return undefined
    return isParts(data.parts) ? data.parts : "carries no key parts"
}

/** Check the proof and hash even when another judge or tool wrote the record. */
const recordFault = (record: HarnessRecord, parts: KeyParts, combine: Primitives["combineHashes"]): string | undefined => {
    const proof = proofIn(record.data)
    if (proof === undefined || proofId(proof) !== parts.proof) return "says it read what its parts do not name (edited by hand)"
    if (keyOf(parts, record.path, record.step, combine) !== record.hash) return "has a hash its own parts do not make (edited by hand)"
    return undefined
}

/** The records of the cache, by `<step>\0<dir>`, and the faults of every record or line that cannot be trusted. */
export interface Book {
    readonly records: ReadonlyMap<string, readonly HarnessRecord[]>
    readonly forged: readonly CacheFinding[]
}

const bookKey = (step: string, dir: string): string => `${step}\0${dir}`

/** Whether a book holds this very record. */
export const isIn = (book: Book, { step, path, hash }: HarnessRecord): boolean => (book.records.get(bookKey(step, path)) ?? []).some((record) => record.hash === hash)

/** Two books as one. */
export const joined = (left: Book, right: Book): Book => ({
    records: new Map([...new Set([...left.records.keys(), ...right.records.keys()])].map((key) => [key, [...(left.records.get(key) ?? []), ...(right.records.get(key) ?? [])]])),
    forged: [...left.forged, ...right.forged],
})

/** A book from the text of each record file, by repository path. */
export const bookOf = (files: ReadonlyMap<string, string>, p: Primitives): Book => {
    const records = new Map<string, HarnessRecord[]>()
    const forged: CacheFinding[] = []
    for (const [file, text] of [...files].toSorted(([left], [right]) => left.localeCompare(right))) {
        const parsed = p.parseRecords(text)
        if (parsed.invalid > 0) forged.push({ level: "error", code: FORGED, path: file, message: `${String(parsed.invalid)} line(s) of ${file} are not records` })
        for (const record of parsed.records) {
            const parts = partsOf(record, file)
            if (parts === undefined) continue
            const fault = typeof parts === "string" ? parts : recordFault(record, parts, p.combineHashes)
            if (fault !== undefined) {
                forged.push({ level: "error", code: FORGED, path: file, message: `the record of ${record.path} ${record.step} ${fault}` })
                continue
            }
            const key = bookKey(record.step, record.path)
            records.set(key, [...(records.get(key) ?? []), record])
        }
    }
    return { records, forged }
}

/** What is wrong with the records the work tree itself holds: each edited or malformed one. */
export const treeFaults = async (root: string): Promise<readonly CacheFinding[]> => bookOf(readTreeFiles(root), await loadPrimitives()).forged

/** The record files of the work tree's cache, by repository path. */
export const readTreeFiles = (root: string): Map<string, string> => {
    const files = new Map<string, string>()
    const folder = join(root, CHECK_FOLDER)
    if (!existsSync(folder)) return files
    for (const step of readdirSync(folder, { withFileTypes: true })) {
        if (!step.isDirectory()) continue
        for (const file of readdirSync(join(folder, step.name))) if (file.endsWith(".jsonl")) files.set(`${CHECK_FOLDER}/${step.name}/${file}`, readFileSync(join(folder, step.name, file), "utf8"))
    }
    return files
}

/** The record files of several folders that each hold a cache of their own, by repository path: the lines of one file follow each other, each once. */
export const gatherFiles = (folders: readonly string[]): Map<string, string> => {
    const lines = new Map<string, Set<string>>()
    for (const [file, text] of folders.flatMap((folder) => [...readTreeFiles(folder)])) {
        const known = lines.get(file) ?? new Set<string>()
        for (const line of text.split("\n").filter((each) => each !== "")) known.add(line)
        lines.set(file, known)
    }
    return new Map([...lines].map(([file, known]) => [file, `${[...known].join("\n")}\n`]))
}

/** The record files of the cache as commit `rev` holds them, by repository path; empty when the commit has none or cannot be read. */
export const readRevFiles = async (root: string, rev: string): Promise<Map<string, string>> => {
    const files = new Map<string, string>()
    const listed = await captureGit(["ls-tree", "-r", "-z", "--name-only", rev, "--", CHECK_FOLDER], root)
    if (listed.exitCode !== 0) return files
    for (const path of listed.stdout.split("\0").filter((each) => each.endsWith(".jsonl"))) {
        const shown = await captureGit(["show", `${rev}:${path}`], root)
        if (shown.exitCode === 0) files.set(path, shown.stdout)
    }
    return files
}

/** A proof of the current shape made by this judging code and these tools. */
const proofOf = (record: HarnessRecord, base: KeyBase): Proof | undefined => {
    const parts = partsOf(record, recordFile(record.step, record.path))
    return typeof parts === "object" && parts.judge === base.judge && parts.tool === base.tool ? proofIn(record.data) : undefined
}

const bitsOf = (reads: readonly string[], read: ReadonlySet<string>): string => {
    const bytes = new Uint8Array(Math.ceil(reads.length / 8))
    reads.forEach((input, at) => {
        if (read.has(input)) bytes[at >> 3] = (bytes[at >> 3] ?? 0) | (1 << (at & 7))
    })
    return Buffer.from(bytes).toString("base64")
}

const readBy = (reads: readonly string[], unit: Unit): string[] => {
    const bytes = Buffer.from(unit.read, "base64")
    return reads.filter((_, at) => ((bytes[at >> 3] ?? 0) & (1 << (at & 7))) !== 0)
}

/** The step a record is asked for: its node and its name, and the spec files it consists of when the gate keeps one verdict for each. */
export interface AskedStep {
    readonly dir: string
    readonly step: string
    /** The spec files the tree holds; undefined for a step that is one unit, `built` for spec files a build writes, which only the built tree can list. */
    readonly specs?: readonly string[] | "built" | undefined
    /** What the step reads, sorted, when the gate names it itself and no notes do: only a record of exactly these inputs speaks for it. */
    readonly declared?: readonly string[] | undefined
}

/** What the records say of a step. `moved` names the units that must run (all of them under `""` for a step of one unit); `ask` the nodes whose build must be there first. */
export type Answer = { readonly state: "stands" } | { readonly state: "moved"; readonly units: readonly string[] } | { readonly state: "ask"; readonly nodes: readonly string[] }

/** Judges the records of a book against a tree. */
export interface Judge {
    readonly tree: TreeView
    readonly base: KeyBase
    readonly answer: (asked: AskedStep) => Answer
    /** What the build of `node` read, as one id, when a record of it stands: two builds of one id wrote the same. Undefined when none stands. */
    readonly buildOf: (node: string) => string | undefined
    /** The built files of `node` lie on the disk now, made from this tree by this gate. */
    readonly built: (node: string) => void
    /** The record of a step from what the units that ran read (by unit), and what stood of it before. Undefined when a unit left no notes. */
    readonly record: (asked: AskedStep, ran: ReadonlyMap<string, OwnerReads>) => HarnessRecord | undefined
    /** Takes a green record of this gate into the book, so that what follows it can rest on it. */
    readonly take: (record: HarnessRecord) => void
    /** The one record a step that stands should have now: a build that ran again and wrote the same files has a new record, and spec files judged apart become one line. */
    readonly renewed: (asked: AskedStep) => HarnessRecord
}

const BUILD = "build"

/** The digest of what a unit read and what it was. */
const readId = (inputs: readonly string[], unit: Unit): string => sha(JSON.stringify([inputs, unit.own, Object.entries(unit.built).toSorted(([left], [right]) => (left < right ? -1 : 1))]))

/** What a unit read of a node none of whose built files was there: nothing a build of that node says, so no build is made to judge it. */
const UNBUILT = "not built"

/**
 * Whether a unit asked by name for a file that only a build of a package brings, where that package was not built. A test may skip itself for want of it, and a typed lint
 * judges what it cannot resolve as nothing, and both end green all the same: the record would stand wherever nothing is built, a release among them, and the step would
 * judge it nowhere. A look at the names in the package is no such question.
 */
const isMissingBuilt = (inputs: readonly string[], built: Readonly<Record<string, string>>): boolean =>
    inputs.some((input) => input.startsWith("Of ") && built[nodeOf(input.slice("Of ".length)) ?? "."] === UNBUILT)

/** A unit that stands, with the proof that holds it. */
interface Standing {
    readonly unit: Unit
    readonly inputs: readonly string[]
}

class Judging implements Judge {
    readonly tree: TreeView
    readonly base: KeyBase
    readonly #root: string
    readonly #combine: Primitives["combineHashes"]
    readonly #records: Map<string, HarnessRecord[]>
    /** Whether a node's built files may be read from the disk when their build does not stand: never in CI's plan, which has none. */
    readonly #disk: boolean
    readonly #onDisk = new Set<string>()
    readonly #builds = new Map<string, readonly string[]>()
    readonly #isBuilt = new Map<string, boolean>()

    constructor(root: string, tree: TreeView, book: Book, base: KeyBase, disk: boolean, combine: Primitives["combineHashes"]) {
        this.#root = root
        this.tree = tree
        this.base = base
        this.#records = new Map([...book.records].map(([key, records]) => [key, [...records]]))
        this.#disk = disk
        this.#combine = combine
    }

    #ownId(inputs: readonly string[]): string {
        return sha(inputs.filter((input) => !input.startsWith("O")).map((input) => `${input}\0${this.tree.idOf(input)}`).join("\n"))
    }

    /** What builds wrote, as it lies on the disk now; `known` keeps the digests of one look, so that spec files that load the same files hash them once. */
    #builtIds(inputs: readonly string[], known: Map<string, string>): Record<string, string> {
        const byNode = new Map<string, string[]>()
        for (const input of inputs) {
            if (!input.startsWith("O")) continue
            const path = input.slice(input.indexOf(" ") + 1)
            const node = nodeOf(path) ?? "."
            const digest = known.get(input) ?? builtId(this.#root, input.slice(1, input.indexOf(" ")), path, this.tree)
            known.set(input, digest)
            byNode.set(node, [...(byNode.get(node) ?? []), `${input}\0${digest}`])
        }
        return Object.fromEntries([...byNode].map(([node, lines]) => [node, this.#hasBuilt(node) ? sha(lines.join("\n")) : UNBUILT]))
    }

    /** Whether anything a build of `node` may have written lies on the disk. */
    #hasBuilt(node: string): boolean {
        const known = this.#isBuilt.get(node)
        if (known !== undefined) return known
        const isLeft = (folder: string): boolean => readdirSync(join(this.#root, folder), { withFileTypes: true }).some((entry) => {
            const path = `${folder}/${entry.name}`
            return entry.name !== "node_modules" && (entry.isDirectory() ? isLeft(path) : !this.tree.holds(path))
        })
        const found = existsSync(join(this.#root, node)) && isLeft(node)
        this.#isBuilt.set(node, found)
        return found
    }

    /**
     * What each build of `node` read whose record stands, the newest first. Two builds that read the same wrote the same, so it is no part of it which record says so; a build that ran
     * again on another machine may have looked for one file more, and what rests on the one before it still does while that one stands.
     * A build that rests on itself through others stands on nothing.
     */
    #buildsOf(node: string): readonly string[] {
        const kept = this.#builds.get(node)
        if (kept !== undefined) return kept
        this.#builds.set(node, [])
        const standing = this.#proofs({ dir: node, step: BUILD }).flatMap((proof) => {
            const unit = proof.units[""]
            return unit !== undefined && this.#unit(proof, unit, new Map()).length === 0 ? [readId(readBy(proof.reads, unit), unit)] : []
        })
        this.#builds.set(node, standing)
        return standing
    }

    /** What keeps a unit from standing: nothing, `""` when something it read moved, else the nodes whose built files must be looked at. */
    #unit(proof: Proof, unit: Unit, known: Map<string, string>): readonly string[] {
        const inputs = readBy(proof.reads, unit)
        if (this.#ownId(inputs) !== unit.own) return [""]
        const ask: string[] = []
        for (const [node, digest] of Object.entries(unit.built)) {
            if (digest === UNBUILT) {
                if (this.#hasBuilt(node)) return [""]
                continue
            }
            const build = proof.builds[node]
            if (build !== undefined && this.#buildsOf(node).includes(build)) continue
            if (!this.#disk) return [""]
            if (!this.#onDisk.has(node)) ask.push(node)
            else if (this.#builtIds(inputs.filter((input) => input.startsWith("O") && (nodeOf(input.slice(input.indexOf(" ") + 1)) ?? ".") === node), known)[node] !== digest) return [""]
        }
        return ask
    }

    #proofs({ dir, step }: AskedStep): Proof[] {
        return (this.#records.get(bookKey(step, dir)) ?? []).flatMap((record) => {
            const proof = proofOf(record, this.base)
            return proof === undefined ? [] : [proof]
        })
    }

    /** The units of a step that stand, and what is wanted of the others. */
    #judge(asked: AskedStep): { readonly standing: ReadonlyMap<string, Standing>; readonly moved: readonly string[]; readonly ask: readonly string[] } {
        const proofs = this.#proofs(asked)
        const known = new Map<string, string>()
        const names = asked.specs === "built" ? [...new Set(proofs.flatMap((proof) => Object.keys(proof.units)))] : (asked.specs ?? [""])
        const standing = new Map<string, Standing>()
        const moved: string[] = []
        const ask = new Set<string>()
        if (asked.specs === "built") {
            // The list of the files is the build's: it is the recorded one only while that build is.
            const builds = this.#buildsOf(asked.dir)
            if (names.length === 0 || !proofs.some((proof) => builds.includes(proof.builds[asked.dir] ?? ""))) return { standing, moved: this.#disk ? [] : [""], ask: this.#disk ? [asked.dir] : [] }
        }
        for (const name of names) {
            const verdicts = proofs.flatMap((proof) => {
                const unit = proof.units[name]
                return unit === undefined || (asked.declared !== undefined && readBy(proof.reads, unit).join("\n") !== asked.declared.join("\n")) ? [] : [{ proof, unit, wants: this.#unit(proof, unit, known) }]
            })
            const holds = verdicts.find(({ wants }) => wants.length === 0)
            const open = verdicts.find(({ wants }) => !wants.includes(""))
            if (holds !== undefined) standing.set(name, { unit: holds.unit, inputs: readBy(holds.proof.reads, holds.unit) })
            else if (open === undefined) moved.push(name)
            else for (const node of open.wants) ask.add(node)
        }
        return { standing, moved, ask: [...ask].toSorted((left, right) => left.localeCompare(right)) }
    }

    answer(asked: AskedStep): Answer {
        // A pattern no spec file matches: nothing was judged, so nothing stands.
        if (asked.specs?.length === 0) return { state: "moved", units: [""] }
        const { moved, ask } = this.#judge(asked)
        if (ask.length > 0) return { state: "ask", nodes: ask }
        // Every spec file at once is what the step's own pattern names: one run, however many they are.
        const isEvery = Array.isArray(asked.specs) && moved.length > 1 && moved.length === asked.specs.length
        return moved.length > 0 ? { state: "moved", units: isEvery ? [""] : moved } : { state: "stands" }
    }

    buildOf(node: string): string | undefined {
        return this.#buildsOf(node)[0]
    }

    built(node: string): void {
        this.#onDisk.add(node)
        // A build that could not be judged before these files were there can be now.
        this.#builds.clear()
        this.#isBuilt.clear()
    }

    #green(asked: AskedStep, units: ReadonlyMap<string, { readonly inputs: readonly string[]; readonly own: string; readonly built: Readonly<Record<string, string>> }>): HarnessRecord {
        const reads = [...new Set([...units.values()].flatMap(({ inputs }) => inputs))].toSorted((left, right) => (left < right ? -1 : 1))
        const nodes = new Set([...units.values()].flatMap(({ built }) => Object.keys(built).filter((node) => built[node] !== UNBUILT)))
        const builds = Object.fromEntries([...nodes].flatMap((node) => {
            const [read] = this.#buildsOf(node)
            return read === undefined ? [] : [[node, read]]
        }))
        const proof: Proof = { reads, builds, units: Object.fromEntries([...units].map(([name, { inputs, own, built }]) => [name, { read: bitsOf(reads, new Set(inputs)), own, built }])) }
        return greenRecord(asked.dir, asked.step, this.base, proof, this.#combine)
    }

    /**
     * The inputs of a build: not what it wrote itself. A file of an earlier build that it read and did not write first is an input nothing names; a folder is none, for a compiler asks
     * whether its output folder is there and makes it, and no file it may hold has been read by that.
     */
    #ofBuild(dir: string, inputs: readonly string[]): string[] {
        const isOwn = (input: string): boolean => input.startsWith("O") && nodeOf(input.slice(input.indexOf(" ") + 1)) === dir
        const stale = inputs.some((input) => isOwn(input) && input.startsWith("Of ") && statSync(join(this.#root, input.slice("Of ".length)), { throwIfNoEntry: false })?.isFile() === true)
        return [...new Set([...inputs.filter((input) => !isOwn(input)), ...(stale ? [`w ${dir}`] : [])])]
    }

    record(asked: AskedStep, ran: ReadonlyMap<string, OwnerReads>): HarnessRecord | undefined {
        // A step that left no notes was not watched: it has no record.
        if (ran.size === 0) return undefined
        const run = ran.get("")?.inputs ?? new Set<string>()
        const known = new Map<string, string>()
        const own = asked.declared !== undefined ? [] : [`j ${asked.dir}/package.json`, ...(asked.step === "test" && asked.specs === undefined ? [`g ${asked.dir}`, ...(this.tree.nodeBuilds(asked.dir) ? [`Og ${asked.dir}`] : [])] : [])]
        const names = asked.specs === undefined ? [""] : [...ran.keys()].filter((name) => name !== "")
        if (names.length === 0) return undefined
        const units = new Map([...this.#judge(asked).standing].map(([name, { unit, inputs }]) => [name, { inputs, own: unit.own, built: unit.built }]))
        for (const name of names) {
            const read = asked.specs === undefined ? [...ran.values()].flatMap(({ inputs }) => [...inputs]) : [...run, ...(ran.get(name)?.inputs ?? [])]
            // A step's own manifest holds the command it ran, and a run over a pattern of spec files takes every one there is.
            const all = [...new Set([...own, ...read])]
            const inputs = (asked.step === BUILD ? this.#ofBuild(asked.dir, all) : all).toSorted((left, right) => (left < right ? -1 : 1))
            const built = this.#builtIds(inputs, known)
            if ((asked.step === "test" || asked.step === CACHED_STEPS.lint) && isMissingBuilt(inputs, built)) units.delete(name)
            else units.set(name, { inputs, own: this.#ownId(inputs), built })
        }
        return units.size === 0 ? undefined : this.#green(asked, units)
    }

    take(record: HarnessRecord): void {
        const key = bookKey(record.step, record.path)
        this.#records.set(key, [record, ...(this.#records.get(key) ?? [])])
        if (record.step === BUILD) this.#builds.clear()
    }

    renewed(asked: AskedStep): HarnessRecord {
        const { standing } = this.#judge(asked)
        return this.#green(asked, new Map([...standing].map(([name, { unit, inputs }]) => [name, { inputs, own: unit.own, built: unit.built }])))
    }
}

/** The work tree of `root` as it stands now, for the inputs of the records. */
export const openTree = async (root: string, graph: readonly GraphNode[]): Promise<TreeView> => {
    const p = await loadPrimitives()
    const ids = await fileIds(root)
    const trees = treeDigests(ids, p.combineHashes)
    return viewTree(root, ids, (node) => wholeSource(node, graph, trees, p.combineHashes))
}

/** Whether everything of the tree a record names was the same before and after the run that made it. A file edited while a step ran may have been read in either state. */
export const readsHold = (record: HarnessRecord, before: TreeView, after: TreeView): boolean => proofIn(record.data)?.reads.every((input) => input.startsWith("O") || before.idOf(input) === after.idOf(input)) === true

/** Opens a judge of each book over the work tree of `root`. `disk`: whether built files may be looked at when no record speaks for them. */
export const openJudges = async (root: string, graph: readonly GraphNode[], books: readonly Book[], disk: boolean, tool: string = toolPart()): Promise<Judge[]> => {
    const p = await loadPrimitives()
    const tree = await openTree(root, graph)
    const base: KeyBase = { judge: judgeId(root, tree), tool }
    return books.map((book) => new Judging(root, tree, book, base, disk, p.combineHashes))
}

/**
 * Writes the green records, one file per node and step holding that one record (a union merge of two branches may leave two lines in a file: the reader takes what
 * stands of each, and the next write leaves one), and removes the record a step contradicted (it ran red while its record claims green). Given the
 * `graph` of the tree it also prunes (`pruneRecords`). Returns the files written or removed, repository-relative.
 */
export const writeRecords = async (root: string, green: readonly HarnessRecord[], contradicted: readonly StepRef[] = [], graph?: readonly Pick<GraphNode, "dir">[]): Promise<string[]> => {
    const p = await loadPrimitives()
    const touched: string[] = []
    for (const record of green) {
        const file = recordFile(record.step, record.path)
        const text = p.serializeRecords([record])
        const absolute = join(root, file)
        if (existsSync(absolute) && readFileSync(absolute, "utf8") === text) continue
        mkdirSync(dirname(absolute), { recursive: true })
        writeFileSync(absolute, text)
        touched.push(file)
    }
    for (const { dir, step } of contradicted) {
        const absolute = join(root, recordFile(step, dir))
        if (!existsSync(absolute)) continue
        rmSync(absolute)
        touched.push(recordFile(step, dir))
    }
    if (graph !== undefined) touched.push(...pruneRecords(root, new Set([LOADS.dir, ...graph.map((node) => slugOf(node.dir))]), p))
    return touched
}

/**
 * Removes the record files nothing can match any more: the file of a node absent from the graph (its package was deleted or renamed), of a folder that is no
 * cached step, and a file whose every record has another shape. Keep mixed files and damaged evidence for the gate.
 */
export const pruneRecords = (root: string, liveSlugs: ReadonlySet<string>, p: Pick<Primitives, "parseRecords">): string[] => {
    const removed: string[] = []
    const folder = join(root, CHECK_FOLDER)
    if (!existsSync(folder)) return removed
    const steps = new Set<string>([LOADS.step, ...Object.values(CACHED_STEPS)])
    for (const step of readdirSync(folder, { withFileTypes: true })) {
        if (!step.isDirectory()) continue
        for (const file of readdirSync(join(folder, step.name))) {
            if (!file.endsWith(".jsonl")) continue
            const absolute = join(folder, step.name, file)
            const parsed = p.parseRecords(readFileSync(absolute, "utf8"))
            const gone = !steps.has(step.name) || !liveSlugs.has(file.slice(0, -".jsonl".length))
            const outdated = parsed.invalid === 0 && parsed.records.length > 0 && parsed.records.every((record) => partsOf(record, `${CHECK_FOLDER}/${step.name}/${file}`) === undefined)
            if (!gone && !outdated) continue
            rmSync(absolute)
            removed.push(`${CHECK_FOLDER}/${step.name}/${file}`)
        }
    }
    return removed
}


/** The CI workflow whose green runs prove the committed records (the nightly full run without cache). */
export const VERIFY_WORKFLOW = "cache-verify.yml"

/** One finished or running run of the verify workflow, as `gh run list --json` prints it. */
export interface VerifyRun {
    readonly databaseId: number
    readonly status: string
    readonly conclusion: string
    readonly headSha: string
    readonly headBranch: string
    readonly url: string
    readonly createdAt: string
}

/** The artifact the nightly uploads (always, red or green) and the file inside it: what its `check --release --fresh --verdict` wrote. */
export const VERDICT_ARTIFACT = "cache-verify-verdict"
export const VERDICT_FILE = "verify-verdict.json"
/** The version of the verdict file; another one is unreadable, so it distrusts every record. */
export const VERDICT_SCHEMA = "starci/check-verdict"

/** One cached step of one node, as the verdict names it: `dir` is the node folder, `step` the folder of `CACHED_STEPS`. */
export interface StepRef {
    readonly dir: string
    readonly step: string
}

/**
 * What a fresh full gate found, in the one shape the release check reads back from the nightly: the sha it ran on, how many committed records its
 * run contradicted or found malformed (`forged`: HARNESS_CHECK_CACHE_FORGED findings), the cached steps that did not verify: ran red, or were skipped
 * behind a red install or build and so never ran, and how many cached steps it reused instead of running (`reused`: 0 for the nightly's `--fresh` run;
 * absent in a verdict written before the count existed). A cached step in neither list, and not reused, ran green.
 */
export interface Verdict {
    readonly schema: typeof VERDICT_SCHEMA
    readonly head: string
    readonly forged: number
    readonly unverified: readonly StepRef[]
    readonly reused?: number
}

/** The verdict of one gate: its cached steps that were neither green nor reused, and the forged findings it carries. Pure. */
export const verdictOf = (steps: readonly { readonly kind: string; readonly dir: string; readonly args?: readonly string[] | undefined; readonly ok: boolean | "skipped" | "reused" }[], forged: number, head: string): Verdict => ({
    schema: VERDICT_SCHEMA,
    head,
    forged,
    unverified: steps.flatMap((step) => (step.ok === false || step.ok === "skipped" ? (recordOf(step) ?? []) : [])),
    reused: steps.filter((step) => recordOf(step) !== undefined && step.ok === "reused").length,
})

/** The verdict a file holds, or undefined when it is not JSON, not this schema, not for `head`, or not exactly this shape. Pure. */
export const parseVerdict = (text: string, head: string): Verdict | undefined => {
    let value: unknown
    try {
        value = JSON.parse(text)
    } catch {
        return undefined
    }
    if (typeof value !== "object" || value === null) return undefined
    const found = value as Record<string, unknown>
    if (found.schema !== VERDICT_SCHEMA || found.head !== head || !Number.isInteger(found.forged) || (found.forged as number) < 0 || !Array.isArray(found.unverified)) return undefined
    const unverified: StepRef[] = []
    for (const entry of found.unverified as unknown[]) {
        const ref = entry as Record<string, unknown> | null
        if (typeof ref !== "object" || ref === null || typeof ref.dir !== "string" || typeof ref.step !== "string") return undefined
        unverified.push({ dir: ref.dir, step: ref.step })
    }
    const reused = Number.isInteger(found.reused) && (found.reused as number) >= 0 ? { reused: found.reused as number } : {}
    return { schema: VERDICT_SCHEMA, head, forged: found.forged as number, unverified, ...reused }
}

/** What the full gate trusts of the committed records: nothing, everything, or everything but the steps `distrusted` names. */
export interface Trust {
    readonly trusted: boolean
    readonly reason: string
    readonly distrusted: (dir: string, step: string) => boolean
}

const trustAll = (reason: string): Trust => ({ trusted: true, reason, distrusted: () => false })
const trustNone = (reason: string): Trust => ({ trusted: false, reason, distrusted: () => true })

/**
 * Whether the full gate may trust the committed records: the newest finished verify run of the default branch or of `head` decides; green, or none yet,
 * trusts; red does not (`red` is that run, whose verdict `trustOf` may still read), and neither does a list that cannot be read. A cancelled or skipped
 * run is no verdict. Pure.
 */
export const verifyTrust = (runs: readonly VerifyRun[] | undefined, head: string, defaultBranch = "main"): { readonly trusted: boolean; readonly reason: string; readonly red?: VerifyRun } => {
    if (runs === undefined) return { trusted: false, reason: `the ${VERIFY_WORKFLOW} runs cannot be read (gh): nothing proves the committed records, so every step runs` }
    const finished = runs
        .filter((run) => run.status === "completed" && (run.conclusion === "success" || run.conclusion === "failure"))
        .filter((run) => run.headBranch === defaultBranch || run.headSha === head)
        .toSorted((left, right) => right.createdAt.localeCompare(left.createdAt))
    const newest = finished[0]
    if (newest === undefined) return { trusted: true, reason: `no finished ${VERIFY_WORKFLOW} run yet: the records are trusted` }
    if (newest.conclusion === "success") return { trusted: true, reason: `the newest ${VERIFY_WORKFLOW} run is green (${newest.url})` }
    return { trusted: false, reason: `the newest ${VERIFY_WORKFLOW} run is red (${newest.url}): the committed records are not trusted, so every step runs`, red: newest }
}

/**
 * The trust of the full gate over a verify run list. A green or absent verify trusts every record; an unreadable list trusts none. A red verify trusts
 * every record but the steps that did not verify (ran red, or were skipped behind a red install or build of a package they need, so the steps that depend on a
 * failed step are named by the verdict itself: a green record stands on no other step's verdict, its key holds its whole closure), and only when its verdict (`verdict` reads the file the run uploaded) is readable,
 * is for the sha the run ran on, found no forged or contradicted record, and names at least one step that did not verify. A red verify whose verdict names
 * no step, found nothing forged and says it reused nothing (`reused: 0`) ran every cached step green: it is red for a check no record stands for (a light
 * gate such as the catalog check or the secret scan, which the full gate runs fresh anyway), so every record is trusted. A red verify with no readable verdict, a
 * forged record, or no step to blame and no proof that every step ran trusts nothing: that is the security case, and a record whose replay disagreed may
 * be anywhere. Never throws.
 */
export const trustOf = async (runs: readonly VerifyRun[] | undefined, head: string, verdict: (run: VerifyRun) => Promise<string | undefined>): Promise<Trust> => {
    const decided = verifyTrust(runs, head)
    if (decided.red === undefined) return decided.trusted ? trustAll(decided.reason) : trustNone(decided.reason)
    const run = decided.red
    let text: string | undefined
    try {
        text = await verdict(run)
    } catch {
        text = undefined
    }
    const found = text === undefined ? undefined : parseVerdict(text, run.headSha)
    const red = `the newest ${VERIFY_WORKFLOW} run is red (${run.url})`
    if (found === undefined) return trustNone(`${red} and its verdict (${VERDICT_ARTIFACT}) is missing or unreadable: the committed records are not trusted, so every step runs`)
    if (found.forged > 0) return trustNone(`${red} because it found ${String(found.forged)} forged or contradicted record(s): nothing is trusted, so every step runs`)
    if (found.unverified.length === 0 && found.reused === 0) return trustAll(`${red} for a check no record stands for: its verdict shows every cached step ran green and no record forged, so every record is trusted`)
    if (found.unverified.length === 0) return trustNone(`${red} for no step its verdict names, and it does not show that every cached step ran: the committed records are not trusted, so every step runs`)
    const named = new Set(found.unverified.map((ref) => `${ref.step}\0${ref.dir}`))
    const blamed = found.unverified.map((ref) => `${ref.dir} ${ref.step}`)
    const shown = blamed.length > 6 ? `${blamed.slice(0, 6).join(", ")} and ${String(blamed.length - 6)} more` : blamed.join(", ")
    return { trusted: true, reason: `${red} only because ${String(blamed.length)} step(s) did not verify (${shown}): those steps run, every other record is trusted`, distrusted: (dir, step) => named.has(`${step}\0${dir}`) }
}

/** The verify runs GitHub holds, or undefined when gh cannot list them. */
export const listVerifyRuns = async (root: string): Promise<VerifyRun[] | undefined> => {
    try {
        const listed = await captureTool("gh", ["run", "list", "--workflow", VERIFY_WORKFLOW, "--limit", "30", "--json", "databaseId,status,conclusion,headSha,headBranch,url,createdAt"], root, { timeoutMs: 60_000 })
        if (listed.exitCode !== 0) return undefined
        return JSON.parse(listed.stdout) as VerifyRun[]
    } catch {
        return undefined
    }
}

/** The text of the verdict file a verify run uploaded, or undefined when the run holds none (expired, never uploaded) or gh cannot fetch it. */
export const readRunVerdict = async (root: string, run: VerifyRun): Promise<string | undefined> => {
    const folder = mkdtempSync(join(tmpdir(), "starci-verify-verdict-"))
    try {
        const fetched = await captureTool("gh", ["run", "download", String(run.databaseId), "--name", VERDICT_ARTIFACT, "--dir", folder], root, { timeoutMs: 120_000 })
        const file = join(folder, VERDICT_FILE)
        return fetched.exitCode === 0 && existsSync(file) ? readFileSync(file, "utf8") : undefined
    } catch {
        return undefined
    } finally {
        rmSync(folder, { recursive: true, force: true })
    }
}

/** The cached steps of CI's `package (...)` job, by the npm scripts of the package: those the harness gate has for it. Pure. */
export const ciPackageSteps = (scripts: Readonly<Record<string, string>>): CacheStep[] => [
    ...(scripts.build === undefined ? [] : (["build", "declarations"] as const)),
    ...(scripts.typecheck === undefined ? [] : (["types"] as const)),
    ...(scripts.lint === undefined ? [] : (["lint"] as const)),
    ...(scripts.test === undefined ? [] : (["test"] as const)),
]

/**
 * What the package job runs besides its build, which it always makes and looks through for a declaration nobody can read: `steps` its typecheck and its lint, each unless a record proves it,
 * and `test` the command of its specs, empty when a record proves them all. Pure.
 */
export const packageJob = (scripts: Readonly<Record<string, string>>, proven: readonly CacheStep[], specs: string): { steps: string; test: string } => {
    const split = splitTest(scripts)
    const skipTest = split !== undefined && scripts.pretest === undefined && scripts.posttest === undefined
        && (split.rest === "" || proven.includes("test"))
    const steps = ciPackageSteps(scripts).filter((step) => step === "declarations" || ((step === "types" || step === "lint") && !proven.includes(step)))
    return { steps: steps.join(" "), test: skipTest ? "" : specs }
}

/** The cached steps of the harness job. */
const CI_HARNESS_STEPS: readonly CacheStep[] = ["build", "types", "lint", "test"]

/** What CI may reuse: the packages of the plan, and the CLI's job, whose every step has a green record at the trusted base; and the forged records of the commit. */
export interface CiReuse {
    readonly steps: Readonly<Record<string, readonly CacheStep[]>>
    /** The spec files that must run, by package, where the records prove the others of its test step. */
    readonly moved: Readonly<Record<string, readonly string[]>>
    readonly reused: readonly string[]
    readonly harness: boolean
    readonly forged: readonly CacheFinding[]
}

/**
 * The reuse of CI's plan job (contexts/work/lane.md). Only the records of the trusted `base` are trusted (the commit's own records
 * are a claim CI has not judged): each step whose green record still stands can be reused. The commit's own records are read only to be checked: an edited or malformed one is FORGED, an error that fails the plan.
 * Where a record rests on the built files of a sibling whose build has moved, only a build of this commit can say whether they moved: `prepare` makes it (once, here, instead of a job for
 * every dependant) and answers whether it could; without it, or after a red one, the dependant is not reused.
 */
export const ciReuse = async (root: string, base: string, graph: readonly GraphNode[], packages: readonly string[], scriptsOf: (dir: string) => Readonly<Record<string, string>>, prepare?: (dir: string) => Promise<boolean>): Promise<CiReuse> => {
    const p = await loadPrimitives()
    const [judge] = await openJudges(root, graph, [bookOf(await readRevFiles(root, base), p)], prepare !== undefined)
    const prepared = new Map<string, boolean>()
    const built = async (node: string): Promise<boolean> => {
        const known = prepared.get(node)
        if (known !== undefined) return known
        const ok = (await prepare?.(node)) === true
        prepared.set(node, ok)
        if (ok) judge?.built(node)
        return ok
    }
    const moved: Record<string, readonly string[]> = {}
    const stands = async (dir: string, step: CacheStep): Promise<boolean> => {
        const asked = { dir, step, specs: step === "test" ? specsOf(dir, scriptsOf(dir), judge?.tree ?? { ids: new Map() }) : undefined }
        for (let answer = judge?.answer(asked); answer !== undefined; answer = judge?.answer(asked)) {
            if (answer.state === "moved" && step === "test" && !answer.units.includes("")) moved[dir] = answer.units
            if (answer.state !== "ask") return answer.state === "stands"
            // A package whose own build must be made to judge it has moved: its job makes it. Only the spec files, which are judged one by one, are worth making it here.
            const missing = answer.nodes.filter((node) => prepared.get(node) !== true)
            if (missing.length === 0 || (missing.includes(dir) && !Array.isArray(asked.specs))) return false
            for (const node of missing) if (!(await built(node))) return false
        }
        return false
    }
    const steps: Record<string, CacheStep[]> = {}
    const stand = async (dir: string, required: readonly CacheStep[]): Promise<boolean> => {
        const green: CacheStep[] = []
        await inOrder(required, async (step) => {
            if (await stands(dir, step)) green.push(step)
        })
        steps[dir] = green
        return required.length > 0 && green.length === required.length
    }
    const reused: string[] = []
    await inOrder(packages, async (dir) => {
        const scripts = scriptsOf(dir)
        const all = await stand(dir, ciPackageSteps(scripts))
        if (all && scripts.pretest === undefined && scripts.posttest === undefined) reused.push(dir)
    })
    const harness = await stand("cli", CI_HARNESS_STEPS)
    return { reused, harness, steps, moved, forged: await treeFaults(root) }
}
