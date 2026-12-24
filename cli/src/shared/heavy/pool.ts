import type { DatabaseSync } from "node:sqlite"
import { Refusal } from "../errors.js"
import { killPidTree, pidAlive } from "../exec.js"
import { assertNotInterrupted } from "../interrupt.js"
import { now } from "../state/ledger.js"
import { logEvent } from "../state/slot-events.js"
import { withCore } from "../state/store.js"
import { commitFloorHeld, heavyRules, liveMachine } from "./host.js"
import type { CgroupMemory, Machine } from "./host.js"
import { smokeFreeMb } from "./rules.js"
import type { HeavyRules } from "./rules.js"
import { COORDINATOR_KINDS } from "./types.js"

/**
 * The pool every heavy command of the host shares: so much RAM (`ramLimitMb`) and page file (`pageLimitMb`), never more than the machine, or the cgroup of a
 * pod or a job, has. A command books its figure in MiB, waits in one queue until that much is free, and gives it back when it ends. Memory is the only ceiling:
 * no number of commands, of any kind, holds one back. A CI job has a pool too, its own store's, which all its processes share.
 *
 * Its rows are `heavy_slots` of the host store (tables.ts), which every process of the host shares. `runs` (ledger.ts) is the record beside it; nothing is
 * admitted by it.
 */

/** One row of the pool: a heavy command running (its child's pid once spawned) or waiting for its MiB. */
export interface HeavySlot {
    readonly id: string
    readonly projectId: string | null
    /** The process that holds the row (the CLI that runs the command) and its OS start. */
    readonly pid: number
    readonly pidStart: string
    /** The heavy command itself, once spawned, and when: the process the row maps to, which `killHeavySlot` kills. */
    readonly childPid: number | null
    readonly childStart: string | null
    readonly parentId: string | null
    /** When a server under this slot last did any work, once it is followed; null for any other command. */
    readonly workedAt: string | null
    /** It runs as a smoke: admitted at once to be measured, stopped at `smoke.maxSeconds`. */
    readonly smoke: boolean
    readonly kind: string
    readonly label: string
    readonly cwd: string
    /** The MiB it holds while it runs. */
    readonly weight: number
    readonly state: "running" | "waiting"
    readonly at: string
}

type Row = Record<string, unknown>

const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null)

/** The MiB a row holds. */
const weightOf = (row: Row): number => Number(row.weight)

/** The kinds of the verbs that call other runs. */
const CALLER_KINDS: ReadonlySet<unknown> = new Set(COORDINATOR_KINDS)

const slotOf = (row: Row): HeavySlot => ({
    id: String(row.id),
    projectId: textOrNull(row.project_id),
    pid: Number(row.pid),
    pidStart: String(row.pid_start),
    childPid: row.child_pid === null ? null : Number(row.child_pid),
    childStart: textOrNull(row.child_start),
    parentId: textOrNull(row.parent_id),
    workedAt: textOrNull(row.worked_at),
    smoke: Number(row.probe) === 1,
    kind: String(row.kind),
    label: String(row.label),
    cwd: String(row.cwd),
    weight: weightOf(row),
    state: row.state === "running" ? "running" : "waiting",
    at: String(row.at),
})

/** Deletes the row of a holder that is gone and logs it (slot_events). */
const dropDead = (db: DatabaseSync, row: Record<string, unknown>, by: string, evidence = `dead: pid ${String(row.pid)} is not alive`): void => {
    db.prepare("DELETE FROM heavy_slots WHERE id = ?").run(String(row.id))
    const child = row.child_pid === null || row.child_pid === undefined ? null : Number(row.child_pid)
    logEvent(db, { action: "reclaimed", slot: `heavy ${String(row.id)}`, holder: String(row.label), pid: Number(row.pid), childPid: child, command: String(row.label), by, evidence })
}

const dropAllDead = (db: DatabaseSync, by: string): void => {
    for (const row of db.prepare("SELECT id, pid, child_pid, label FROM heavy_slots").all()) if (!pidAlive(Number(row.pid))) dropDead(db, row, by)
}

/** How far a recorded start may sit from the OS's reading of it and still be the same process (the child's is stamped right after its spawn). */
const START_MATCH_MS = 2000

