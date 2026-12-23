import { createHash, randomUUID } from "node:crypto"
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, relative, resolve } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { isMap, parseDocument, stringify } from "yaml"
import { captureGitSync } from "../../shared/git.js"
import { projectIdFor } from "../../shared/state/ledger.js"
import { profileTable } from "../../shared/state/history.js"
import { withCore } from "../../shared/state/store.js"

/** One project-specific request and its current memory bounds. */
export interface Demand {
    readonly project: string
    readonly key: string
    readonly file: string
    readonly estimateMb: number
    readonly heapMb: number
    /** The hash of the command's family (`familyOf`), kept with its measurements so a new command of the family can be estimated from them. */
    readonly family?: string
    /**
     * Nothing measured it: no reading of its own, no declared or flat budget, and no family estimate (`coldJudgement` found no evidence). Such a command
     * may be probed (core/resources/heavy.ts `governed`): run at once for a short while to be measured.
     */
    readonly unmeasured?: boolean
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
    // 1 on the figure of a probe stopped part way (`recordPartial`): a first estimate only, never a sample; a copy that knows no column writes null.
    if (!columns.includes("partial")) db.exec("ALTER TABLE heavy_history ADD COLUMN partial INTEGER")
}

/** Whether a heavy_history row holds the figure of a stopped probe (`recordPartial`) and no complete reading. */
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

/** How a command with no measurement of its own is estimated (.config/formula/tasks.yaml). */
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
 * stands, raised to the most any command of the kind took in this folder, and `evidence` is false. A warm measurement is never evidence for a cold run, and
 * the figure of a stopped probe (`recordPartial`) is no evidence for another command: it is a lower bound, so it may only raise the cold default.
 */
export const coldJudgement = (rows: readonly Record<string, unknown>[], wanted: { readonly tool: string; readonly scope: string; readonly mode: string; readonly pool: string; readonly family: string }, fallback: number, cold: ColdRules): { readonly mb: number; readonly evidence: boolean } => {
    const measured = rows.flatMap((row) => {
        const match = JOB.exec(String(row.job))
        if (match?.[1] !== wanted.tool || (match[4] ?? "") !== wanted.pool || (match[3] === "cache" && wanted.mode !== "cache")) return []
        const peak = Math.max(Number(row.mb), ...(JSON.parse(String(row.peaks)) as number[]))
        return [{ near: match[2] === wanted.scope, family: row.family === wanted.family && !isPartial(row), peak }]
    })
    const most = (list: readonly { readonly peak: number }[]): number => Math.max(0, ...list.map((row) => row.peak))
    const near = most(measured.filter((row) => row.near && row.family))
    const known = Math.max(fallback, most(measured.filter((row) => row.near)))
    if (near > 0) return { mb: Math.min(known, Math.max(COLD_FLOOR_MB, Math.ceil(near * cold.factor))), evidence: true }
    const family = measured.filter((row) => row.family)
    if (family.length >= cold.peers) return { mb: Math.min(known, Math.max(COLD_FLOOR_MB, Math.ceil(most(family) * cold.factor))), evidence: true }
    return { mb: known, evidence: false }
}

/** The first estimate of a command never measured (`coldJudgement`). */
export const coldEstimate = (rows: readonly Record<string, unknown>[], wanted: Parameters<typeof coldJudgement>[1], fallback: number, cold: ColdRules): number => coldJudgement(rows, wanted, fallback, cold).mb

