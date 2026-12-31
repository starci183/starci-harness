import { createHash, randomUUID } from "node:crypto"
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { basename, dirname, join, relative, resolve } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { isMap, parseDocument, stringify } from "yaml"
import { parentKey } from "../allocation.js"
import { captureGitSync } from "../git.js"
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
    const tool = kind === "eslint" && (label.startsWith("app check lint stylelint ") || label.startsWith("stylelint lane lock ")) ? "stylelint" : kind
    const variant = (suffix + name).slice(1)
    const path = [tool, scope, mode, ...(variant ? [variant] : [])]
    return { path, tool, scope, key: path.join(".") }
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
    /** The margin over the highest peak of its family in the same folder, while fewer than `peers` were measured there. */
    readonly factor: number
    /** How many measured commands of its family an estimate needs that rests on them alone. */
    readonly peers: number
    /** How many measured jobs of its kind on this host a figure of the kind needs (`kindFigure`). */
    readonly jobs: number
}

/** The least a cold estimate goes down to, in MiB: a measurement of a few MiB says little about the next command. */
const COLD_FLOOR_MB = 256

const JOB = /^([a-zA-Z]+)\.(.+)\.(cache|no-cache)(?:\.(?:(w\d+)\.?)?([a-f0-9]{12})?)?$/u

/** What 95 of 100 of `figures` stay under: all of fewer than twenty. */
const mostOf = (figures: readonly number[]): number => figures.toSorted((left, right) => left - right)[Math.ceil(figures.length * 0.95) - 1] ?? 0

/** The folder a scope lies in, undefined for one at the top of the project: `packages/a` and `packages/b` are siblings, `be` and `fe` are not. */
const parentOf = (scope: string): string | undefined => (scope.includes("/") ? scope.slice(0, scope.lastIndexOf("/")) : undefined)

/**
 * The first estimate of a command never measured, and whether any measurement stands behind it. Its own family is the evidence, never the kind alone: in one
 * folder a light check and the build that needs ten times its kind's cap are both a `build`. The nearest evidence speaks: the family in the same folder, in the
 * folders beside it, in any folder; what 95 of 100 of its commands stay under, once `peers` were measured. In the same folder fewer do too, at their highest
 * peak with the margin `factor`. None goes above the cold default, which stands without evidence, raised to the most any command of the kind took in this
 * folder (never the weight of a program of its `own`: what the app's build took says nothing of a chart lint beside it), and `evidence` is false. A warm
 * measurement is never evidence for a cold run, and the figure of a stopped smoke (`recordPartial`) is no evidence for another command: it is a lower bound,
 * so it may only raise the cold default.
 */
export const coldJudgement = (rows: readonly Record<string, unknown>[], wanted: { readonly tool: string; readonly scope: string; readonly mode: string; readonly pool: string; readonly family: string; readonly own?: boolean }, fallback: number, cold: ColdRules): { readonly mb: number; readonly evidence: boolean } => {
    const measured = rows.flatMap((row) => {
        const match = JOB.exec(String(row.job))
        if (match?.[1] !== wanted.tool || (match[4] ?? "") !== wanted.pool || (match[3] === "cache" && wanted.mode !== "cache")) return []
        const peak = Math.max(Number(row.mb), ...(JSON.parse(String(row.peaks)) as number[]))
        return [{ scope: match[2], near: match[2] === wanted.scope, family: row.family === wanted.family && !isPartial(row), peak }]
    })
    const known = wanted.own === true ? fallback : Math.max(fallback, ...measured.filter((row) => row.near).map((row) => row.peak))
    const judged = (mb: number): { readonly mb: number; readonly evidence: boolean } => ({ mb: Math.min(known, Math.max(COLD_FLOOR_MB, Math.ceil(mb))), evidence: true })
    const family = measured.filter((row) => row.family)
    const near = family.filter((row) => row.near).map((row) => row.peak)
    const beside = family.filter((row) => parentOf(wanted.scope) !== undefined && parentOf(row.scope ?? "") === parentOf(wanted.scope)).map((row) => row.peak)
    if (near.length > 0 && near.length < cold.peers) return judged(Math.max(...near) * cold.factor)
    for (const peaks of [near, beside, family.map((row) => row.peak)]) if (peaks.length >= cold.peers) return judged(mostOf(peaks))
    return { mb: known, evidence: false }
}

