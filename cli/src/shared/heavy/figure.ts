import { createHash, randomUUID } from "node:crypto"
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, dirname, join, relative, resolve } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { isMap, parseDocument, stringify } from "yaml"
import { parentKey } from "../allocation.js"
import { captureGitSync } from "../git.js"
import { profileTable } from "../state/history.js"
import { now, projectIdFor } from "../state/ledger.js"
import { withCore } from "../state/store.js"
import type { HeavyRules } from "./rules.js"
import type { FigureSource } from "./types.js"
import type { Workload } from "./workload.js"

/**
 * The memory figure of a command, best evidence first: what it took before on this host (the average of its last peaks with a margin), what the app declares
 * (`heavyMemoryMiB` of application-stacks.yaml), what commands of its family took, else its kind's cap, which says that nothing measured it.
 */

/** One project-specific request and its current memory bounds. */
export interface Demand {
    readonly project: string
    readonly key: string
    readonly estimateMb: number
    readonly source: FigureSource
    readonly heapMb: number
    /** The hash of the command's family (`familyOf`), kept with its measurements so a new command of the family can be estimated from them. */
    readonly family: string
}

interface Observation {
    readonly peakMb: number | null
    readonly success: boolean
    readonly oom: boolean
    readonly heapMb: number
}

/** Keep only comparable completed measurements. A failed allocation gives a lower bound, not a sample. */
export const nextDemand = (previous: readonly number[], current: number, observation: Observation, factor: number, window: number): { peaks: number[]; mb: number } | undefined => {
    const { peakMb, success, oom } = observation
    if (oom) return { peaks: [], mb: Math.ceil(factor * Math.max(current, peakMb ?? 0, observation.heapMb)) }
    if (!success || peakMb === null || !Number.isSafeInteger(peakMb) || peakMb <= 0) return undefined
    const peaks = [...previous, peakMb].slice(-window)
    return { peaks, mb: Math.ceil(peaks.reduce((sum, peak) => sum + peak, 0) * factor / peaks.length) }
}

const ensure = (db: DatabaseSync): void => {
    db.exec(profileTable)
    const columns = db.prepare("PRAGMA table_info(heavy_history)").all().map((column) => column.name)
    if (!columns.includes("family")) db.exec("ALTER TABLE heavy_history ADD COLUMN family TEXT")
    // 1 on the figure of a smoke stopped part way (`recordPartial`): a first estimate only, never a sample; a copy that knows no column writes null.
    if (!columns.includes("partial")) db.exec("ALTER TABLE heavy_history ADD COLUMN partial INTEGER")
}

/** Whether a heavy_history row holds the figure of a stopped smoke (`recordPartial`) and no complete reading. */
const isPartial = (row: { readonly partial?: unknown }): boolean => Number(row.partial) === 1

const field = "heavyMemoryMiB"
const declaration = (file: string) => {
    const text = readFileSync(file, "utf8")
    const doc = parseDocument(text)
    if (doc.errors.length || doc.get("schema") !== "starci/application-stacks") return undefined
    const node = doc.get(field, true)
    if (node !== undefined && !isMap(node)) return undefined
    return { text, node, doc }
}

type Mode = "cache" | "no-cache" | "unknown"
const taskName = (root: string, cwd: string, kind: string, label: string, mode: Mode, workers?: number) => {
    const scope = relative(root, cwd).replaceAll("\\", "/") || "root"
    const suffix = workers === undefined ? "" : ".w" + String(workers)
    // Keep command arguments and paths out of the tracked declaration.
    const name = label === "app check" || ["eslint", "gate", "batch", "land"].includes(kind) ? "" : "." + createHash("sha256").update(label.replaceAll(root, ".")).digest("hex").slice(0, 12)
    // HFS shares the ESLint heap cap with Stylelint. Samples follow the tool, independent of the chunk number.
    const tool = kind === "eslint" && (label.startsWith("app check lint stylelint ") || label.startsWith("stylelint slot run ")) ? "stylelint" : kind
    const variant = (suffix + name).slice(1)
    const path = [tool, scope, mode, ...(variant ? [variant] : [])]
    return { path, tool, scope, key: path.join("."), legacy: tool + "." + scope + suffix + name }
}

const digest = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 12)

/**
 * The words of a label that name the command and its subcommands, up to its first operand (a path, a package, an option, a word with a digit):
 * `npm run build @starci/hfs` and `npm run build packages/grammar` are one family, `npm pack` is another.
 */