/** Deletes the rows whose holder's pid the OS has given to a process started later: one that waits would stay the head, one that runs keep its MiB, for as long as that lives. */
const dropReused = async (machine: Machine, by: string): Promise<void> => {
    const held = withCore((db) => db.prepare("SELECT id, pid, pid_start, child_pid, label FROM heavy_slots WHERE pid <> ?").all(process.pid))
    if (held.length === 0) return
    const starts = await machine.startsOf([...new Set(held.map((row) => Number(row.pid)))])
    const reused = held.filter((row) => (starts?.get(Number(row.pid)) ?? -Infinity) - Date.parse(String(row.pid_start)) > START_MATCH_MS)
    if (reused.length === 0) return
    withCore((db) => {
        for (const row of reused) dropDead(db, row, by, `dead: pid ${String(row.pid)} runs a process started later than the one that took the row (${String(row.pid_start)})`)
    })
}

/** What the pool can give, in MiB: all of it (`cap`), what free RAM holds of it now (`physical`), and what a command may take now (`free`). */
export interface Room {
    readonly cap: number
    readonly physical: number
    readonly free: number
}

/** The readings of one moment. */
export interface Readings {
    readonly freeMb: number
    readonly commitMb: number | null
    readonly pageFileMb: number
    readonly totalMb: number
    readonly cgroup: CgroupMemory | null
}

const readingsOf = (machine: Machine): Readings => {
    const commitMb = machine.commitMb()
    return { freeMb: machine.freeMb(), commitMb, pageFileMb: machine.pageFileMb(), totalMb: machine.totalMb, cgroup: machine.cgroup() }
}

/** The page file the pool may book: `pageLimitMb`, at most what the host has allocated; none where it reports no commit. */
const pageLimitOf = (rules: HeavyRules, readings: Pick<Readings, "commitMb" | "pageFileMb">): number =>
    readings.commitMb === null ? 0 : Math.max(0, Math.floor(Math.min(rules.pageLimitMb, readings.pageFileMb)))

/** The RAM the pool may book: the least of `ramLimitMb`, the machine's RAM (rounded to what it was sold as) and its cgroup. Never nothing. */
export const ramLimitOf = (rules: Pick<HeavyRules, "ramLimitMb">, readings: Pick<Readings, "totalMb" | "cgroup">): number =>
    Math.max(1, Math.min(rules.ramLimitMb ?? Infinity, Math.max(readings.totalMb, Math.round(readings.totalMb / 1024) * 1024), readings.cgroup?.limitMb ?? Infinity))

/** The whole pool, RAM and page file. */
export const poolCapMb = (rules: HeavyRules, readings: Readings): number => ramLimitOf(rules, readings) + pageLimitOf(rules, readings)

/** The whole pool of `machine` now. */
export const poolCapOf = (rules: HeavyRules, machine: Machine): number => poolCapMb(rules, readingsOf(machine))

/** What the running commands hold: their MiB, the part of it beyond free RAM, and what of it was admitted too recently to show in the readings. */
export interface Used {
    readonly used: number
    readonly page: number
    readonly recent: number
}

/** The free readings are already net of what running commands took; only the bookings of the ramp are not in them yet. Pure. */
export const poolRoom = (rules: HeavyRules, readings: Readings, { used, page, recent }: Used): Room => {
    const available = (mb: number): number => Math.max(0, Math.floor(mb))
    const cap = poolCapMb(rules, readings)
    const physical = available(Math.min(readings.freeMb, readings.cgroup?.roomMb ?? Infinity) - recent)
    const commit = readings.commitMb === null ? Infinity : available(readings.commitMb - rules.commitFloorMb - recent)
    const free = Math.max(0, Math.min(cap - used, physical + Math.max(0, pageLimitOf(rules, readings) - page), commit))
    return { cap, physical, free }
}

/** What one admission says: the load of the pool, and why the command judged may not start. */
export interface HostLoad {
    readonly freeMb: number
    readonly cap: number
    readonly used: number
    readonly running: number
    readonly floors: readonly string[]
    /** The MiB a new command may take now: none while a floor holds. */
    readonly free: number
    readonly need: number
    readonly admits: boolean
    readonly reason: string
}

/** What one admission is judged on. */
export interface Judged {
    readonly room: Room
    readonly used: number
    readonly running: number
    readonly need: number
    readonly what?: string
    readonly floors?: readonly string[]
    readonly freeMb?: number
    /** Nothing but what waits for it runs, and waiting could not make more room: it starts on what there is. */
    readonly alone?: boolean
}

