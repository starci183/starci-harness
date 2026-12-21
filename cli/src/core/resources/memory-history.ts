import { createHash, randomUUID } from "node:crypto"
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, relative, resolve } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { isMap, parseDocument, stringify } from "yaml"
import { captureGitSync } from "../../shared/git.js"
import { projectIdFor } from "../state/ledger.js"
import { profileTable } from "../state/history.js"
import { withCore } from "../state/store.js"

/** One project-specific request and its current memory bounds. */
export interface Demand {
    readonly project: string
    readonly key: string
    readonly file: string
    readonly estimateMb: number
    readonly heapMb: number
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
}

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
    return { path, key: path.join("."), legacy: tool + "." + scope + suffix + name }
}

/** The repository common directory is shared by its lanes. Each project, target, operation and pool has a separate window. */
export const demandFor = (cwd: string, kind: string, label: string, fallback: number, workers?: number, mode: Mode = "no-cache"): Demand | undefined => {
    let root = resolve(cwd)
    while (!existsSync(join(root, ".git")) && !existsSync(join(root, ".starcistacks", "application-stacks.yaml"))) {
        if (dirname(root) === root) return undefined
        root = dirname(root)
    }
    const file = join(root, ".starcistacks", "application-stacks.yaml")
    const { key, path, legacy } = taskName(root, cwd, kind, label, mode, workers)
    return withCore((db) => {
        const project = projectIdFor(db, root)
        ensure(db)
        const row = db.prepare("SELECT mb, heap FROM heavy_history WHERE project = ? AND job = ?").get(project, key)
        if (row) return { project, file, key, estimateMb: Number(row.mb), heapMb: Number(row.heap) }
        const node = existsSync(file) ? declaration(file)?.node : undefined
        const declared: unknown = node?.getIn(path)
        const prior: unknown = node?.get(legacy)
        // A flat budget has no evidence of which cache state produced it. Never let it lower a cold start.
        const initial = typeof prior === "number" && Number.isSafeInteger(prior) ? Math.max(prior, fallback) : fallback
        const seed = typeof declared === "number" && Number.isSafeInteger(declared) && declared > 0 ? declared : initial
        return { project, file, key, estimateMb: seed, heapMb: 0 }
    })
}

/** Called inside the same immediate transaction as the memory sample. */
export const recordDemand = (db: DatabaseSync, demand: Demand, observation: Observation, factor: number, window: number): number | undefined => {
    const { project, key } = demand
    const row = db.prepare("SELECT peaks, mb, heap FROM heavy_history WHERE project = ? AND job = ?").get(project, key)
    const previous = row ? JSON.parse(String(row.peaks)) as number[] : []
    const next = nextDemand(previous, Number(row?.mb ?? demand.estimateMb), observation, factor, window)
    if (!next) return undefined
    const heap = Math.max(Number(row?.heap ?? 0), observation.oom ? Math.ceil(observation.heapMb * factor) : 0)
    db.prepare("INSERT OR REPLACE INTO heavy_history (project, job, peaks, mb, heap) VALUES (?, ?, ?, ?, ?)").run(project, key, JSON.stringify(next.peaks), next.mb, heap)
    return next.mb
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
        const learned = db.prepare("SELECT job, mb FROM heavy_history WHERE project = ? ORDER BY job").all(project)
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
