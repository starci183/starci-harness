import type { DatabaseSync } from "node:sqlite"
import { Refusal } from "../errors.js"
import { killPidTree, pidAlive } from "../exec.js"
import { assertNotInterrupted } from "../interrupt.js"
import { now } from "../state/ledger.js"
import { logEvent } from "../state/slot-events.js"
import { withCore } from "../state/store.js"
import { commitFloorHeld, heavyRules, liveMachine } from "./host.js"
import type { CgroupMemory, Machine } from "./host.js"
import { heavyWeight, testWorkerCap } from "./rules.js"
import type { HeavyRules } from "./rules.js"
import { COORDINATOR_KINDS } from "./types.js"

/**
 * The pool every heavy command of the host shares: so much RAM (`ramLimitMb`) and page file (`pageLimitMb`), never more than the machine, or the cgroup of a
 * pod or a job, has; and its cores, less one. A command books its figure in MiB and the cores it works on, waits in one queue until that much is free, and gives it
 * back when it ends. A CI job has a pool too, its own store's, which all its processes share.
 *
 * Its rows are `heavy_slots` of the host store (core.sqlite), which CLI copies of every age read and write: each counts what the others' rows hold, so the columns
 * only ever grow, nullable, and `running` keeps its word. `runs` (ledger.ts) is the record beside it; nothing is admitted by it.
 *
 * The queues of the ages stay apart. An older copy starts a row only while no `waiting` row stands ahead of it, judged by its own sums, which are not these: two
 * that wait for each other never start. So a row of this copy waits as `waits`, which older copies list and do not queue behind, and waits for none of theirs
 * beyond a bounded turn (`turnsOf`). It says `waiting` only while that can hold no row of theirs that fits (`shown`).
 */

const TABLE = `
CREATE TABLE IF NOT EXISTS heavy_slots (
  id TEXT PRIMARY KEY, pid INTEGER NOT NULL, child_pid INTEGER, kind TEXT NOT NULL, label TEXT NOT NULL, cwd TEXT NOT NULL,
  state TEXT NOT NULL, at TEXT NOT NULL);
`

/** The columns that came after the first ones, each nullable, so a copy that knows none of them still reads and writes its own rows. */
const COLUMNS = [
    ["project_id", "TEXT"],
    // The running command that started this one and waits for it.
    ["parent_id", "TEXT"],
    // Written by older copies only.
    ["task", "TEXT"],
    ["page_mb", "INTEGER"],
    ["weight", "INTEGER"],
    // The OS start of the holder and of its child, so a kill (`killHeavySlot`) can prove a pid is still the process that took the row.
    ["pid_start", "TEXT"],
    ["child_start", "TEXT"],
    // When a followed server last did any work (server.ts).
    ["worked_at", "TEXT"],
    // 1 on the row of a smoke, so the host runs one at a time; 1.0.27-dev.1 marks its own there too.
    ["probe", "INTEGER"],
    // The run the whole family hangs from; its rank among its own family; and when the family was last served while this row waited behind the one that was.
    ["root_id", "TEXT"],
    ["priority", "INTEGER"],
    ["turn_at", "TEXT"],
    // The cores it books: a test run its workers, any other command one.
    ["cores", "INTEGER"],
    // What its process tree really took at the last reading (index.ts), which is what comes back once it ends.
    ["taken_mb", "INTEGER"],
] as const

/** Runs `work` on the host store with the pool's table in place, atomically: two processes never both take the last MiB. */
const withPool = <T>(work: (db: DatabaseSync) => T): T =>
    withCore((db) => {
        db.exec(TABLE)
        const known = new Set(db.prepare("PRAGMA table_info(heavy_slots)").all().map((column) => column.name))
        for (const [name, type] of COLUMNS) if (!known.has(name)) db.exec(`ALTER TABLE heavy_slots ADD COLUMN ${name} ${type}`)
        return work(db)
    })

