import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { captureGit } from "../../shared/git.js"
import { captureTool } from "../../shared/exec.js"
import type { GraphNode } from "./affected.js"

/**
 * The committed check cache of the harness repository itself (contexts/harness/check-cache.md), the harness counterpart of an app's
 * `.starcistacks/cache/` (contexts/project/check-cache.md). It keeps, per CI node (a package folder, `cli`, `app`) and per step the harness gate and CI's
 * package jobs run on it, the green verdict of the last real run under a content key, in `.cache/check/<step>/<node slug>.jsonl`. A gate or a CI plan reuses
 * a green record whose key the tree computes now; anything else runs and writes a new record. The record format, the canonical JSON Lines writer and the
 * hash combiner are `@starci/hfs`'s own (`cache/jsonl.mjs`, `cache/hash.mjs`), loaded from the installed package, so the two caches share one format.
 */

/** Where the harness's committed cache lives, repository-relative. */
export const CACHE_ROOT = ".cache"
/** The folder of the per-node step verdicts. */
export const CHECK_FOLDER = `${CACHE_ROOT}/check`
/** The version of the record format and key recipe: a record of another version never matches. */
export const CACHE_FORMAT = "harness-check@1"
/**
 * The version of the cached steps' commands (gate.ts `runStep`, ci.yml's package job). Bump it in the change that alters what a cached step runs or how its
 * verdict is read: every record then misses once and is rewritten by the next real run.
 */
export const STEPS_VERSION = "1"
/** An edited, malformed or contradicted record: an error finding wherever it is read. */
export const FORGED = "HARNESS_CHECK_CACHE_FORGED"

/** The gate step kinds that keep a verdict, and the folder each is kept under. `install` (preparation) and `check` (the repository-wide light gates) keep none. */
export const CACHED_STEPS = {
    build: "build",
    typecheck: "types",
    declarations: "declarations",
    bundles: "bundles",
    lint: "lint",
    test: "test",
} as const
export type CachedKind = keyof typeof CACHED_STEPS
export type CacheStep = (typeof CACHED_STEPS)[CachedKind]

/** Whether a gate step kind keeps a verdict. */
export const isCachedKind = (kind: string): kind is CachedKind => Object.hasOwn(CACHED_STEPS, kind)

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