/**
 * The first figure of a command whose family nothing measured: what 95 of 100 jobs of its kind on this host stay under, each at its own figure, never more than
 * the cap. Undefined while fewer than `cold.jobs` were measured. Its heap limit stays the kind's cap, so a rare large one still runs, on more than it booked, and
 * its own reading speaks for it from then on. A warm run is no evidence for a cold one, nor is the figure of a stopped smoke.
 */
export const kindFigure = (rows: readonly Record<string, unknown>[], wanted: { readonly tool: string; readonly mode: string }, cap: number, cold: ColdRules): number | undefined => {
    const measured = rows.flatMap((row) => {
        const match = JOB.exec(String(row.job))
        return match?.[1] !== wanted.tool || (match[3] === "cache" && wanted.mode !== "cache") || isPartial(row) ? [] : [Number(row.mb)]
    })
    return measured.length < cold.jobs ? undefined : Math.min(cap, Math.max(COLD_FLOOR_MB, mostOf(measured)))
}

/** The first estimate of a command never measured (`coldJudgement`). */
export const coldEstimate = (rows: readonly Record<string, unknown>[], wanted: Parameters<typeof coldJudgement>[1], fallback: number, cold: ColdRules): number => coldJudgement(rows, wanted, fallback, cold).mb

/** The clients whose work runs in a daemon: what the client's own tree takes says nothing of it. */
const COMPOSE_UP = "docker-compose-up"
const DOCKER_BUILD = "docker-build"
const DAEMON_CLIENTS: ReadonlySet<string> = new Set(["docker", COMPOSE_UP, DOCKER_BUILD])

/** Whether the command only asks a daemon to work, so its own process tree is never its figure. */
export const asksDaemon = (program: string | undefined): boolean => program !== undefined && DAEMON_CLIENTS.has(program)

/** The node file @starci/hfs starts a program with that npm does not hold (cache/command-worker.mts): what follows it is the command. */
const COMMAND_WORKER = "command-worker.mjs"