/** One row of the pool: a heavy command running (its child's pid once spawned) or waiting for its MiB. */
export interface HeavySlot {
    readonly id: string
    readonly projectId: string | null
    /** The process that holds the row (the CLI that runs the command) and its OS start; null on a row an older copy wrote. */
    readonly pid: number
    readonly pidStart: string | null
    /** The heavy command itself, once spawned, and when: the process the row maps to, which `killHeavySlot` kills. */
    readonly childPid: number | null
    readonly childStart: string | null
    readonly parentId: string | null
    /** When a server under this slot last did any work, once it is followed; null for any other command. */
    readonly workedAt: string | null
    /** It runs as the host's smoke: admitted at once to be measured, stopped at `smoke.maxSeconds`. */
    readonly smoke: boolean
    readonly source: "store"
    readonly kind: string
    readonly label: string
    readonly cwd: string
    /** The MiB it holds while it runs. */
    readonly weight: number
    /** The cores it books. */
    readonly cores: number
    readonly state: "running" | "waiting"
    readonly at: string
}

const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null)

/**
 * The MiB a row holds. Copies of the harness older than MiB bookings wrote a count of units and no `page_mb`: what such a command takes is unknown, so it
 * holds the whole pool until it ends.
 */
const rowWeight = (rules: HeavyRules, row: Record<string, unknown>, wholePool: number): number =>
    row.page_mb === null && row.weight !== null ? wholePool : typeof row.weight === "number" || typeof row.weight === "bigint" ? Number(row.weight) : heavyWeight(rules, String(row.kind))

/** The kinds of the verbs that call other runs. */
const CALLER_KINDS: ReadonlySet<unknown> = new Set(COORDINATOR_KINDS)

/** The verbs an older copy kept a row for although they only call other runs. Its `check` judged in its own process. */
const CALLERS: ReadonlySet<unknown> = new Set(COORDINATOR_KINDS.filter((kind) => kind !== "check"))

/** The cores a row books. An older copy wrote none: its test run is taken to have the workers this host's rules give one, a verb that calls others none, the rest one. */
const coresOf = (rules: HeavyRules, row: Record<string, unknown>, cores: number): number => {
    if (typeof row.cores === "number" || typeof row.cores === "bigint") return Number(row.cores)
    if (row.kind === "test") return testWorkerCap(rules, cores)
    return CALLERS.has(row.kind) ? 0 : 1
}

/** The cores all heavy work together may book: one stays for the host. */
export const coreCap = (cores: number): number => Math.max(1, cores - 1)