export const familyOf = (label: string): string => {
    const words = label.trim().split(/\s+/u)
    const end = words.findIndex((word, at) => at > 0 && (word.startsWith("-") || /[/\\@=\d]/u.test(word)))
    return words.slice(0, end < 0 ? words.length : end).slice(0, 6).join(" ")
}

/** How a command with no measurement of its own is estimated (`cold` of .config/heavy.yaml). */
export interface ColdRules {
    /** The margin over the highest measured peak of the commands it is estimated from. */
    readonly factor: number
    /** How many measured commands of its family in other folders an estimate needs. */
    readonly peers: number
}

/** The least a cold estimate goes down to, in MiB: a measurement of a few MiB says little about the next command. */
const COLD_FLOOR_MB = 256

const JOB = /^([a-zA-Z]+)\.(.+)\.(cache|no-cache)(?:\.(?:(w\d+)\.?)?([a-f0-9]{12})?)?$/u

/**
 * The first estimate of a command never measured, and whether any measurement stands behind it. Its own family is the evidence, never the kind alone: in one
 * folder a light check and the build that needs ten times its kind's cap are both a `build`. The same family measured in the same folder gives its highest
 * peak with the margin; the same family measured in `peers` other folders does too, but never above the cold default. Without either the cold default
 * stands, raised to the most any command of the kind took in this folder (never the weight of a program of its `own`: what the app's build took says nothing of a
 * chart lint beside it), and `evidence` is false. A warm measurement is never evidence for a cold run, and
 * the figure of a stopped smoke (`recordPartial`) is no evidence for another command: it is a lower bound, so it may only raise the cold default.
 */
export const coldJudgement = (rows: readonly Record<string, unknown>[], wanted: { readonly tool: string; readonly scope: string; readonly mode: string; readonly pool: string; readonly family: string; readonly own?: boolean }, fallback: number, cold: ColdRules): { readonly mb: number; readonly evidence: boolean } => {
    const measured = rows.flatMap((row) => {
        const match = JOB.exec(String(row.job))
        if (match?.[1] !== wanted.tool || (match[4] ?? "") !== wanted.pool || (match[3] === "cache" && wanted.mode !== "cache")) return []
        const peak = Math.max(Number(row.mb), ...(JSON.parse(String(row.peaks)) as number[]))
        return [{ near: match[2] === wanted.scope, family: row.family === wanted.family && !isPartial(row), peak }]
    })
    const most = (list: readonly { readonly peak: number }[]): number => Math.max(0, ...list.map((row) => row.peak))
    const near = most(measured.filter((row) => row.near && row.family))
    const known = wanted.own === true ? fallback : Math.max(fallback, most(measured.filter((row) => row.near)))
    if (near > 0) return { mb: Math.min(known, Math.max(COLD_FLOOR_MB, Math.ceil(near * cold.factor))), evidence: true }
    const family = measured.filter((row) => row.family)
    if (family.length >= cold.peers) return { mb: Math.min(known, Math.max(COLD_FLOOR_MB, Math.ceil(most(family) * cold.factor))), evidence: true }
    return { mb: known, evidence: false }
}

/** The first estimate of a command never measured (`coldJudgement`). */
export const coldEstimate = (rows: readonly Record<string, unknown>[], wanted: Parameters<typeof coldJudgement>[1], fallback: number, cold: ColdRules): number => coldJudgement(rows, wanted, fallback, cold).mb

/** The clients whose work runs in a daemon: what the client's own tree takes says nothing of it. */
const COMPOSE_UP = "docker-compose-up"
const DOCKER_BUILD = "docker-build"
const DAEMON_CLIENTS: ReadonlySet<string> = new Set(["docker", COMPOSE_UP, DOCKER_BUILD])

/** Whether the command only asks a daemon to work, so its own process tree is never its figure. */
export const asksDaemon = (program: string | undefined): boolean => program !== undefined && DAEMON_CLIENTS.has(program)

/** The name `tools` of heavy.yaml and `heavyMemoryMiB` know a command by: its program, or what a docker client asks its daemon for. */
export const programOf = (argv: readonly string[]): string | undefined => {
    const program = argv[0] === undefined ? undefined : basename(argv[0]).replace(/\.exe$/iu, "")
    if (program !== "docker") return program
    if (argv[1] === "compose" && argv.includes("up")) return COMPOSE_UP
    return argv[1] === "build" || (["buildx", "compose"].includes(argv[1] ?? "") && argv.includes("build")) ? DOCKER_BUILD : program
}