/** The name `tools` of heavy.yaml and `heavyMemoryMiB` know a command by: its program, or what a docker client asks its daemon for. */
export const programOf = (argv: readonly string[]): string | undefined => {
    const program = argv[0] === undefined ? undefined : basename(argv[0]).replace(/\.exe$/iu, "")
    if (program === "node" && argv[1] !== undefined && basename(argv[1]) === COMMAND_WORKER) return programOf(argv.slice(2))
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

/** A budget as a declaration may hold it: whole MiB. */
const budgetOf = (value: unknown): number | undefined => (typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined)

/** The figure and its source of a client that asks a daemon: no reading of the client is ever it. */
const daemonFigure = (program: string | undefined, node: { get: (key: unknown) => unknown } | undefined, fallback: number, ofBuilds: () => number | undefined): Pick<Demand, "estimateMb" | "source"> => {
    // Its key is the program's own name, which a person can write: no reading of the client could ever fill it in.
    const mb = budgetOf(node?.get(program))
    if (mb !== undefined) return { estimateMb: mb, source: "declared" }
    // What a build takes inside the daemon stands beside the builds of others, so nobody can read it. An image runs the app's own build in it, and what the
    // app builds of this host take, cold, is known.
    const built = program === DOCKER_BUILD ? ofBuilds() : undefined
    return built === undefined ? { estimateMb: fallback, source: "cap" } : { estimateMb: built, source: "kind" }
}

/** The repository common directory is shared by its lanes. Each project, target, operation and pool has a separate window. Undefined outside a repository. */
export const demandFor = (wanted: Wanted, cold: ColdRules): Demand | undefined => {
    const { cwd, kind, label, fallback, workers, mode = "no-cache", program } = wanted
    const root = projectRoot(cwd)
    if (root === undefined) return undefined
    const file = declarationOf(root)
    const { key, path, tool, scope } = taskName(root, cwd, kind, label, mode, workers)
    const family = digest(familyOf(label.replaceAll(root, ".")))
    const daemon = asksDaemon(program)
    return withCore((db) => {
        const base = { project: projectIdFor(db, root), key, family, heapMb: 0 }
        const row = daemon && wanted.measuredOutside !== true ? undefined : db.prepare("SELECT mb, heap, partial FROM heavy_history WHERE project = ? AND job = ?").get(base.project, key)
        if (row) return { ...base, estimateMb: Number(row.mb), heapMb: Number(row.heap), source: isPartial(row) ? "partial" : "history" }
        const node = existsSync(file) ? declaration(file)?.node : undefined
        const ofKind = (of: string, as: string): number | undefined => kindFigure(db.prepare("SELECT job, mb, partial FROM heavy_history WHERE job LIKE ?").all(`${of}.%`), { tool: of, mode: as }, fallback, cold)
        if (daemon) return { ...base, ...daemonFigure(program, node, fallback, () => ofKind("appBuild", "no-cache")) }
        const declared = budgetOf(node?.getIn(path)) ?? budgetOf(node?.getIn([...path, PLAIN]))
        if (declared !== undefined) return { ...base, estimateMb: declared, source: "declared" }
        const judged = coldJudgement(db.prepare("SELECT job, peaks, mb, family, partial FROM heavy_history WHERE project = ?").all(base.project), { tool, scope, mode, pool: workers === undefined ? "" : "w" + String(workers), family, own: wanted.own === true }, fallback, cold)
        if (judged.evidence) return { ...base, estimateMb: judged.mb, source: "family" }
        // A test run is planned from its workers and a program of its own from `tools`: what others of the kind take says nothing better.
        const host = kind === "test" || wanted.own === true ? undefined : ofKind(tool, mode)
        return host === undefined ? { ...base, estimateMb: judged.mb, source: "cap" } : { ...base, estimateMb: host, source: "kind" }
    })
}

/** Called inside the same immediate transaction as the memory sample. */
export const recordDemand = (db: DatabaseSync, demand: Demand, observation: Observation, factor: number, window: number): number | undefined => {
    const { project, key, family } = demand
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
 * Records the figure of a smoke stopped part way (smoke.ts), or of a run read too seldom: its peak so far with the smoke's margin, or of one that ended before
 * anything read it: what a short run is given, `mb`. Marked partial, it is the
 * command's first estimate only: no sample of the average (its window stays empty, so the first complete run replaces it, `recordDemand`), no evidence for
 * another command (`coldJudgement`) and never published as a budget (`syncBudgets`). Over a row that exists it may raise the estimate, never lower it.
 * Called inside the same immediate transaction as the memory sample; returns the estimate the row holds now.
 */
export const recordPartial = (db: DatabaseSync, demand: Demand, mb: number): number => {
    const { project, key, family } = demand
    const row = db.prepare("SELECT mb FROM heavy_history WHERE project = ? AND job = ?").get(project, key)
    if (row !== undefined) {
        const kept = Math.max(Number(row.mb), mb)
        db.prepare("UPDATE heavy_history SET mb = ? WHERE project = ? AND job = ?").run(kept, project, key)
        return kept
    }
    db.prepare("INSERT INTO heavy_history (project, job, peaks, mb, heap, family, partial) VALUES (?, ?, '[]', ?, 0, ?, 1)").run(project, key, mb, family)
    return mb
}

/** The name of the figure of the command itself where others of its tool, folder and mode are named beside it: one place holds a number or names, not both. */
const PLAIN = "plain"

/** The budgets as they are to be written, undefined when nothing changes, and the entries that have no place in them. */
export interface Budgets {
    readonly block: string | undefined
    readonly skipped: readonly string[]
}

/** The place of a measured command in the mapping, and the name of its variant; undefined for a row that is no budget. */
const placeOf = (row: { job?: unknown; mb?: unknown }): { readonly place: readonly string[]; readonly variant: string | undefined } | undefined => {
    const [, tool, scope, mode, variant] = /^([a-zA-Z]+)\.(.+)\.(cache|no-cache)(?:\.([a-z0-9.]+))?$/u.exec(String(row.job)) ?? []
    if (budgetOf(row.mb) === undefined || !tool || !scope || !mode) return undefined
    return { place: [field, tool, scope, mode], variant }
}

/** Where the number of a command is written: its place, or a name in it once its variants are named there. A number that stands at the place gets a name first. */
const pathOf = (doc: ReturnType<typeof parseDocument>, place: readonly string[], variant: string | undefined): readonly string[] => {
    const there: unknown = doc.getIn(place, true)
    if (variant === undefined || variant === "") return isMap(there) ? [...place, PLAIN] : place
    const plain: unknown = doc.getIn(place)
    if (there !== undefined && !isMap(there)) doc.setIn(place, doc.createNode({ [PLAIN]: plain }))
    return [...place, variant]
}

/**
 * Whether a measured figure left the written one behind: by more than the margin every figure already carries over its peaks (`safetyFactor`), either way.
 * A figure that wobbles within it says nothing new, and a check of an unchanged tree rewrites nothing.
 */
const moved = (written: unknown, measured: number, margin: number): boolean => {
    const held = budgetOf(written)
    return held === undefined || measured > held * margin || measured * margin < held
}

/** Updates only the budget mapping, entry by entry: one that finds no place is named and costs no other its own. */
export const memoryBlock = (doc: ReturnType<typeof parseDocument>, learned: readonly { job?: unknown; mb?: unknown }[], margin: number): Budgets => {
    let changed = false
    const skipped: string[] = []
    for (const row of learned) {
        const at = placeOf(row)
        if (at === undefined) continue
        const { place, variant } = at
        const above: unknown[] = [doc.getIn(place.slice(0, 2), true), doc.getIn(place.slice(0, 3), true)]
        if (above.some((node) => node !== undefined && !isMap(node))) {
            skipped.push(String(row.job))
            continue
        }
        const path = pathOf(doc, place, variant)
        if (moved(doc.getIn(path), Number(row.mb), margin)) {
            doc.setIn(path, row.mb)
            changed = true
        }
    }
    const mapping: unknown = doc.get(field, true)
    return { block: changed ? stringify({ [field]: mapping }, { lineWidth: 0 }) : undefined, skipped }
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

/** Publish learned budgets only before an editable local check reads the tree, so it judges the declaration it leaves, and never from inside another run. Never rewrite other stack declarations. */
export const syncBudgets = (cwd: string, margin: number): void => {
    const root = process.env[parentKey] === undefined ? projectRoot(cwd) : undefined
    if (root === undefined) return
    const file = declarationOf(root)
    if (!existsSync(file) || !lstatSync(file).isFile() || lstatSync(dirname(file)).isSymbolicLink()) return
    const branch = captureGitSync(["branch", "--show-current"], dirname(file))
    if (branch.exitCode !== 0 || !/^(?:lane|codex)\//u.test(branch.stdout)) return
    withCore((db) => {
        const source = declaration(file)
        if (!source) return
        const { text, node, doc } = source
        const project = projectIdFor(db, root)
        // The figure of a stopped smoke is a first estimate of this host, never a budget other checkouts seed from.
        const learned = db.prepare("SELECT job, mb FROM heavy_history WHERE project = ? AND partial IS NOT 1 ORDER BY job").all(project)
        const { block, skipped } = memoryBlock(doc, learned, margin)
        if (skipped.length > 0) process.stderr.write(`starci: ${field} of ${file} holds a number where these measured commands need names, so their figures are not written: ${skipped.join(", ")}\n`)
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
        // It ended before anything read it, within the first whole interval: no peak at all, and without a figure it would book its kind's cap at every run. A run that
        // went on longer unread met a host that gives no reading, which says nothing of what it took.
        const unread = command && !observed.outside && !short && observed.success && sample.samples === 0 && sample.elapsedMs <= rules.sampleSeconds * 1000
        if (unread) return demand.source === "history" ? undefined : recordPartial(db, demand, Math.min(rules.shortRun.mb, sample.estimateMb))
        const success = observed.success && (observed.outside || short || sample.samples >= 3) && sample.scope !== "shared"
        const peakMb = short ? Math.max(sample.peakMb ?? 0, Math.min(rules.shortRun.mb, sample.estimateMb)) : sample.peakMb
        return recordDemand(db, demand, { success, oom: sample.oom, peakMb, heapMb: observed.heapMb }, rules.safetyFactor, rules.historySize)
    })()
    db.prepare("INSERT INTO host_events (at, kind, subject, data_json) VALUES (?, 'heavy-memory', ?, ?)").run(now(), sample.kind, JSON.stringify({ ...sample, ...(next === undefined ? {} : { nextMb: next }) }))
}

/** Recent local runs, newest first. */
export const memorySamples = (limit = 12): (MemorySample & { readonly at: string })[] =>
    withCore((db) => db.prepare("SELECT at, data_json FROM host_events WHERE kind = 'heavy-memory' ORDER BY rowid DESC LIMIT ?").all(limit).map((row) => ({ at: String(row.at), ...JSON.parse(String(row.data_json)) as MemorySample })))
