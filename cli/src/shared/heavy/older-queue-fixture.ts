import type { DatabaseSync, SQLOutputValue } from "node:sqlite"
import { withCore } from "../state/store.js"

/**
 * The admission of the CLI copies that share this host's queue, as they shipped it: 1.0.26 (and every copy since 1.0.12, whose queue is the same) and
 * 1.0.27-dev.1. They stay on the host until the last app has moved, and nothing here can change them, so this file only ever loses a version. The log of a
 * dead row and the probe are left out; every rule that decides who starts is kept, faults included.
 */

/** The rules an older copy judges by, under its own names. */
export interface OlderRules {
    readonly memoryLimitMb: number
    readonly ramReserveMb: number
    readonly pageBudgetMb: number
    readonly pageFraction: number
    readonly commitFloorMb: number
    readonly commitRampSeconds: number
    readonly coordinator: { readonly backfillSeconds: number; readonly outside?: { readonly passSeconds: number; readonly drainSeconds: number } }
}

/** The row an older copy asks for. */
export interface OlderSlot {
    readonly id: string
    readonly projectId: string | null
    readonly pid: number
    readonly pidStart: string
    readonly kind: string
    readonly label: string
    readonly cwd: string
    readonly task: string | null
    readonly weight: number
}

/** One try of an older copy: `holders` is null once the row runs. The arguments stand in the order the copies take them. */
export type OlderTry = (slot: OlderSlot, rules: OlderRules, freeMb: number, parents: ReadonlySet<string>, floors: readonly string[], totalMb: number, commitMb: number | null, pageMb: number) => { readonly holders: readonly string[] | null }

type Row = Record<string, SQLOutputValue>

/** What an older copy counts as free, in its own sums. */
export const olderBudget = (rules: OlderRules, freeMb: number, commitMb: number | null, used: number, page: number, recent: number, totalMb: number, pageMb: number): { readonly cap: number; readonly physical: number; readonly free: number } => {
    const available = (mb: number): number => Math.max(0, Math.floor(mb))
    const extra = commitMb === null ? 0 : available(Math.min(rules.pageBudgetMb, pageMb * rules.pageFraction))
    const cap = Math.min(rules.memoryLimitMb, Math.min(rules.memoryLimitMb, Math.round(totalMb / 1024) * 1024) + extra)
    const physical = available(freeMb - rules.ramReserveMb - recent)
    const commit = commitMb === null ? Infinity : available(commitMb - rules.commitFloorMb - recent)
    return { cap, physical, free: Math.max(0, Math.min(cap - used, physical + Math.max(0, extra - page), commit)) }
}

const sum = (rows: readonly Row[], of: (row: Row) => number): number => rows.reduce((total, row) => total + of(row), 0)
const weightOf = (row: Row): number => Number(row.weight)

const tryOf = (version: "1.0.26" | "1.0.27-dev.1"): OlderTry => (slot, rules, freeMb, parents, floors, totalMb, commitMb, pageMb) =>
    withCore((db: DatabaseSync) => {
        const later = version === "1.0.27-dev.1"
        const at = new Date().toISOString()
        db.prepare("INSERT INTO heavy_slots (id, project_id, pid, pid_start, kind, label, cwd, task, weight, page_mb, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'waiting', ?) ON CONFLICT (id) DO NOTHING").run(slot.id, slot.projectId, slot.pid, slot.pidStart, slot.kind, slot.label, slot.cwd, slot.task, slot.weight, at)
        const running: Row[] = db.prepare("SELECT id, label, pid, at, kind, weight, page_mb, parent_id FROM heavy_slots WHERE state = 'running'").all()
        const parent = [...parents].reverse().map((id) => running.find((row) => row.id === id)).find((row) => row !== undefined)
        db.prepare("UPDATE heavy_slots SET parent_id = ?, weight = ? WHERE id = ?").run(parent ? String(parent.id) : null, slot.weight, slot.id)
        const rows: Row[] = db.prepare("SELECT id, kind, state, at, parent_id, weight FROM heavy_slots WHERE state = 'waiting' ORDER BY rowid").all()
        const everyParent = new Set(db.prepare("SELECT parent_id FROM heavy_slots WHERE parent_id IS NOT NULL").all().map((row) => row.parent_id))
        const used = sum(running, weightOf)
        const recent = sum(running.filter((row) => Date.parse(String(row.at)) >= Date.now() - rules.commitRampSeconds * 1000), weightOf)
        // 1.0.26 also counts the page a command booked that only waits for its child.
        const page = sum(later ? running.filter((row) => !everyParent.has(row.id)) : running, (row) => Number(row.page_mb))
        const budget = olderBudget(rules, freeMb, commitMb, used, page, recent, totalMb, pageMb)
        const ancestors = running.filter((row) => parents.has(String(row.id)))
        const held = sum(ancestors, weightOf)
        if (held + slot.weight > budget.cap) throw new Error(`HEAVY_DEFERRED ${slot.label} exceeds host capacity with its ancestors`)
        const floored = floors.length > 0 || (commitMb !== null && commitMb - recent - slot.weight < rules.commitFloorMb)
        const admits = !floored && used + slot.weight <= budget.cap && slot.weight <= budget.free
        const nested = rows.filter((row) => row.parent_id !== null)
        const order = [...nested, ...rows.filter((row) => row.parent_id === null)]
        const head = order[0]
        const waiting = new Set(nested.map((row) => row.parent_id))
        const blocked = nested.length > 1 && running.every((row) => waiting.has(row.id) || running.some((child) => child.parent_id === row.id))
        const headMs = head === undefined ? 0 : Date.now() - Date.parse(String(head.at))
        const windowOpen = head !== undefined && headMs < rules.coordinator.backfillSeconds * 1000
        let outside = false
        if (later && head !== undefined) {
            let returned = used
            for (let id: SQLOutputValue = head.parent_id ?? null; id !== null;) {
                const row = running.find((one) => one.id === id)
                if (row !== undefined) returned -= weightOf(row)
                id = row?.parent_id ?? null
            }
            const emptied = olderBudget(rules, freeMb + returned, commitMb === null ? null : commitMb + returned, used - returned, 0, 0, totalMb, pageMb).free
            const turn = rules.coordinator.outside
            const waitedFor = new Set([...running, ...rows].map((row) => row.parent_id ?? null))
            const working = running.some((row) => !waitedFor.has(row.id ?? null))
            outside = !(working && turn !== undefined && headMs % ((turn.passSeconds + turn.drainSeconds) * 1000) >= turn.passSeconds * 1000) && weightOf(head) > emptied
        }
        const canPass = head !== undefined && weightOf(head) > budget.free && (blocked || windowOpen || outside)
        if (parent && blocked && nested.at(-1)?.id === slot.id && nested.every((row) => weightOf(row) > budget.free)) {
            const overCap = nested.every((row) => weightOf(row) > budget.cap - used)
            const booked = sum(ancestors, (row) => Number(row.page_mb))
            const after = olderBudget(rules, freeMb, commitMb, used - held, later ? Math.max(0, page - booked) : page - booked, recent, totalMb, pageMb)
            const unblocks = !windowOpen && recent === 0 && booked > 0 && nested.some((row) => !parents.has(String(row.parent_id)) && weightOf(row) <= after.free)
            if (overCap || unblocks) throw new Error(`HEAVY_DEFERRED ${slot.label} deferred to release a blocked parent reservation`)
        }
        const next = canPass ? (blocked ? nested : order).find((row) => weightOf(row) <= budget.free) : head
        if (next?.id !== slot.id || !admits) return { holders: running.map((row) => String(row.label)) }
        db.prepare("UPDATE heavy_slots SET state = 'running', at = ?, page_mb = ? WHERE id = ?").run(at, Math.max(0, slot.weight - budget.physical), slot.id)
        return { holders: null }
    })