/** A command starts when its MiB fit in the pool and in what is free, and no floor holds. Pure. */
export const admission = (judged: Judged): HostLoad => {
    const { room, used, running, need, floors = [], freeMb = 0, alone = false } = judged
    const { cap } = room
    const full = !alone && (used + need > cap || need > room.free)
    const held = floors.length > 0
    const freeNow = room.free >= cap - used ? "" : `, ${String(room.free)} free now`
    const inUse = `${String(used)} of ${String(cap)} MiB in use${freeNow}`
    const reasons = [...floors, ...(full ? [`${inUse}; ${judged.what ?? "the next command"} needs ${String(need)} MiB`] : [])]
    return { freeMb, cap, used, running, floors, free: held ? 0 : room.free, need, admits: !held && !full, reason: reasons.length === 0 ? inUse : reasons.join("; ") }
}

/** The head of the queue, of rows in the order `heavySlots` gives them. */
export const headOf = <S extends Pick<HeavySlot, "state">>(slots: readonly S[]): S | undefined => slots.find((slot) => slot.state === "waiting")

/** Whether a row is a smoke no reading shows yet. */
const unread = (row: Row): boolean => Number(row.probe) === 1 && row.taken_mb === null

/** What was admitted too recently to show in the free readings, and the smokes no reading shows yet, however long ago they started. */
const recentMb = (rules: HeavyRules, rows: readonly Row[], nowMs: number): number => {
    const from = nowMs - rules.commitRampSeconds * 1000
    return rows.filter((row) => Date.parse(String(row.at)) >= from || unread(row)).reduce((total, row) => total + weightOf(row), 0)
}

/**
 * The page bookings that count: those of the commands that work. A row that waits for a heavy command it started takes no more than it has, and that is in the
 * free readings already; its booking would be a second charge for it, and the bookings of many waiting checks held the head of the queue for good.
 */
const pageMbOf = (rows: readonly Row[], waitedFor: ReadonlySet<unknown>): number => rows.filter((row) => !waitedFor.has(row.id)).reduce((sum, row) => sum + Number(row.page_mb), 0)

/** The rows of the pool by arrival, and the ids of the rows something waits under or runs under. */
const rowsOf = (db: DatabaseSync): { readonly running: Row[]; readonly waiting: Row[]; readonly parents: ReadonlySet<unknown> } => {
    const rows = db.prepare("SELECT * FROM heavy_slots ORDER BY rowid").all()
    return { running: rows.filter((row) => row.state === "running"), waiting: rows.filter((row) => row.state !== "running"), parents: new Set(rows.map((row) => row.parent_id).filter((id) => id !== null)) }
}

/** The family of a row: the run it hangs from. */
const rootOf = (row: Row): string => String(row.root_id)

/** How long a row has waited for its family's turn: since it asked, or since a row of its family ahead of it was served. */
const waitedMs = (row: Row, nowMs: number): number => nowMs - Math.max(Date.parse(String(row.at)), Date.parse(textOrNull(row.turn_at) ?? "") || 0)

/**
 * The waiting rows in the order they are served. Fair between families: the first row of the family that holds the least MiB goes next, then as if it held that
 * too, ties by arrival, so one check with thirty children takes no more of the pool than the command of another lane beside it. Within a family the higher
 * priority goes first, then the older. A first row whose family waited longer than the backfill window goes ahead of all that, the longest wait first.
 */
export const queueOrder = (running: readonly Row[], waiting: readonly Row[], windowMs: number, nowMs: number): Row[] => {
    const held = new Map<string, number>()
    for (const row of running) held.set(rootOf(row), (held.get(rootOf(row)) ?? 0) + weightOf(row))
    const families = new Map<string, Row[]>()
    for (const row of waiting) families.set(rootOf(row), [...(families.get(rootOf(row)) ?? []), row])
    for (const [root, rows] of families) families.set(root, rows.toSorted((left, right) => Number(right.priority ?? 0) - Number(left.priority ?? 0)))
    const overdue = [...families.values()].flatMap((rows) => rows.slice(0, 1)).filter((row) => waitedMs(row, nowMs) >= windowMs).toSorted((left, right) => waitedMs(right, nowMs) - waitedMs(left, nowMs))
    const order: Row[] = []
    const serve = (root: string, row: Row): void => {
        order.push(row)
        held.set(root, (held.get(root) ?? 0) + weightOf(row))
        const rest = (families.get(root) ?? []).filter((one) => one !== row)
        if (rest.length === 0) families.delete(root)
        else families.set(root, rest)
    }
    for (const row of overdue) serve(rootOf(row), row)
    const arrival = new Map(waiting.map((row, at) => [row, at]))
    while (families.size > 0) {
        const [next] = [...families].flatMap(([root, rows]) => rows.slice(0, 1).map((row) => ({ root, row, held: held.get(root) ?? 0, at: arrival.get(row) ?? 0 }))).toSorted((left, right) => left.held - right.held || left.at - right.at)
        if (next === undefined) break
        serve(next.root, next.row)
    }
    return order
}