/** What a key is made of, kept in the record so a reader can recompute the key and see an edit. */
export interface KeyParts {
    readonly format: string
    readonly steps: string
    readonly tool: string
    /** The digest of the tracked tree of the node and of every node in its closure. */
    readonly source: string
    /** The digest of the top-level trees the closure reads outside packages/. */
    readonly reads: string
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
        if (id !== undefined && keyed(path)) ids.set(path, id)
    }
    const status = await captureGit(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"], root)
    if (status.exitCode !== 0) throw new Error(`git status failed: ${status.stderr.trim()}`)
    const dirty: string[] = []
    for (const entry of status.stdout.split("\0")) {
        // `XY path`; the capture trims the output, so the first entry may have lost the space a clean index column starts with.
        const path = /^[ MADRCUT?!]{1,2} (.+)$/u.exec(entry)?.[1]
        if (path === undefined) continue
        if (!keyed(path)) continue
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

/** The Node and npm majors the steps run on: the tool part of every key (each tool a step runs is pinned by the node's own lockfile, inside its source). */
export const toolPart = (node: string = process.versions.node, npm: string | undefined = process.env.npm_config_user_agent?.match(/npm\/(\d+)/u)?.[1]): string => `node${node.split(".")[0] ?? node} npm${npm ?? "-"}`

/** The parts of the key of `dir`. Pure over its inputs. */
export const keyParts = (dir: string, graph: readonly GraphNode[], trees: ReadonlyMap<string, string>, tool: string, combine: Primitives["combineHashes"]): KeyParts => {
    const closure = closureOf(dir, graph)
    const byDir = new Map(graph.map((node) => [node.dir, node]))
    const source = combine(Object.fromEntries(closure.map((node) => [node, trees.get(node) ?? "absent"])))
    const reads = [...new Set(closure.flatMap((node) => byDir.get(node)?.reads ?? []))]
    return { format: CACHE_FORMAT, steps: STEPS_VERSION, tool, source, reads: combine(Object.fromEntries(reads.map((top) => [top, trees.get(top) ?? "absent"]))) }
}

/** The key of one node's step: its parts with the node and the step. Pure. */
export const keyOf = (parts: KeyParts, dir: string, step: string, combine: Primitives["combineHashes"]): string => combine({ ...parts, path: dir, step })

/** The green record of one step that ran green under `parts`. */
export const greenRecord = (dir: string, step: string, parts: KeyParts, combine: Primitives["combineHashes"]): HarnessRecord => ({
    path: dir,
    step,
    hash: keyOf(parts, dir, step, combine),
    findings: [],
    data: { parts: { ...parts }, verdict: "green" },
})

/** One error finding about the cache, in the shape the gate reports. */
export interface CacheFinding {
    readonly level: "error"
    readonly code: string
    readonly path: string
    readonly message: string
}

const isParts = (value: unknown): value is KeyParts => {
    if (typeof value !== "object" || value === null) return false
    const parts = value as Record<string, unknown>
    return ["format", "steps", "tool", "source", "reads"].every((name) => typeof parts[name] === "string") && Object.keys(parts).length === 5
}

/**
 * Why a record read from `file` cannot be trusted, or undefined when it holds: a record names the node and step its file names, carries no finding,
 * says green, and its hash is the key its own parts make; anything else was edited by hand (or written by something other than a gate). A record of
 * another format or steps version is no fault: it is simply never matched. Pure.
 */
export const recordFault = (record: HarnessRecord, file: string, combine: Primitives["combineHashes"]): string | undefined => {
    const [step = "", name = ""] = file.slice(CHECK_FOLDER.length + 1).split("/")
    if (record.step !== step || `${slugOf(record.path)}.jsonl` !== name) return `names ${record.path} ${record.step}, not the node and step of its file`
    const data = record.data as { readonly verdict?: unknown; readonly parts?: unknown } | undefined
    if (data?.verdict !== "green" || record.findings.length !== 0) return "is not a green verdict: only green records are written"
    if (!isParts(data.parts)) return "carries no key parts"
    if (keyOf(data.parts, record.path, record.step, combine) !== record.hash) return "has a hash its own parts do not make (edited by hand)"
    return undefined
}

/** The records of the cache, by `<step>\0<dir>`, and the faults of every record or line that cannot be trusted. */
export interface Book {
    readonly records: ReadonlyMap<string, readonly HarnessRecord[]>
    readonly forged: readonly CacheFinding[]
}

const bookKey = (step: string, dir: string): string => `${step}\0${dir}`

/** A book from the text of each record file, by repository path. */
export const bookOf = (files: ReadonlyMap<string, string>, p: Primitives): Book => {
    const records = new Map<string, HarnessRecord[]>()
    const forged: CacheFinding[] = []
    for (const [file, text] of [...files].toSorted(([left], [right]) => left.localeCompare(right))) {
        const parsed = p.parseRecords(text)
        if (parsed.invalid > 0) forged.push({ level: "error", code: FORGED, path: file, message: `${String(parsed.invalid)} line(s) of ${file} are not records` })
        for (const record of parsed.records) {
            const fault = recordFault(record, file, p.combineHashes)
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

/** Whether the book holds a trusted green record of `dir`'s `step` under `key`. */
export const hasGreen = (book: Book, step: string, dir: string, key: string): boolean => (book.records.get(bookKey(step, dir)) ?? []).some((record) => record.hash === key)

/** The keys of a tree: every node's parts, computed once. */
export interface TreeKeys {
    readonly parts: ReadonlyMap<string, KeyParts>
    readonly key: (dir: string, step: string) => string | undefined
}

/** Computes the key parts of every node of `graph` over the work tree of `root`. */
export const treeKeys = async (root: string, graph: readonly GraphNode[], tool: string = toolPart()): Promise<TreeKeys> => {
    const p = await loadPrimitives()
    const trees = treeDigests(await fileIds(root), p.combineHashes)
    const parts = new Map(graph.map((node) => [node.dir, keyParts(node.dir, graph, trees, tool, p.combineHashes)]))
    return {
        parts,
        key: (dir, step) => {
            const own = parts.get(dir)
            return own === undefined ? undefined : keyOf(own, dir, step, p.combineHashes)
        },
    }
}

/**
 * Writes the green record of each step that ran green, one file per node and step holding that one record (a union merge of two branches may leave
 * two lines in a file: the reader takes the one its key matches, and the next write leaves one), and removes the record a step contradicted (it ran red
 * under the key its record claims green). Given the `graph` of the tree it also prunes (`pruneRecords`): a file of a node that no longer exists or of a step
 * that is no longer cached, and a file whose records are all of another record format or steps version. Returns the files written or removed, repository-relative.
 */
export const writeRecords = async (root: string, green: readonly { readonly dir: string; readonly step: string; readonly parts: KeyParts }[], contradicted: readonly { readonly dir: string; readonly step: string }[] = [], graph?: readonly Pick<GraphNode, "dir">[]): Promise<string[]> => {
    const p = await loadPrimitives()
    const touched: string[] = []
    for (const { dir, step, parts } of green) {
        const file = recordFile(step, dir)
        const text = p.serializeRecords([greenRecord(dir, step, parts, p.combineHashes)])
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
    if (graph !== undefined) touched.push(...pruneRecords(root, new Set(graph.map((node) => slugOf(node.dir))), p))
    return touched
}

/**
 * Removes the record files nothing can match any more: the file of a node absent from the graph (its package was deleted or renamed), of a folder that is no
 * cached step, and a file whose every record carries the parts of another record format or steps version (a bump of CACHE_FORMAT or STEPS_VERSION: every
 * such record misses for good and the next real run writes its replacement). A file that does not parse, or holds a record of the current version, is left
 * alone: forged-record detection reads it, and a current record is the next run's reuse. Returns the files removed, repository-relative.
 */
export const pruneRecords = (root: string, liveSlugs: ReadonlySet<string>, p: Pick<Primitives, "parseRecords">): string[] => {
    const removed: string[] = []
    const folder = join(root, CHECK_FOLDER)
    if (!existsSync(folder)) return removed
    const steps = new Set<string>(Object.values(CACHED_STEPS))
    for (const step of readdirSync(folder, { withFileTypes: true })) {
        if (!step.isDirectory()) continue
        for (const file of readdirSync(join(folder, step.name))) {
            if (!file.endsWith(".jsonl")) continue
            const absolute = join(folder, step.name, file)
            const parsed = p.parseRecords(readFileSync(absolute, "utf8"))
            const gone = !steps.has(step.name) || !liveSlugs.has(file.slice(0, -".jsonl".length))
            const outdated = parsed.invalid === 0 && parsed.records.length > 0 && parsed.records.every((record) => !isCurrent(record))
            if (!gone && !outdated) continue
            rmSync(absolute)
            removed.push(`${CHECK_FOLDER}/${step.name}/${file}`)
        }
    }
    return removed
}

/** Whether a record's key parts name the record format and steps version this CLI writes. */
const isCurrent = (record: HarnessRecord): boolean => {
    const parts = (record.data as { readonly parts?: Partial<KeyParts> } | undefined)?.parts
    return parts?.format === CACHE_FORMAT && parts.steps === STEPS_VERSION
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
export const VERDICT_SCHEMA = "starci/check-verdict@1"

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
export const verdictOf = (steps: readonly { readonly kind: string; readonly dir: string; readonly ok: boolean | "skipped" | "reused" }[], forged: number, head: string): Verdict => ({
    schema: VERDICT_SCHEMA,
    head,
    forged,
    unverified: steps.flatMap((step) => (isCachedKind(step.kind) && (step.ok === false || step.ok === "skipped") ? [{ dir: step.dir, step: CACHED_STEPS[step.kind] }] : [])),
    reused: steps.filter((step) => isCachedKind(step.kind) && step.ok === "reused").length,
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
 * gate such as the anatomy or the secret scan, which the full gate runs fresh anyway), so every record is trusted. A red verify with no readable verdict, a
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

/** The cached steps CI's `package (...)` job runs on a package, by its npm scripts: its build and the declarations check, its `npm test`, its `bundles:check`. Pure. */
export const ciPackageSteps = (scripts: Readonly<Record<string, string>>): CacheStep[] => [
    ...(scripts.build === undefined ? [] : (["build", "declarations"] as const)),
    ...(scripts.test === undefined ? [] : (["test"] as const)),
    ...(scripts["bundles:check"] === undefined ? [] : (["bundles"] as const)),
]

/** What CI may reuse: per package of the plan, whether every step its job runs has a green record at the trusted base; and the forged records of the commit. */
export interface CiReuse {
    readonly reused: readonly string[]
    readonly forged: readonly CacheFinding[]
}

/**
 * The reuse of CI's plan job (contexts/harness/check-cache.md "GitHub CI"). Only the records of the trusted `base` are trusted (the commit's own records
 * are a claim CI has not judged): a package whose every job step has a green record there under the key this commit computes is reused, its job runs no
 * step. The commit's own records are read only to be checked: an edited or malformed one is FORGED, an error that fails the plan.
 */
export const ciReuse = async (root: string, base: string, graph: readonly GraphNode[], packages: readonly string[], scriptsOf: (dir: string) => Readonly<Record<string, string>>): Promise<CiReuse> => {
    const p = await loadPrimitives()
    const keys = await treeKeys(root, graph)
    const trusted = bookOf(await readRevFiles(root, base), p)
    const own = bookOf(readTreeFiles(root), p)
    const reused = packages.filter((dir) => {
        const steps = ciPackageSteps(scriptsOf(dir))
        return steps.length > 0 && steps.every((step) => {
            const key = keys.key(dir, step)
            return key !== undefined && hasGreen(trusted, step, dir, key)
        })
    })
    return { reused, forged: own.forged }
}