/** The repository common directory is shared by its lanes. Each project, target, operation and pool has a separate window. */
export const demandFor = (cwd: string, kind: string, label: string, fallback: number, workers?: number, mode: Mode = "no-cache", cold?: ColdRules): Demand | undefined => {
    let root = resolve(cwd)
    while (!existsSync(join(root, ".git")) && !existsSync(join(root, ".starcistacks", "application-stacks.yaml"))) {
        if (dirname(root) === root) return undefined
        root = dirname(root)
    }
    const file = join(root, ".starcistacks", "application-stacks.yaml")
    const { key, path, legacy, tool, scope } = taskName(root, cwd, kind, label, mode, workers)
    const family = digest(familyOf(label.replaceAll(root, ".")))
    return withCore((db) => {
        const project = projectIdFor(db, root)
        ensure(db)
        const row = db.prepare("SELECT mb, heap FROM heavy_history WHERE project = ? AND job = ?").get(project, key)
        if (row) return { project, file, key, family, estimateMb: Number(row.mb), heapMb: Number(row.heap) }
        const node = existsSync(file) ? declaration(file)?.node : undefined
        const declared: unknown = node?.getIn(path)
        const prior: unknown = node?.get(legacy)
        // A flat budget has no evidence of which cache state produced it. Never let it lower a cold start.
        const flat = typeof prior === "number" && Number.isSafeInteger(prior)
        const judged = flat ? { mb: Math.max(prior, fallback), evidence: true }
            : cold === undefined ? { mb: fallback, evidence: false }
                : coldJudgement(db.prepare("SELECT job, peaks, mb, family, partial FROM heavy_history WHERE project = ?").all(project), { tool, scope, mode, pool: workers === undefined ? "" : "w" + String(workers), family }, fallback, cold)
        const given = typeof declared === "number" && Number.isSafeInteger(declared) && declared > 0
        return { project, file, key, family, estimateMb: given ? declared : judged.mb, heapMb: 0, unmeasured: !given && !judged.evidence }
    })
}

/** Called inside the same immediate transaction as the memory sample. */
export const recordDemand = (db: DatabaseSync, demand: Demand, observation: Observation, factor: number, window: number): number | undefined => {
    const { project, key, family } = demand
    ensure(db)
    const row = db.prepare("SELECT peaks, mb, heap, partial FROM heavy_history WHERE project = ? AND job = ?").get(project, key)
    // The figure of a stopped probe is replaced by the first complete reading, never averaged with it.
    const previous = row && !isPartial(row) ? JSON.parse(String(row.peaks)) as number[] : []
    const next = nextDemand(previous, Number(row?.mb ?? demand.estimateMb), observation, factor, window)
    if (!next) return undefined
    const heap = Math.max(Number(row?.heap ?? 0), observation.oom ? Math.ceil(observation.heapMb * factor) : 0)
    db.prepare("INSERT OR REPLACE INTO heavy_history (project, job, peaks, mb, heap, family) VALUES (?, ?, ?, ?, ?, ?)").run(project, key, JSON.stringify(next.peaks), next.mb, heap, family ?? null)
    return next.mb
}

/**
 * Records the figure of a probe stopped part way (core/resources/heavy.ts `governed`): its peak so far with the probe's margin, `mb`. Marked partial, it is the
 * command's first estimate only: no sample of the average (its window stays empty, so the first complete run replaces it, `recordDemand`), no evidence for
 * another command (`coldJudgement`) and never published as a budget (`syncMemory`). Over a row that exists it may raise the estimate, never lower it.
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
    db.prepare("INSERT INTO heavy_history (project, job, peaks, mb, heap, family, partial) VALUES (?, ?, '[]', ?, 0, ?, 1)").run(project, key, mb, family ?? null)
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

/** Publish learned budgets only at the end of an editable local check. Never rewrite other stack declarations. */
export const syncMemory = (demand: Demand): void => {
    const { file, project } = demand
    if (!existsSync(file) || !lstatSync(file).isFile() || lstatSync(dirname(file)).isSymbolicLink() || !supportsModes()) return
    const branch = captureGitSync(["branch", "--show-current"], dirname(file))
    if (branch.exitCode !== 0 || !/^(?:lane|codex)\//u.test(branch.stdout)) return
    withCore((db) => {
        const source = declaration(file)
        if (!source) return
        const { text, node, doc } = source
        ensure(db)
        // The figure of a stopped probe is a first estimate of this host, never a budget other checkouts seed from.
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