/**
 * Whether the pool is locked for good. Every running command waits for one that itself waits in the queue, so none will end first, and none of those waiting
 * fits in what the bookings leave. A single running command that nothing waits under disproves it: it can end. Memory taken by others is no proof either:
 * it may come back. Pure.
 */
export const deadlocked = (running: readonly { readonly id: unknown; readonly weight: number }[], waiting: readonly { readonly parent: unknown; readonly weight: number }[], parents: ReadonlySet<unknown>, cap: number): boolean => {
    if (running.some((row) => !parents.has(row.id))) return false
    const left = cap - running.reduce((sum, row) => sum + row.weight, 0)
    return waiting.filter((row) => row.parent !== null).every((row) => row.weight > left)
}

export const HEAVY_DEFERRED = "HEAVY_DEFERRED"

/** What a command asks the pool for. */
export interface Booking {
    readonly id: string
    readonly projectId: string | null
    readonly kind: string
    readonly label: string
    readonly cwd: string
    readonly mb: number
    /** The rows it runs under, outermost first: the first is the family it queues with. */
    readonly parents: readonly string[]
    /** Its rank among the waiting rows of its own family; 0 when absent. */
    readonly priority?: number | undefined
}

interface Tried {
    readonly load: HostLoad
    /** Who runs, when the command has to wait; null once it is admitted. */
    readonly holders: readonly string[] | null
    readonly place: number
    readonly smoke: boolean
}

