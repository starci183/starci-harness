import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { SHAPE_MANIFEST, compileFolderPrefix, compilePattern } from "./shape-manifest.js"
import type { CompiledPattern, ShapeManifest, ShapeSlot } from "./shape-manifest.js"

/** The finding codes of the shape gate; each is red. */
export const SHAPE_CODES = ["SHAPE_UNPLACED", "SHAPE_FORBIDDEN", "SHAPE_MISSING"] as const

/** One shape finding code. */
export type ShapeCode = (typeof SHAPE_CODES)[number]

/** One red finding: its code, the path it is about (a file or a missing path) and the slot that judged it. */
export interface ShapeFinding {
    /** `<code> <path>`: the finding's stable key, the same on every run over the same tree. */
    readonly key: string
    readonly code: ShapeCode
    readonly path: string
    readonly slot: string | null
    readonly detail: string
}

/** The shape gate's report over a tree. */
export interface ShapeReport {
    readonly root: string
    readonly manifest: string
    readonly files: number
    readonly slots: number
    /** Files placed per slot id. */
    readonly placed: Readonly<Record<string, number>>
    /** Files placed in a slot marked generated: copies made from their owner, never edited by hand. */
    readonly generated: number
    readonly findings: readonly ShapeFinding[]
    readonly verdict: "green" | "red"
}

interface Compiled {
    readonly slot: ShapeSlot
    readonly paths: readonly CompiledPattern[]
    readonly except: readonly CompiledPattern[]
}

const compileSlot = (slot: ShapeSlot): Compiled => ({ slot, paths: slot.path.map((source) => compilePattern(source)), except: (slot.except ?? []).map((source) => compilePattern(source)) })

const inSlot = (compiled: Compiled, file: string): boolean => compiled.paths.some((path) => path.regex.test(file)) && !compiled.except.some((path) => path.regex.test(file))

// A forbidden slot with `jsonKey` judges only a JSON file that declares that key (a package.json with `bin`: a second CLI).
const declaresKey = (root: string, file: string, key: string): boolean => {
    const path = join(root, file)
    if (!existsSync(path)) return false
    try {
        const parsed: unknown = JSON.parse(readFileSync(path, "utf8"))
        return typeof parsed === "object" && parsed !== null && Object.hasOwn(parsed, key)
    } catch {
        return false
    }
}

const finding = (code: ShapeCode, path: string, slot: string | null, detail: string): ShapeFinding => ({ key: `${code} ${path}`, code, path, slot, detail })

// The instance folders of a per slot (`packages/<name>/` gives one per package), with the values they bind, minus the exempt ones.
const instancesOf = (slot: ShapeSlot, files: readonly string[]): Map<string, Record<string, string>> => {
    const instances = new Map<string, Record<string, string>>()
    if (slot.per === undefined) return instances
    const per = compileFolderPrefix(slot.per)
    const exempt = new Set((slot.exempt ?? []).map((entry) => entry.path))
    for (const file of files) {
        const hit = per.regex.exec(file)
        if (hit === null || exempt.has(hit[0])) continue
        instances.set(hit[0], { ...hit.groups })
    }
    return instances
}

type Missing = (path: string, detail: string) => void

// A required slot with no per: each of its `requires` holds a file, else its path does.
const judgeRequiredOnce = (compiled: Compiled, files: readonly string[], missing: Missing): void => {
    const { slot } = compiled
    for (const required of slot.requires ?? []) {
        const pattern = compilePattern(required)
        if (!files.some((file) => pattern.regex.test(file))) missing(required, `required by ${slot.id}: ${slot.holds}`)
    }
    if (slot.requires === undefined && !files.some((file) => inSlot(compiled, file))) missing(slot.path.join(" | "), `required: ${slot.holds}`)
}