const slotOf = (rules: HeavyRules, row: Record<string, unknown>, wholePool: number, cores: number): HeavySlot => ({
    id: String(row.id),
    projectId: textOrNull(row.project_id),
    pid: Number(row.pid),
    pidStart: textOrNull(row.pid_start),
    childPid: row.child_pid === null ? null : Number(row.child_pid),
    childStart: textOrNull(row.child_start),
    parentId: textOrNull(row.parent_id),
    workedAt: textOrNull(row.worked_at),
    smoke: Number(row.probe) === 1,
    source: "store",
    kind: String(row.kind),
    label: String(row.label),
    cwd: String(row.cwd),
    weight: rowWeight(rules, row, wholePool),
    cores: coresOf(rules, row, cores),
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
const dropReused = (machine: Machine, by: string): void => {
    const held = withPool((db) => db.prepare("SELECT id, pid, pid_start, child_pid, label FROM heavy_slots WHERE pid_start IS NOT NULL AND pid <> ?").all(process.pid))
    if (held.length === 0) return
    const starts = machine.startsOf([...new Set(held.map((row) => Number(row.pid)))])
    const reused = held.filter((row) => (starts?.get(Number(row.pid)) ?? -Infinity) - Date.parse(String(row.pid_start)) > START_MATCH_MS)
    if (reused.length === 0) return
    withPool((db) => {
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
    /** The cores booked, and how many may be. */
    readonly cores: { readonly used: number; readonly cap: number }
    readonly admits: boolean
    readonly reason: string
}

/** What one admission is judged on. */
export interface Judged {
    readonly room: Room
    readonly used: number
    readonly running: number
    readonly need: number
    readonly cores?: { readonly used: number; readonly cap: number }
    readonly what?: string
    readonly floors?: readonly string[]
    readonly freeMb?: number
    /** Nothing but what waits for it runs, and waiting could not make more room: it starts on what there is. */
    readonly alone?: boolean
}

/** A command starts when its MiB fit in the pool and in what is free, a core is free, and no floor holds. Pure. */
export const admission = (rules: Pick<HeavyRules, "maxHeavyCommands">, judged: Judged): HostLoad => {
    const { room, used, running, need, floors = [], freeMb = 0, alone = false, cores = { used: 0, cap: 1 } } = judged
    const { cap } = room
    const full = !alone && (used + need > cap || need > room.free)
    const limited = rules.maxHeavyCommands !== undefined && running >= rules.maxHeavyCommands
    const busy = !alone && cores.used >= cores.cap
    const held = floors.length > 0 || limited || busy
    const inUse = `${String(used)} of ${String(cap)} MiB in use${room.free >= cap - used ? "" : `, ${String(room.free)} free now`}`
    const reasons = [...floors, ...(limited ? [`heavy command limit ${String(rules.maxHeavyCommands)} reached`] : []), ...(busy ? [`${String(cores.used)} of ${String(cores.cap)} cores in use`] : []), ...(full ? [`${inUse}; ${judged.what ?? "the next command"} needs ${String(need)} MiB`] : [])]
    return { freeMb, cap, used, running, floors, free: held ? 0 : room.free, need, cores, admits: !held && !full, reason: reasons.length === 0 ? inUse : reasons.join("; ") }
}

/** The head of the queue, of rows in the order `heavySlots` gives them. */
export const headOf = <S extends Pick<HeavySlot, "state">>(slots: readonly S[]): S | undefined => slots.find((slot) => slot.state === "waiting")

type Row = Record<string, unknown>

const recentMb = (rules: HeavyRules, rows: readonly Row[], cap: number, nowMs: number): number => {
    const from = nowMs - rules.commitRampSeconds * 1000
    return rows.filter((row) => Date.parse(String(row.at)) >= from).reduce((total, row) => total + rowWeight(rules, row, cap), 0)
}

/**
 * The page bookings that count: those of the commands that work. A row that waits for a heavy command it started takes no more than it has, and that is in the
 * free readings already; its booking would be a second charge for it, and the bookings of many waiting checks held the head of the queue for good.
 */
const pageMbOf = (rows: readonly Row[], waitedFor: ReadonlySet<unknown>): number => rows.filter((row) => !waitedFor.has(row.id)).reduce((sum, row) => sum + Number(row.page_mb), 0)

/** The cores the running commands work on. One that waits for a command it started works on none. */
const coresUsed = (rules: HeavyRules, rows: readonly Row[], waitedFor: ReadonlySet<unknown>, cores: number): number => rows.filter((row) => !waitedFor.has(row.id)).reduce((sum, row) => sum + coresOf(rules, row, cores), 0)

/** The rows of the pool by arrival, and the ids of the rows something waits under or runs under. */
const rowsOf = (db: DatabaseSync): { readonly running: Row[]; readonly waiting: Row[]; readonly parents: ReadonlySet<unknown> } => {
    const rows = db.prepare("SELECT * FROM heavy_slots ORDER BY rowid").all()
    return { running: rows.filter((row) => row.state === "running"), waiting: rows.filter((row) => row.state !== "running"), parents: new Set(rows.map((row) => row.parent_id).filter((id) => id !== null)) }
}

/**
 * The word a row of this copy waits under, and the one it takes while the others hold for it, or while nothing works, which an older copy sees only by the rows
 * that wait. Older copies then hold too, or pass it. They would wait for its start instead if it fitted by their settings and not by these, so it takes the
 * word only while it needs more than the host has free with no floor at all.
 */
const WAITS = "waits"
const SHOWN = "waiting"

/** A row an older copy wrote: it names no root. */
const isOlder = (row: Row): boolean => textOrNull(row.root_id) === null

/** The family of a row: the run it hangs from, else the row itself (which is all a row of an older copy says). */
const rootOf = (row: Row): string => textOrNull(row.root_id) ?? String(row.id)

/** How long a row has waited for its family's turn: since it asked, or since a row of its family ahead of it was served. */
const waitedMs = (row: Row, nowMs: number): number => nowMs - Math.max(Date.parse(String(row.at)), Date.parse(textOrNull(row.turn_at) ?? "") || 0)

/**
 * The waiting rows in the order they are served. Fair between families: the first row of the family that holds the least MiB goes next, then as if it held that
 * too, ties by arrival, so one check with thirty children takes no more of the pool than the command of another lane beside it. Within a family the higher
 * priority goes first, then the older. A first row whose family waited longer than the backfill window goes ahead of all that, the longest wait first.
 */
export const queueOrder = (running: readonly Row[], waiting: readonly Row[], weigh: (row: Row) => number, windowMs: number, nowMs: number): Row[] => {
    const held = new Map<string, number>()
    for (const row of running) held.set(rootOf(row), (held.get(rootOf(row)) ?? 0) + weigh(row))
    const families = new Map<string, Row[]>()
    for (const row of waiting) families.set(rootOf(row), [...(families.get(rootOf(row)) ?? []), row])
    for (const [root, rows] of families) families.set(root, rows.toSorted((left, right) => Number(right.priority ?? 0) - Number(left.priority ?? 0)))
    const overdue = [...families.values()].flatMap((rows) => rows.slice(0, 1)).filter((row) => waitedMs(row, nowMs) >= windowMs).toSorted((left, right) => waitedMs(right, nowMs) - waitedMs(left, nowMs))
    const order: Row[] = []
    const serve = (root: string, row: Row): void => {
        order.push(row)
        held.set(root, (held.get(root) ?? 0) + weigh(row))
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
    /** The cores it can use: a test run's workers, one of any other command. It is given what is free of them, one at least. */
    readonly cores: number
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
    readonly cores: number
}

/** One try, atomically. The row joins the queue in order; `smokeAtMb` is the free memory it may start at as the host's one smoke. */
const tryAcquire = (machine: Machine, rules: HeavyRules, booking: Booking, self: { readonly pid: number; readonly startedAt: string }, smokeAtMb: number | undefined): Tried => {
    // Read before the store is locked: the commit query takes up to half a second.
    const readings = readingsOf(machine)
    const disk = machine.floors(booking.cwd, rules)
    const cap = poolCapMb(rules, readings)
    return withPool((db) => {
        const nowMs = machine.nowMs()
        const at = new Date(nowMs).toISOString()
        dropAllDead(db, `${booking.label} (pid ${String(self.pid)})`)
        // Nothing books more than the pool: a command larger than it runs alone.
        const need = Math.min(booking.mb, cap)
        const queued = db.prepare("SELECT parent_id, weight, state FROM heavy_slots WHERE id = ?").get(booking.id)
        if (queued === undefined) db.prepare("INSERT INTO heavy_slots (id, project_id, pid, pid_start, kind, label, cwd, weight, cores, page_mb, root_id, priority, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)").run(booking.id, booking.projectId, self.pid, self.startedAt, booking.kind, booking.label, booking.cwd, need, booking.cores, booking.parents[0] ?? booking.id, booking.priority ?? null, WAITS, at)
        const running = rowsOf(db).running
        const parent = [...booking.parents].reverse().find((id) => running.some((row) => row.id === id)) ?? null
        // A poll that changes nothing writes nothing: thirty waiting commands poll all the time, and each write is a commit of the one store.
        if (queued?.parent_id !== parent || Number(queued.weight) !== need) db.prepare("UPDATE heavy_slots SET parent_id = ?, weight = ? WHERE id = ?").run(parent, need, booking.id)
        const { waiting, parents } = rowsOf(db)
        const weigh = (row: Row): number => rowWeight(rules, row, cap)
        const order = queueOrder(running, waiting, weigh, rules.backfillSeconds * 1000, nowMs)
        const used = running.reduce((sum, row) => sum + weigh(row), 0)
        const recent = recentMb(rules, running, cap, nowMs)
        const page = pageMbOf(running, parents)
        const room = poolRoom(rules, readings, { used, page, recent })
        const total = coreCap(machine.cores)
        const busy = coresUsed(rules, running, parents, machine.cores)
        const others = running.filter((row) => !booking.parents.includes(String(row.id)))
        const ancestorsMb = used - others.reduce((sum, row) => sum + weigh(row), 0)
        // Nothing but its own ancestors runs, and they wait for it. What it needs beyond the pool will never be free, and on CI nothing outside the pool gives back
        // memory or disk: there it starts on what there is, under a floor too, instead of waiting for good, or of being refused.
        const alone = others.length === 0 && (machine.ci || booking.mb > cap - ancestorsMb)
        const { turns, owed, working } = turnsOf({ rules, readings, running, waiting, order, cap, free: room.free, cores: total - busy, weigh, nowMs, ci: machine.ci })
        const turn = turns.get(booking.id)
        const { mb: aheadMb, count: ahead, cores: aheadCores } = turn ?? { mb: 0, count: 0, cores: 0 }
        const commit = commitFloorHeld(readings.commitMb, rules.commitFloorMb, alone ? 0 : need, recent + aheadMb)
        const load = admission(rules, { room: { ...room, free: room.free - aheadMb }, used: used + aheadMb, running: others.length + ahead, need, cores: { used: busy + aheadCores, cap: total }, what: booking.label, floors: alone && machine.ci ? [] : [...disk, ...commit], freeMb: readings.freeMb, alone })
        const cores = Math.max(1, Math.min(booking.cores, total - busy - aheadCores))
        const start = (smoke: boolean): void => {
            db.prepare("UPDATE heavy_slots SET state = 'running', at = ?, page_mb = ?, probe = ?, cores = ? WHERE id = ?").run(at, Math.max(0, need - Math.max(0, room.physical - aheadMb)), smoke ? 1 : null, cores, booking.id)
            // Its family had its turn: those of it that were to come after this row wait for the next one. A row it passed keeps the time it waited.
            const root = booking.parents[0] ?? booking.id
            const reset = db.prepare("UPDATE heavy_slots SET turn_at = ? WHERE id = ?")
            for (const row of order.slice(order.findIndex((one) => one.id === booking.id) + 1)) if (rootOf(row) === root) reset.run(at, String(row.id))
        }
        // A smoke starts ahead of the queue and past the sum: the free memory, nothing subtracted, is enough, the floors hold and no other smoke runs.
        const limited = rules.maxHeavyCommands !== undefined && others.length >= rules.maxHeavyCommands
        if (smokeAtMb !== undefined && readings.freeMb >= smokeAtMb && disk.length === 0 && commitFloorHeld(readings.commitMb, rules.commitFloorMb, 0, recent).length === 0 && !limited && busy < total && !running.some((row) => Number(row.probe) === 1)) {
            start(true)
            return { load, holders: null, place: 0, smoke: true, cores }
        }
        // An older copy never learns of the deadlock, so the youngest of this copy's rows gives way.
        const nested = waiting.filter((row) => row.parent_id !== null && !isOlder(row))
        if (parent !== null && others.length > 0 && nested.at(-1)?.id === booking.id && deadlocked(running.map((row) => ({ id: row.id, weight: weigh(row) })), waiting.map((row) => ({ parent: row.parent_id, weight: weigh(row) })), parents, cap)) {
            throw new Refusal(HEAVY_DEFERRED, `${booking.label} needs ${String(need)} MiB and can never start: ${running.map((row) => `${String(row.label)} (${String(weigh(row))} MiB)`).join(", ")} hold the pool of ${String(cap)} MiB, and each waits for a command that waits too. It gives way, being the youngest, so that the others can end`)
        }
        if (turn === undefined || !load.admits) {
            const shown = (owed === booking.id || (parent !== null && !working)) && need > (readings.commitMb ?? readings.freeMb) ? SHOWN : WAITS
            if ((queued?.state ?? WAITS) !== shown) db.prepare("UPDATE heavy_slots SET state = ? WHERE id = ?").run(shown, booking.id)
            const place = Math.max(0, order.findIndex((row) => row.id === booking.id))
            return { load, holders: running.map((row) => `${String(row.label)} (${String(weigh(row))} MiB, pid ${String(row.pid)}, since ${String(row.at)})`), place, smoke: false, cores }
        }
        start(false)
        return { load, holders: null, place: 0, smoke: false, cores }
    })
}

/** What the rows that start in the same pass, ahead of one, take before it. */
interface Ahead {
    readonly mb: number
    readonly cores: number
    readonly count: number
}

/**
 * Who may start now: every row of the queue that fits beside those ahead of it that do, so that a pass starts them all and none waits for another's poll, for
 * as long as a core is left; a test run starts on the cores that are, however many it could use. One
 * that does not fit is passed, unless it is to be waited for: its family waited longer than the backfill window, and what runs in the pool would let it in once
 * it ended. The first that even an emptied pool has no room for waits for memory outside the pool; a command that takes more than it booked can make a row look
 * so for as long as such commands keep coming, so every `outside.passSeconds` nothing new passes it for `outside.drainSeconds`. While none of them works, the
 * readings are the machine's alone already, and holding the others back would only hold the queue.
 *
 * An older copy starts its own rows, one at a time: the first nested, else the first. Room kept for it may be room it does not take, so it is kept only every other
 * backfill window, and only while a command works, whose end is something to wait for. `owed` is the row of this copy the others wait for now, for older
 * copies to hold for too; `working` whether a command runs that neither waits for a row of the queue nor only calls others.
 */
const turnsOf = (given: { readonly rules: HeavyRules; readonly readings: Readings; readonly running: readonly Row[]; readonly waiting: readonly Row[]; readonly order: readonly Row[]; readonly cap: number; readonly free: number; readonly cores: number; readonly weigh: (row: Row) => number; readonly nowMs: number; readonly ci: boolean }): { readonly turns: ReadonlyMap<unknown, Ahead>; readonly owed: unknown; readonly working: boolean } => {
    const { ci, rules, readings, running, waiting, order, cap, free, cores, weigh, nowMs } = given
    const byId = new Map(running.map((row) => [row.id, row]))
    const above = (row: Row): Row[] => {
        const found: Row[] = []
        for (let one = byId.get(row.parent_id); one !== undefined && !found.includes(one); one = byId.get(one.parent_id)) found.push(one)
        return found
    }
    // A command that waits for one in the queue does not end before that one ran: what it holds comes back to nobody.
    const stuck = new Set(waiting.flatMap(above))
    // Nor does a verb that calls others, between two of them, at a time anyone could wait for.
    const callers = running.filter((row) => !stuck.has(row) && CALLER_KINDS.has(row.kind))
    const idleMb = [...stuck, ...callers].reduce((sum, row) => sum + weigh(row), 0)
    // What it takes, not what it booked: a booking far over the use would promise memory that never comes.
    const back = running.reduce((sum, row) => sum + (stuck.has(row) || callers.includes(row) ? 0 : Number(row.taken_mb ?? weigh(row))), 0)
    const emptied = poolRoom(rules, { ...readings, freeMb: readings.freeMb + back, commitMb: readings.commitMb === null ? null : readings.commitMb + back, cgroup: readings.cgroup === null ? null : { ...readings.cgroup, roomMb: readings.cgroup.roomMb + back } }, { used: idleMb, page: 0, recent: 0 }).free
    const working = stuck.size + callers.length < running.length
    const { passSeconds, drainSeconds } = rules.outside
    const windowMs = rules.backfillSeconds * 1000
    const older = waiting.filter(isOlder)
    const olderHead = older.find((row) => row.parent_id !== null) ?? older[0]
    const turns = new Map<unknown, Ahead>()
    let mb = 0
    let taken = 0
    let hopeless = false
    for (const row of order) {
        const need = weigh(row)
        if (isOlder(row)) {
            if (row === olderHead && working && need <= emptied && waitedMs(row, nowMs) % (2 * windowMs) >= windowMs) return { turns, owed: undefined, working }
            continue
        }
        if (need <= free - mb && taken < cores) {
            turns.set(row.id, { mb, count: turns.size, cores: taken })
            mb += need
            taken += Math.min(Number(row.cores ?? 1), cores - taken)
            continue
        }
        const ancestors = above(row)
        // Nothing else runs or starts and waiting makes no more room for it (`tryAcquire` alone): it is its turn.
        if (turns.size === 0 && ancestors.length === running.length && (ci || need > cap - ancestors.reduce((sum, one) => sum + weigh(one), 0))) return { turns: new Map([[row.id, { mb: 0, count: 0, cores: 0 }]]), owed: undefined, working }
        // The next free core is the first's of them all, whatever else it needs.
        if (taken >= cores) return { turns, owed: undefined, working }
        const waited = waitedMs(row, nowMs)
        if (need <= emptied) {
            if (waited >= windowMs) return { turns, owed: row.id, working }
        } else if (!hopeless) {
            hopeless = true
            if (working && waited % ((passSeconds + drainSeconds) * 1000) >= passSeconds * 1000) return { turns, owed: row.id, working }
        }
    }
    return { turns, owed: undefined, working }
}

/** What a command was given. */
export interface Admitted {
    readonly reservedMb: number
    readonly freeMb: number
    readonly smoke: boolean
    /** The cores it was given, at least one. */
    readonly cores: number
}

/** How often a waiting command prints its place, so a hook that waits does not look hung. */
const WAIT_LINE_MS = 60_000

/** The line of a waiting command: its place, why it waits (the MiB or a floor) and who runs. Waiting holds nothing. */
export const waitLine = (label: string, place: number, load: Pick<HostLoad, "cap" | "need" | "reason">, holders: readonly string[]): string =>
    `${label} waits for memory (${String(load.need)} of the ${String(load.cap)} MiB of the pool): ${place === 0 ? "first in the queue" : `${String(place)} ahead of it`}; ${load.reason}; running: ${holders.join("; ") || "none"}`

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
            const tried = tryAcquire(machine, rules, booking, self, options.smokeAtMb)
            const waitedMs = machine.nowMs() - started
            if (tried.holders === null) {
                if (printed !== undefined) withPool((db) => db.prepare("INSERT INTO host_events (at, kind, subject, data_json) VALUES (?, 'heavy-wait', ?, ?)").run(now(), booking.label, JSON.stringify({ kind: booking.kind, cwd: booking.cwd, waitedMs, pid: self.pid })))
                return { reservedMb: tried.load.need, freeMb: tried.load.freeMb, smoke: tried.smoke, cores: tried.cores }
            }
            if (printed === undefined || machine.nowMs() - printed >= WAIT_LINE_MS) {
                options.say(waitLine(booking.label, tried.place, tried.load, tried.holders))
                printed = machine.nowMs()
                // Asking the OS starts a process of its own, so one command asks for all: the one next in line.
                if (tried.place === 0) dropReused(machine, booking.label)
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
    withPool((db) => db.prepare("DELETE FROM heavy_slots WHERE id = ?").run(id))
}

/** Records the command itself on the row, so `slot list` shows it and `slot kill` reaches it. */
export const recordChild = (id: string, pid: number): void => {
    withPool((db) => db.prepare("UPDATE heavy_slots SET child_pid = ?, child_start = ? WHERE id = ?").run(pid, now(), id))
}

/** Whether the row is still there: `killHeavySlot` takes it from under the command it kills. */
export const holds = (id: string): boolean => withPool((db) => db.prepare("SELECT 1 FROM heavy_slots WHERE id = ?").get(id) !== undefined)

/** What a running row holds now. */
export const bookedOf = (id: string): { readonly weight: number; readonly pageMb: number } =>
    withPool((db) => {
        const row = db.prepare("SELECT weight, page_mb FROM heavy_slots WHERE id = ?").get(id)
        return { weight: Number(row?.weight ?? 0), pageMb: Number(row?.page_mb ?? 0) }
    })

/** Records what a running command takes now, beside what it booked. */
export const recordTaken = (id: string, mb: number): void => {
    withPool((db) => db.prepare("UPDATE heavy_slots SET taken_mb = ? WHERE id = ?").run(mb, id))
}

/** Books a followed server at what it takes, and records when it last worked; the start of the watch counts as work. */
export const rebook = (id: string, booking: { readonly weight: number; readonly pageMb: number }, worked: boolean | undefined): void => {
    withPool((db) => db.prepare("UPDATE heavy_slots SET weight = ?, page_mb = ?, worked_at = CASE WHEN ? OR worked_at IS NULL THEN ? ELSE worked_at END WHERE id = ? AND state = 'running'").run(booking.weight, booking.pageMb, worked === true ? 1 : 0, now(), id))
}

/** Every row of a live process: the running ones, then the waiting ones in the order they are served; rows of a process that is gone are dropped on the way. */
export const heavySlots = (rules: HeavyRules = heavyRules(), machine: Machine = liveMachine()): HeavySlot[] => {
    const cap = poolCapMb(rules, readingsOf(machine))
    return withPool((db) => {
        dropAllDead(db, `pid ${String(process.pid)}`)
        const { running, waiting } = rowsOf(db)
        return [...running, ...queueOrder(running, waiting, (row) => rowWeight(rules, row, cap), rules.backfillSeconds * 1000, machine.nowMs())].map((row) => slotOf(rules, row, cap, machine.cores))
    })
}

/** The load of the pool now, judged for the head of the queue when one waits, and the floors held for work in `cwd`. */
export const hostLoad = (rules: HeavyRules = heavyRules(), machine: Machine = liveMachine(), cwd: string = process.cwd()): HostLoad => {
    const readings = readingsOf(machine)
    const cap = poolCapMb(rules, readings)
    const head = headOf(heavySlots(rules, machine))
    const { used, page, recent, running, busy } = withPool((db) => {
        const rows = rowsOf(db)
        return { running: rows.running.length, used: rows.running.reduce((sum, row) => sum + rowWeight(rules, row, cap), 0), recent: recentMb(rules, rows.running, cap, machine.nowMs()), page: pageMbOf(rows.running, rows.parents), busy: coresUsed(rules, rows.running, rows.parents, machine.cores) }
    })
    const room = poolRoom(rules, readings, { used, page, recent })
    return admission(rules, { room, used, running, need: head?.weight ?? 1, cores: { used: busy, cap: coreCap(machine.cores) }, ...(head === undefined ? {} : { what: head.label }), floors: machine.floors(cwd, rules), freeMb: readings.freeMb })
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
 * The last resort on a heavy slot (`starci slot kill heavy <id>`): kills the process tree of the heavy command the row maps to (its child, else its
 * holder while nothing is spawned yet) and deletes the row, logged in slot_events. Refused HEAVY_SLOT_UNKNOWN for no such row of the store, SLOT_KILL_UNPROVEN when the row records no start to match, and SLOT_KILL_REUSED when the pid now runs a process
 * started at another time. A holder already gone is not killed: its row is reclaimed. Dry unless `execute`; `startOf`, `alive` and `kill` are seams.
 */
export const killHeavySlot = (
    id: string,
    given: { readonly execute: boolean; readonly by: string; readonly startOf: (pid: number) => number | null; readonly alive?: (pid: number) => boolean; readonly kill?: (pid: number) => boolean },
    rules: HeavyRules = heavyRules(),
): HeavyKill => {
    const alive = given.alive ?? pidAlive
    const row = withPool((db) => {
        const found = db.prepare("SELECT * FROM heavy_slots WHERE id = ?").get(id)
        return found === undefined ? undefined : slotOf(rules, found, 0, 1)
    })
    if (row === undefined) throw new Refusal("HEAVY_SLOT_UNKNOWN", `no heavy slot ${id} in the host store (starci slot list heavy)`)
    const childPid = row.childPid
    const child = childPid !== null && alive(childPid)
    const target = child ? childPid : row.pid
    const recorded = child ? row.childStart : row.pidStart
    const base = { id, label: row.label, pid: row.pid, childPid: row.childPid, target }
    if (!alive(row.pid)) {
        const evidence = `dead: pid ${String(row.pid)} is not alive`
        if (given.execute) {
            withPool((db) => {
                dropDead(db, { id, pid: row.pid, child_pid: row.childPid, label: row.label }, `${given.by} (slot kill: nothing left to kill)`)
            })
        }
        return { ...base, evidence, killed: false, reclaimedOnly: given.execute }
    }
    if (recorded === null) throw new Refusal("SLOT_KILL_UNPROVEN", `heavy ${id} (${row.label}) records no start for pid ${String(target)}: it cannot be proven to be the process that took the row`)
    const started = given.startOf(target)
    if (started === null) throw new Refusal("SLOT_KILL_UNPROVEN", `the host does not report the start of pid ${String(target)}: it cannot be proven to be the process of heavy ${id}`)
    if (Math.abs(started - Date.parse(recorded)) > START_MATCH_MS) {
        throw new Refusal("SLOT_KILL_REUSED", `pid ${String(target)} now runs a process started ${new Date(started).toISOString()}, not the one heavy ${id} recorded (${recorded}): nothing is killed`)
    }
    const evidence = `pid ${String(target)} (${child ? "the heavy command" : "its holder"}) alive since ${new Date(started).toISOString()}`
    if (!given.execute) return { ...base, evidence, killed: false, reclaimedOnly: false }
    ;(given.kill ?? killPidTree)(target)
    withPool((db) => {
        db.prepare("DELETE FROM heavy_slots WHERE id = ?").run(id)
        logEvent(db, { action: "killed", slot: `heavy ${id}`, holder: row.label, pid: row.pid, childPid: row.childPid, command: row.label, by: given.by, evidence: `killed the process tree of pid ${String(target)}: ${evidence}` })
    })
    return { ...base, evidence, killed: true, reclaimedOnly: false }
}

/** Why the head of the queue still waits: what admission says of it, or that nothing holds it. */
export const headTurn = (load: Pick<HostLoad, "admits" | "reason">): string => (!load.admits ? load.reason : "admitted at its next poll")