/** One try, atomically. The row joins the queue in order; `smokeAtMb` is the free memory it may start at as a smoke. */
const tryAcquire = (machine: Machine, rules: HeavyRules, booking: Booking, self: { readonly pid: number; readonly startedAt: string }, smokeAtMb: number | undefined): Tried => {
    // Read before the store is locked: what looked at nothing yet starts a process for it.
    const readings = readingsOf(machine)
    const disk = machine.floors(booking.cwd, rules)
    const cap = poolCapMb(rules, readings)
    return withCore((db) => {
        const nowMs = machine.nowMs()
        const at = new Date(nowMs).toISOString()
        dropAllDead(db, `${booking.label} (pid ${String(self.pid)})`)
        // Nothing books more than the pool: a command larger than it runs alone.
        const need = Math.min(booking.mb, cap)
        const queued = db.prepare("SELECT parent_id, weight FROM heavy_slots WHERE id = ?").get(booking.id)
        if (queued === undefined) db.prepare("INSERT INTO heavy_slots (id, project_id, pid, pid_start, kind, label, cwd, weight, page_mb, root_id, priority, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'waiting', ?)").run(booking.id, booking.projectId, self.pid, self.startedAt, booking.kind, booking.label, booking.cwd, need, booking.parents[0] ?? booking.id, booking.priority ?? 0, at)
        const running = rowsOf(db).running
        const parent = [...booking.parents].reverse().find((id) => running.some((row) => row.id === id)) ?? null
        // A poll that changes nothing writes nothing: thirty waiting commands poll all the time, and each write is a commit of the one store.
        if (queued?.parent_id !== parent || Number(queued.weight) !== need) db.prepare("UPDATE heavy_slots SET parent_id = ?, weight = ? WHERE id = ?").run(parent, need, booking.id)
        const { waiting, parents } = rowsOf(db)
        const order = queueOrder(running, waiting, rules.backfillSeconds * 1000, nowMs)
        const used = running.reduce((sum, row) => sum + weightOf(row), 0)
        const recent = recentMb(rules, running, nowMs)
        const page = pageMbOf(running, parents)
        const room = poolRoom(rules, readings, { used, page, recent })
        const others = running.filter((row) => !booking.parents.includes(String(row.id)))
        const ancestorsMb = used - others.reduce((sum, row) => sum + weightOf(row), 0)
        // Nothing but its own ancestors runs, and they wait for it. What it needs beyond the pool will never be free, and on CI nothing outside the pool gives back
        // memory or disk: there it starts on what there is, under a floor too, instead of waiting for good, or of being refused.
        const alone = others.length === 0 && (machine.ci || booking.mb > cap - ancestorsMb)
        const turn = turnsOf({ rules, readings, running, waiting, order, cap, free: room.free, nowMs, ci: machine.ci }).get(booking.id)
        const { mb: aheadMb, count: ahead } = turn ?? { mb: 0, count: 0 }
        const commit = commitFloorHeld(readings.commitMb, rules.commitFloorMb, alone ? 0 : need, recent + aheadMb)
        const load = admission({ room: { ...room, free: room.free - aheadMb }, used: used + aheadMb, running: others.length + ahead, need, what: booking.label, floors: alone && machine.ci ? [] : [...disk, ...commit], freeMb: readings.freeMb, alone })
        const start = (smoke: boolean): void => {
            db.prepare("UPDATE heavy_slots SET state = 'running', at = ?, page_mb = ?, probe = ? WHERE id = ?").run(at, Math.max(0, need - Math.max(0, room.physical - aheadMb)), smoke ? 1 : 0, booking.id)
            // Its family had its turn: those of it that were to come after this row wait for the next one. A row it passed keeps the time it waited.
            const root = booking.parents[0] ?? booking.id
            const reset = db.prepare("UPDATE heavy_slots SET turn_at = ? WHERE id = ?")
            for (const row of order.slice(order.findIndex((one) => one.id === booking.id) + 1)) if (rootOf(row) === root) reset.run(at, String(row.id))
        }
        // A smoke starts ahead of the queue and past the sum, while the free memory, less what the smokes no reading shows yet started at, is enough and the floors hold.
        const unreadMb = running.filter(unread).length * smokeFreeMb(rules, readings.totalMb)
        const recentBeside = recentMb(rules, running.filter((row) => !unread(row)), nowMs)
        if (smokeAtMb !== undefined && readings.freeMb - unreadMb >= smokeAtMb && disk.length === 0 && commitFloorHeld(readings.commitMb, rules.commitFloorMb, 0, recentBeside + unreadMb).length === 0) {
            start(true)
            return { load, holders: null, place: 0, smoke: true }
        }
        const nested = waiting.filter((row) => row.parent_id !== null)
        if (parent !== null && others.length > 0 && nested.at(-1)?.id === booking.id && deadlocked(running.map((row) => ({ id: row.id, weight: weightOf(row) })), waiting.map((row) => ({ parent: row.parent_id, weight: weightOf(row) })), parents, cap)) {
            const holding = running.map((row) => `${String(row.label)} (${String(weightOf(row))} MiB)`).join(", ")
            throw new Refusal(HEAVY_DEFERRED, `${booking.label} needs ${String(need)} MiB and can never start: ${holding} hold the pool of ${String(cap)} MiB, and each waits for a command that waits too. It gives way, being the youngest, so that the others can end`)
        }
        if (turn === undefined || !load.admits) {
            const place = Math.max(0, order.findIndex((row) => row.id === booking.id))
            return { load, holders: running.map((row) => `${String(row.label)} (id ${String(row.id)}, ${String(weightOf(row))} MiB, pid ${String(row.pid)}, since ${String(row.at)})`), place, smoke: false }
        }
        start(false)
        return { load, holders: null, place: 0, smoke: false }
    })
}

/** What the rows that start in the same pass, ahead of one, take before it. */
interface Ahead {
    readonly mb: number
    readonly count: number
}

/** The running commands above a row: the one that called it, the one that called that, and so on. */
const callersIn = (running: readonly Row[]): ((row: Row) => Row[]) => {
    const byId = new Map(running.map((row) => [row.id, row]))
    return (row) => {
        const found: Row[] = []
        for (let one = byId.get(row.parent_id); one !== undefined && !found.includes(one); one = byId.get(one.parent_id)) found.push(one)
        return found
    }
}

/** Whether `need` MiB are more than the pool holds beside `rows`. */
const overfills = (need: number, rows: readonly Row[], cap: number): boolean => need > cap - rows.reduce((sum, row) => sum + weightOf(row), 0)