// A required per slot: in each instance folder, each of its `requires` (relative to the folder) holds a file, else its path does.
const judgeRequiredPer = (slot: ShapeSlot, files: readonly string[], missing: Missing): void => {
    for (const [instance, bindings] of instancesOf(slot, files)) {
        if (slot.requires === undefined) {
            const bound = slot.path.map((source) => compilePattern(source, bindings))
            if (!files.some((file) => bound.some((path) => path.regex.test(file)))) missing(instance, `${instance} holds nothing of ${slot.path.join(" | ")} (${slot.holds})`)
            continue
        }
        for (const required of slot.requires) {
            const pattern = compilePattern(required)
            if (!files.some((file) => file.startsWith(instance) && pattern.regex.test(file.slice(instance.length)))) missing(`${instance}${required}`, `required in every ${slot.per ?? ""}: ${slot.holds}`)
        }
    }
}

// A required slot: a missing file is red.
const judgeRequired = (findings: ShapeFinding[], compiled: Compiled, files: readonly string[]): void => {
    const { slot } = compiled
    const missing: Missing = (path, detail) => {
        findings.push(finding("SHAPE_MISSING", path, slot.id, detail))
    }
    if (slot.per === undefined) judgeRequiredOnce(compiled, files, missing)
    else judgeRequiredPer(slot, files, missing)
}

// The slot a file is placed in: the first placing slot holding it; undefined when the file is a finding (forbidden or unplaced).
const slotOf = (root: string, forbidden: readonly Compiled[], placing: readonly Compiled[], findings: ShapeFinding[], file: string): ShapeSlot | undefined => {
    const hit = forbidden.find((entry) => inSlot(entry, file) && (entry.slot.jsonKey === undefined || declaresKey(root, file, entry.slot.jsonKey)))
    if (hit !== undefined) {
        findings.push(finding("SHAPE_FORBIDDEN", file, hit.slot.id, `forbidden by ${hit.slot.id}: ${hit.slot.holds} (${hit.slot.rule})`))
        return undefined
    }
    const home = placing.find((entry) => inSlot(entry, file))
    if (home === undefined) findings.push(finding("SHAPE_UNPLACED", file, null, `no slot of ${SHAPE_MANIFEST} holds it; move it to its slot or add the slot`))
    return home?.slot
}

/**
 * Places every file of the tree in the harness shape (packages/hfs/catalog/harness-slot). A file that matches a forbidden slot is
 * SHAPE_FORBIDDEN; one no slot holds is SHAPE_UNPLACED; a required slot (or one instance of a per slot) with no file is SHAPE_MISSING.
 */
export const scanShape = (root: string, manifest: ShapeManifest, files: readonly string[]): ShapeReport => {
    const compiled = manifest.slots.map(compileSlot)
    const forbidden = compiled.filter((entry) => entry.slot.presence === "forbidden")
    const placing = compiled.filter((entry) => entry.slot.presence !== "forbidden")
    const findings: ShapeFinding[] = []
    const placed: Record<string, number> = {}
    let generated = 0
    const place = (slot: ShapeSlot): void => {
        placed[slot.id] = (placed[slot.id] ?? 0) + 1
        if (slot.generated !== undefined) generated += 1
    }
    for (const file of files) {
        const slot = slotOf(root, forbidden, placing, findings, file)
        if (slot !== undefined) place(slot)
    }
    for (const entry of compiled) if (entry.slot.presence === "required") judgeRequired(findings, entry, files)
    return {
        root,
        manifest: SHAPE_MANIFEST,
        files: files.length,
        slots: manifest.slots.length,
        placed,
        generated,
        findings,
        verdict: findings.length === 0 ? "green" : "red",
    }
}

/** The human lines of a shape report: the verdict, then one `CODE path (slot): detail` per finding. */
export const describeShape = (report: ShapeReport): string[] => [
    `shape: ${report.verdict}; ${String(report.files)} file(s) in ${String(report.slots)} slot(s) of ${report.manifest}, ${String(report.findings.length)} finding(s), ${String(report.generated)} generated`,
    ...report.findings.map((finding) => {
        const slot = finding.slot === null ? "" : " (" + finding.slot + ")"
        return `${finding.code} ${finding.path}${slot}: ${finding.detail}`
    }),
]