/** The older copies on this host, by version. */
export const OLDER: Readonly<Record<string, OlderTry>> = { "1.0.26": tryOf("1.0.26"), "1.0.27-dev.1": tryOf("1.0.27-dev.1") }

/** The queue of this host on 2026-12-24 at 07:09, in the order the rows came, while nothing had started for six minutes: the verbs that ran, `[id, kind, MiB, parent]`. */
export const JAM_RUNNING: readonly (readonly [string, string, number, string | null])[] = [
    ["c-23044", "check", 384, null],
    ["c-31048", "gate", 167, null],
    ["c-51988", "gate", 167, "c-31048"],
    ["c-28580", "check", 384, "c-31048"],
    ["c-46828", "task", 150, null],
    ["c-50512", "task", 1024, null],
    ["c-11372", "task", 1024, null],
    ["c-41764", "task", 154, null],
    ["c-49984", "task", 144, null],
    ["c-17168", "gate", 391, null],
    ["c-3972", "task", 138, null],
]

/** What waited: `[id, kind, MiB, parent, seconds waited, seconds it runs, MiB it takes]`. `N` is a row of this copy, `O` one of an older copy. */
export const JAM_WAITING: readonly (readonly [string, string, number, string | null, number, number, number])[] = [
    ["O01", "task", 138, null, 420, 30, 106],
    ["O02", "check", 730, null, 360, 60, 400],
    ["O03", "task", 140, null, 360, 30, 107],
    ["O04", "task", 512, null, 300, 30, 300],
    ["N05", "appBuild", 12288, "c-50512", 321, 3, 355],
    ["O06", "task", 125, null, 300, 30, 106],
    ["O07", "task", 138, null, 240, 30, 106],
    ["O08", "check", 241, null, 240, 30, 200],
    ["O09", "check", 216, null, 240, 30, 200],
    ["N10", "tsc", 8192, "c-11372", 239, 7, 533],
    ["O11", "task", 138, null, 180, 30, 106],
    ["N12", "eslint", 1731, "c-11372", 235, 57, 1947],
    ["N13", "eslint", 1731, "c-11372", 235, 28, 1146],
    ["O14", "check", 220, null, 180, 30, 200],
    ["N15", "eslint", 1690, "c-11372", 235, 35, 1650],
    ["O16", "task", 146, null, 180, 30, 106],
    ["O17", "install", 3072, "c-41764", 180, 37, 848],
    ["O18", "eslint", 1516, "c-49984", 180, 8, 689],
    ["O19", "gate", 391, "c-17168", 180, 30, 150],
    ["O20", "eslint", 5046, "c-23044", 100, 206, 5495],
    ["O21", "tsc", 8192, "c-28580", 90, 2, 115],
    ["O22", "task", 145, null, 80, 30, 106],
    ["O23", "tsc", 1124, "c-3972", 75, 10, 944],
    ["O24", "eslint", 2447, "c-46828", 70, 65, 2216],
    ["O25", "eslint", 4824, "c-23044", 57, 179, 3839],
    ["O26", "task", 138, null, 19, 30, 106],
]