/** The room there would be with `back` MiB returned to the host and `used` MiB still booked. */
const roomWith = (rules: HeavyRules, readings: Readings, back: number, used: number): number => {
    const { freeMb, commitMb, cgroup } = readings
    return poolRoom(rules, { ...readings, freeMb: freeMb + back, commitMb: commitMb === null ? null : commitMb + back, cgroup: cgroup === null ? null : { ...cgroup, roomMb: cgroup.roomMb + back } }, { used, page: 0, recent: 0 }).free
}

/**
 * Who may start now: every row of the queue that fits beside those ahead of it that do, so that a pass starts them all and none waits for another's poll. One
 * that does not fit is passed, unless it is to be waited for: its family waited longer than the backfill window, and what runs in the pool would let it in once
 * it ended. The first that even an emptied pool has no room for waits for memory outside the pool; a command that takes more than it booked can make a row look
 * so for as long as such commands keep coming, so every `outside.passSeconds` nothing new passes it for `outside.drainSeconds`. While none of them works, the
 * readings are the machine's alone already, and holding the others back would only hold the queue.
 */
const turnsOf = (given: { readonly rules: HeavyRules; readonly readings: Readings; readonly running: readonly Row[]; readonly waiting: readonly Row[]; readonly order: readonly Row[]; readonly cap: number; readonly free: number; readonly nowMs: number; readonly ci: boolean }): ReadonlyMap<unknown, Ahead> => {
    const { ci, rules, readings, running, waiting, order, cap, free, nowMs } = given
    const above = callersIn(running)
    // A command that waits for one in the queue does not end before that one ran: what it holds comes back to nobody.
    const stuck = new Set(waiting.flatMap(above))
    // Nor does a verb that calls others, between two of them, at a time anyone could wait for.
    const callers = running.filter((row) => !stuck.has(row) && CALLER_KINDS.has(row.kind))
    const idleMb = [...stuck, ...callers].reduce((sum, row) => sum + weightOf(row), 0)
    // What it takes, not what it booked: a booking far over the use would promise memory that never comes.
    const workers = running.filter((row) => !stuck.has(row) && !callers.includes(row))
    const back = workers.reduce((sum, row) => sum + Number(row.taken_mb ?? weightOf(row)), 0)
    const emptied = roomWith(rules, readings, back, idleMb)
    const working = workers.length > 0
    const { passSeconds, drainSeconds } = rules.outside
    const windowMs = rules.backfillSeconds * 1000
    const turns = new Map<unknown, Ahead>()
    let mb = 0
    let hopeless = false
    for (const row of order) {
        const need = weightOf(row)
        if (need <= free - mb) {
            turns.set(row.id, { mb, count: turns.size })
            mb += need
            continue
        }
        const ancestors = above(row)
        // Nothing else runs or starts and waiting makes no more room for it (`tryAcquire` alone): it is its turn.
        if (turns.size === 0 && ancestors.length === running.length && (ci || overfills(need, ancestors, cap))) return new Map([[row.id, { mb: 0, count: 0 }]])
        const waited = waitedMs(row, nowMs)
        if (need <= emptied) {
            if (waited >= windowMs) return turns
            continue
        }
        if (working && !hopeless && waited % ((passSeconds + drainSeconds) * 1000) >= passSeconds * 1000) return turns
        hopeless = true
    }
    return turns
}

/** What a command was given. */
export interface Admitted {
    readonly reservedMb: number
    readonly freeMb: number
    readonly smoke: boolean
}

/** How often a waiting command prints its place, so a hook that waits does not look hung. */
const WAIT_LINE_MS = 60_000

/** The line of a waiting command: its place, why it waits (the MiB or a floor) and who runs, each with the id `starci lane kill` takes. Waiting holds nothing. */
export const waitLine = (label: string, place: number, load: Pick<HostLoad, "cap" | "need" | "reason">, holders: readonly string[]): string => {
    const ahead = place === 0 ? "first in the queue" : `${String(place)} ahead of it`
    return `${label} waits for memory (${String(load.need)} of the ${String(load.cap)} MiB of the pool): ${ahead}; ${load.reason}; running: ${holders.join("; ") || "none"}`
}