/** What a figure is asked for. */
export interface Wanted {
    readonly cwd: string
    readonly kind: string
    readonly label: string
    /** The weight nothing measured: the kind's cap, or the tool's own. */
    readonly fallback: number
    readonly workers?: number | undefined
    readonly mode?: Mode | undefined
    readonly program?: string | undefined
    /** `fallback` is the weight of its own program (`tools`), not its kind's cap. */
    readonly own?: boolean | undefined
    /** It is measured from outside its client (`containerPeakMb`), so a reading of it counts although it asks a daemon. */
    readonly measuredOutside?: boolean | undefined
}

/** The repository common directory is shared by its lanes. Each project, target, operation and pool has a separate window. Undefined outside a repository. */
export const demandFor = (wanted: Wanted, cold: ColdRules): Demand | undefined => {
    const { cwd, kind, label, fallback, workers, mode = "no-cache", program } = wanted
    const root = projectRoot(cwd)
    if (root === undefined) return undefined
    const file = declarationOf(root)
    const { key, path, legacy, tool, scope } = taskName(root, cwd, kind, label, mode, workers)
    const family = digest(familyOf(label.replaceAll(root, ".")))
    const daemon = asksDaemon(program)
    return withCore((db) => {
        const base = { project: projectIdFor(db, root), key, family, heapMb: 0 }
        ensure(db)
        const row = daemon && wanted.measuredOutside !== true ? undefined : db.prepare("SELECT mb, heap, partial FROM heavy_history WHERE project = ? AND job = ?").get(base.project, key)
        if (row) return { ...base, estimateMb: Number(row.mb), heapMb: Number(row.heap), source: isPartial(row) ? "partial" : "history" }
        const node = existsSync(file) ? declaration(file)?.node : undefined
        const budget = (value: unknown): number | undefined => (typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined)
        if (daemon) {
            // Its key is the program's own name, which a person can write: no reading of the client could ever fill it in.
            const mb = budget(node?.get(program))
            return { ...base, estimateMb: mb ?? fallback, source: mb === undefined ? "cap" : "declared" }
        }
        const declared = budget(node?.getIn(path))
        if (declared !== undefined) return { ...base, estimateMb: declared, source: "declared" }
        // A flat budget has no evidence of which cache state produced it. Never let it lower a cold start.
        const flat = budget(node?.get(legacy))
        if (flat !== undefined) return { ...base, estimateMb: Math.max(flat, fallback), source: "declared" }
        const judged = coldJudgement(db.prepare("SELECT job, peaks, mb, family, partial FROM heavy_history WHERE project = ?").all(base.project), { tool, scope, mode, pool: workers === undefined ? "" : "w" + String(workers), family, own: wanted.own === true }, fallback, cold)
        return { ...base, estimateMb: judged.mb, source: judged.evidence ? "family" : "cap" }
    })
}

/** Called inside the same immediate transaction as the memory sample. */
export const recordDemand = (db: DatabaseSync, demand: Demand, observation: Observation, factor: number, window: number): number | undefined => {
    const { project, key, family } = demand
    ensure(db)
    const row = db.prepare("SELECT peaks, mb, heap, partial FROM heavy_history WHERE project = ? AND job = ?").get(project, key)
    // The figure of a stopped smoke is replaced by the first complete reading, never averaged with it.
    const previous = row && !isPartial(row) ? JSON.parse(String(row.peaks)) as number[] : []
    const next = nextDemand(previous, Number(row?.mb ?? demand.estimateMb), observation, factor, window)
    if (!next) return undefined
    const heap = Math.max(Number(row?.heap ?? 0), observation.oom ? Math.ceil(observation.heapMb * factor) : 0)
    db.prepare("INSERT OR REPLACE INTO heavy_history (project, job, peaks, mb, heap, family) VALUES (?, ?, ?, ?, ?, ?)").run(project, key, JSON.stringify(next.peaks), next.mb, heap, family)
    return next.mb
}

/**
 * Records the figure of a smoke stopped part way (smoke.ts), or of a run read too seldom: its peak so far with the smoke's margin, `mb`. Marked partial, it is the
 * command's first estimate only: no sample of the average (its window stays empty, so the first complete run replaces it, `recordDemand`), no evidence for
 * another command (`coldJudgement`) and never published as a budget (`syncBudgets`). Over a row that exists it may raise the estimate, never lower it.
 * Called inside the same immediate transaction as the memory sample; returns the estimate the row holds now.
 */