/**
 * Waits for its turn in the pool (`queueOrder`), holding nothing, and re-judging the rules, the floors and the free memory at every
 * poll. There is no limit to the wait: only a proven deadlock is refused (HEAVY_DEFERRED). Whoever was admitted calls `release`.
 */
export const acquire = async (machine: Machine, booking: Booking, self: { readonly pid: number; readonly startedAt: string }, options: { readonly smokeAtMb?: number | undefined; readonly say: (line: string) => void }): Promise<Admitted> => {
    const started = machine.nowMs()
    let printed: number | undefined
    try {
        for (;;) {
            assertNotInterrupted()
            const rules = machine.rules()
            await machine.look()
            const tried = tryAcquire(machine, rules, booking, self, options.smokeAtMb)
            const waitedMs = machine.nowMs() - started
            if (tried.holders === null) {
                if (printed !== undefined) withCore((db) => db.prepare("INSERT INTO host_events (at, kind, subject, data_json) VALUES (?, 'heavy-wait', ?, ?)").run(now(), booking.label, JSON.stringify({ kind: booking.kind, cwd: booking.cwd, waitedMs, pid: self.pid })))
                return { reservedMb: tried.load.need, freeMb: tried.load.freeMb, smoke: tried.smoke }
            }
            if (printed === undefined || machine.nowMs() - printed >= WAIT_LINE_MS) {
                options.say(waitLine(booking.label, tried.place, tried.load, tried.holders))
                printed = machine.nowMs()
                // One command asks for all: the one next in line.
                if (tried.place === 0) await dropReused(machine, booking.label)
            }
            await machine.sleep(rules.pollSeconds * 1000)
        }
    } catch (error: unknown) {
        release(booking.id)
        throw error
    }
}

/** Gives the MiB of a row back. */
export const release = (id: string): void => {
    withCore((db) => db.prepare("DELETE FROM heavy_slots WHERE id = ?").run(id))
}

/** Records the command itself on the row, so `starci lane kill` reaches it. */
export const recordChild = (id: string, pid: number): void => {
    withCore((db) => db.prepare("UPDATE heavy_slots SET child_pid = ?, child_start = ? WHERE id = ?").run(pid, now(), id))
}

/** Whether the row is still there: `killHeavySlot` takes it from under the command it kills. */
export const holds = (id: string): boolean => withCore((db) => db.prepare("SELECT 1 FROM heavy_slots WHERE id = ?").get(id) !== undefined)

/** What a running row holds now. */
export const bookedOf = (id: string): { readonly weight: number; readonly pageMb: number } =>
    withCore((db) => {
        const row = db.prepare("SELECT weight, page_mb FROM heavy_slots WHERE id = ?").get(id)
        return { weight: Number(row?.weight ?? 0), pageMb: Number(row?.page_mb ?? 0) }
    })

/** Records what a running command takes now, beside what it booked. */
export const recordTaken = (id: string, mb: number): void => {
    withCore((db) => db.prepare("UPDATE heavy_slots SET taken_mb = ? WHERE id = ?").run(mb, id))
}

/** Books a followed server at what it takes, and records when it last worked; the start of the watch counts as work. */
export const rebook = (id: string, booking: { readonly weight: number; readonly pageMb: number }, worked: boolean | undefined): void => {
    withCore((db) => db.prepare("UPDATE heavy_slots SET weight = ?, page_mb = ?, worked_at = CASE WHEN ? OR worked_at IS NULL THEN ? ELSE worked_at END WHERE id = ? AND state = 'running'").run(booking.weight, booking.pageMb, worked === true ? 1 : 0, now(), id))
}

/** Every row of a live process: the running ones, then the waiting ones in the order they are served; rows of a process that is gone are dropped on the way. */
export const heavySlots = (rules: HeavyRules = heavyRules(), machine: Machine = liveMachine()): HeavySlot[] =>
    withCore((db) => {
        dropAllDead(db, `pid ${String(process.pid)}`)
        const { running, waiting } = rowsOf(db)
        return [...running, ...queueOrder(running, waiting, rules.backfillSeconds * 1000, machine.nowMs())].map(slotOf)
    })

/** The load of the pool now, judged for the head of the queue when one waits, and the floors held for work in `cwd`. */
export const hostLoad = (rules: HeavyRules = heavyRules(), machine: Machine = liveMachine(), cwd: string = process.cwd()): HostLoad => {
    const readings = readingsOf(machine)
    const head = headOf(heavySlots(rules, machine))
    const { used, page, recent, running } = withCore((db) => {
        const rows = rowsOf(db)
        return { running: rows.running.length, used: rows.running.reduce((sum, row) => sum + weightOf(row), 0), recent: recentMb(rules, rows.running, machine.nowMs()), page: pageMbOf(rows.running, rows.parents) }
    })
    const room = poolRoom(rules, readings, { used, page, recent })
    return admission({ room, used, running, need: head?.weight ?? 1, ...(head === undefined ? {} : { what: head.label }), floors: machine.floors(cwd, rules), freeMb: readings.freeMb })
}

/** What a kill of a heavy slot found or did (`killHeavySlot`). */
export interface HeavyKill {
    readonly id: string
    readonly label: string
    readonly pid: number
    readonly childPid: number | null
    /** The process whose tree is (or would be) killed: the heavy command (the child) once spawned, else the row's holder. */
    readonly target: number
    readonly evidence: string
    readonly killed: boolean
    /** The holder was already gone: the row was only reclaimed. */
    readonly reclaimedOnly: boolean
}

/**
 * The last resort on a heavy slot (`starci lane kill <id>`): kills the process tree of the heavy command the row maps to (its child, else its
 * holder while nothing is spawned yet) and deletes the row, logged in slot_events; undefined when there is no such row. Refused LANE_KILL_UNPROVEN when the host tells no start to match, and LANE_KILL_REUSED when the pid now runs a process
 * started at another time. A holder already gone is not killed: its row is reclaimed. Dry unless `execute`; `startOf`, `alive` and `kill` are seams.
 */
export const killHeavySlot = (
    id: string,
    given: { readonly execute: boolean; readonly by: string; readonly startOf: (pid: number) => number | null; readonly alive?: (pid: number) => boolean; readonly kill?: (pid: number) => boolean },
): HeavyKill | undefined => {
    const alive = given.alive ?? pidAlive
    const row = withCore((db) => {
        const found = db.prepare("SELECT * FROM heavy_slots WHERE id = ?").get(id)
        return found === undefined ? undefined : slotOf(found)
    })
    if (row === undefined) return undefined
    const child = row.childPid !== null && row.childStart !== null && alive(row.childPid) ? { pid: row.childPid, start: row.childStart } : undefined
    const { pid: target, start: recorded } = child ?? { pid: row.pid, start: row.pidStart }
    const base = { id, label: row.label, pid: row.pid, childPid: row.childPid, target }
    if (!alive(row.pid)) {
        const evidence = `dead: pid ${String(row.pid)} is not alive`
        if (given.execute) {
            withCore((db) => {
                dropDead(db, { id, pid: row.pid, child_pid: row.childPid, label: row.label }, `${given.by} (lane kill: nothing left to kill)`)
            })
        }
        return { ...base, evidence, killed: false, reclaimedOnly: given.execute }
    }
    const started = given.startOf(target)
    if (started === null) throw new Refusal("LANE_KILL_UNPROVEN", `the host does not report the start of pid ${String(target)}: it cannot be proven to be the process of heavy ${id}`)
    if (Math.abs(started - Date.parse(recorded)) > START_MATCH_MS) {
        throw new Refusal("LANE_KILL_REUSED", `pid ${String(target)} now runs a process started ${new Date(started).toISOString()}, not the one heavy ${id} recorded (${recorded}): nothing is killed`)
    }
    const evidence = `pid ${String(target)} (${child === undefined ? "its holder" : "the heavy command"}) alive since ${new Date(started).toISOString()}`
    if (!given.execute) return { ...base, evidence, killed: false, reclaimedOnly: false }
    const kill = given.kill ?? killPidTree
    kill(target)
    withCore((db) => {
        db.prepare("DELETE FROM heavy_slots WHERE id = ?").run(id)
        logEvent(db, { action: "killed", slot: `heavy ${id}`, holder: row.label, pid: row.pid, childPid: row.childPid, command: row.label, by: given.by, evidence: `killed the process tree of pid ${String(target)}: ${evidence}` })
    })
    return { ...base, evidence, killed: true, reclaimedOnly: false }
}

/** Why the head of the queue still waits: what admission says of it, or that nothing holds it. */
export const headTurn = (load: Pick<HostLoad, "admits" | "reason">): string => (!load.admits ? load.reason : "admitted at its next poll")