export const recordPartial = (db: DatabaseSync, demand: Demand, mb: number): number => {
    const { project, key, family } = demand
    ensure(db)
    const row = db.prepare("SELECT mb FROM heavy_history WHERE project = ? AND job = ?").get(project, key)
    if (row !== undefined) {
        const kept = Math.max(Number(row.mb), mb)
        db.prepare("UPDATE heavy_history SET mb = ? WHERE project = ? AND job = ?").run(kept, project, key)
        return kept
    }
    db.prepare("INSERT INTO heavy_history (project, job, peaks, mb, heap, family, partial) VALUES (?, ?, '[]', ?, 0, ?, 1)").run(project, key, mb, family)
    return mb
}

/** Update only the budget mapping. Commands predating cache attribution remain in the local ledger. */
export const memoryBlock = (doc: ReturnType<typeof parseDocument>, learned: readonly { job?: unknown; mb?: unknown }[]): string | undefined => {
    let changed = false
    for (const row of learned) {
        const match = /^([a-zA-Z]+)\.(.+)\.(cache|no-cache)(?:\.([a-z0-9.]+))?$/u.exec(String(row.job))
        if (!match || !Number.isSafeInteger(row.mb) || Number(row.mb) < 1) continue
        const [, tool, scope, mode, variant] = match
        if (!tool || !scope || !mode) continue
        const path = [field, tool, scope, mode, ...(variant ? [variant] : [])]
        const prior = [field, tool + "." + scope + (variant ? "." + variant : "")]
        for (let i = 1; i < path.length; i++) {
            const parent: unknown = doc.getIn(path.slice(0, i), true)
            if (parent !== undefined && !isMap(parent)) return undefined
        }
        if (doc.getIn(path) !== row.mb) {
            doc.setIn(path, row.mb)
            changed = true
        }
        if (mode === "no-cache" && doc.deleteIn(prior)) changed = true
    }
    if (!changed) return undefined
    const mapping: unknown = doc.get(field, true)
    return stringify({ [field]: mapping }, { lineWidth: 0 })
}

// During a release the CLI can still use an HFS that accepts only scalar budgets.
const supportsModes = (): boolean => {
    const root = dirname(createRequire(import.meta.url).resolve("@starci/hfs/package.json"))
    const schema = join(root, "runtime/modules/schemas/application-stacks.schema.yaml")
    if (!existsSync(schema)) return false
    const doc = parseDocument(readFileSync(schema, "utf8"))
    return !doc.errors.length && doc.hasIn(["properties", field, "additionalProperties", "oneOf", 1, "additionalProperties", "properties", "cache"])
}

/** The root of the project `cwd` lies in: the nearest folder with a repository or a stacks declaration; undefined outside one. */
const projectRoot = (cwd: string): string | undefined => {
    let root = resolve(cwd)
    while (!existsSync(join(root, ".git")) && !existsSync(declarationOf(root))) {
        if (dirname(root) === root) return undefined
        root = dirname(root)
    }
    return root
}

const declarationOf = (root: string): string => join(root, ".starcistacks", "application-stacks.yaml")

/** Publish learned budgets only at the end of an editable local check, and never from inside another run. Never rewrite other stack declarations. */
export const syncBudgets = (cwd: string): void => {
    const root = process.env[parentKey] === undefined ? projectRoot(cwd) : undefined
    if (root === undefined) return
    const file = declarationOf(root)
    if (!existsSync(file) || !lstatSync(file).isFile() || lstatSync(dirname(file)).isSymbolicLink() || !supportsModes()) return
    const branch = captureGitSync(["branch", "--show-current"], dirname(file))
    if (branch.exitCode !== 0 || !/^(?:lane|codex)\//u.test(branch.stdout)) return
    withCore((db) => {
        const source = declaration(file)
        if (!source) return
        const { text, node, doc } = source
        ensure(db)
        const project = projectIdFor(db, root)
        // The figure of a stopped smoke is a first estimate of this host, never a budget other checkouts seed from.
        const learned = db.prepare("SELECT job, mb FROM heavy_history WHERE project = ? AND partial IS NOT 1 ORDER BY job").all(project)
        const block = memoryBlock(doc, learned)
        if (!block) return
        const eol = text.includes("\r\n") ? "\r\n" : "\n"
        const start = node?.range ? text.lastIndexOf("\n" + field + ":", node.range[0]) + 1 : text.length
        if (node && (!node.range || !text.startsWith(field + ":", start))) return
        const prefix = text.slice(0, start)
        const next = prefix + (prefix.endsWith("\n") ? "" : eol) + block.replaceAll("\n", eol) + text.slice(node?.range?.[1] ?? text.length)
        if (next === text || parseDocument(next).errors.length) return
        const temp = file + "." + randomUUID() + ".tmp"
        try {
            writeFileSync(temp, next, { flag: "wx" })
            if (readFileSync(file, "utf8") === text) renameSync(temp, file)
        } finally {
            if (existsSync(temp)) unlinkSync(temp)
        }
    })
}

/** One local run as measured. Command arguments, environment and child output are never kept. */
export interface MemorySample {
    readonly runId: string
    readonly parentRunId?: string
    readonly projectId?: string
    readonly job?: string
    readonly kind: string
    readonly folder: string
    readonly cacheMode: Mode
    readonly inputs: Workload
    readonly workers: number | null
    readonly source: FigureSource
    readonly sourceEstimateMb?: number
    readonly estimateMb: number
    readonly reservedMb: number
    readonly peakMb: number | null
    readonly deltaMb: number | null
    readonly deltaPercent: number | null
    readonly elapsedMs: number
    readonly exitCode: number | null
    readonly failed: boolean
    readonly oom: boolean
    readonly samples: number
    readonly processesAtPeak: number
    readonly hostTreeMb: number | null
    readonly scope: "coordinator" | "nested" | "shared" | "command"
    readonly measurement: "root-rss" | "cgroup-peak" | "tree-rss" | "unmeasured" | "largest-node" | "jest-proxy"
    /** Set on a smoke: whether it ended by itself, or what stopped it. */
    readonly smoke?: "finished" | "time" | "commit"
    readonly nextMb?: number
}

/** What a run says about the figure of its command. */
export interface Observed {
    /** It ran to its own end with exit 0 (or, in-process, without an error). */
    readonly success: boolean
    readonly heapMb: number
    /** The MiB a stopped smoke leaves as the first figure. */
    readonly partialMb?: number | undefined
    /** The peak is of a tree that was sampled, or read from outside (a container): never of a client that only asks a daemon. */
    readonly measurable: boolean
    /** Read from outside, so no count of samples judges it. */
    readonly outside: boolean
}

/**
 * Keeps one run's reading: a `heavy-memory` event, and the next figure of its command. Called inside the transaction that ends the run's row, so a run has
 * ended and has been learned from, or neither.
 */
export const recordSample = (db: DatabaseSync, rules: HeavyRules, demand: Demand | undefined, sample: MemorySample, observed: Observed): void => {
    const next = ((): number | undefined => {
        if (demand === undefined || !observed.measurable) return undefined
        if (sample.smoke === "time" || sample.smoke === "commit") return observed.partialMb === undefined ? undefined : recordPartial(db, demand, observed.partialMb)
        // A command that ends before three samples has no true peak. Unrecorded it would keep its cold weight for good, so it is recorded as the most a run that short is given.
        const command = sample.scope === "command"
        const short = command && !observed.outside && sample.samples < 3 && sample.elapsedMs <= rules.shortRun.maxMs
        // A loaded host answers slowly, so a run of several seconds may be read once or twice. Its peak is then a lower bound, as a stopped smoke's is: with the
        // same margin it is the command's first figure until a run is read well, or the command would be smoked again every time.
        const sparse = command && !observed.outside && !short && observed.success && sample.peakMb !== null && sample.samples < 3
        if (sparse) return demand.source === "history" ? undefined : recordPartial(db, demand, Math.ceil(sample.peakMb * rules.smoke.margin))
        const success = observed.success && (observed.outside || short || sample.samples >= 3) && sample.scope !== "shared"
        const peakMb = short ? Math.max(sample.peakMb ?? 0, Math.min(rules.shortRun.mb, sample.estimateMb)) : sample.peakMb
        return recordDemand(db, demand, { success, oom: sample.oom, peakMb, heapMb: observed.heapMb }, rules.safetyFactor, rules.historySize)
    })()
    db.prepare("INSERT INTO host_events (at, kind, subject, data_json) VALUES (?, 'heavy-memory', ?, ?)").run(now(), sample.kind, JSON.stringify({ ...sample, ...(next === undefined ? {} : { nextMb: next }) }))
}

/** Recent local runs, newest first; rows older copies wrote may lack any field. */
export const memorySamples = (limit = 12): (Partial<MemorySample> & Pick<MemorySample, "kind" | "folder" | "estimateMb" | "reservedMb" | "peakMb" | "exitCode"> & { readonly at: string })[] =>
    withCore((db) => db.prepare("SELECT at, data_json FROM host_events WHERE kind = 'heavy-memory' ORDER BY rowid DESC LIMIT ?").all(limit).map((row) => ({ at: String(row.at), ...JSON.parse(String(row.data_json)) as MemorySample })))
