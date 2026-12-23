import { demandFor, recordDemand, recordPartial, syncMemory } from "./memory-history.js"
import { allocation, parentKey } from "../../shared/allocation.js"
import { runtimeConfig } from "../config/runtime-config.js"
import { randomBytes } from "node:crypto"
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { availableParallelism, constants, freemem, tmpdir, totalmem } from "node:os"
import { basename, join, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import type { DatabaseSync } from "node:sqlite"
import { z } from "zod"
import { EXIT_HOST_HELD, Refusal } from "../../shared/errors.js"
import { killPidTree, pidAlive } from "../../shared/exec.js"
import type { RunOptions } from "../../shared/exec.js"
import { COMMIT_FLOOR_MB, COMMIT_RAMP_SECONDS, cgroupRoomMb, commitFloorHeld, floorsHeld, freeCommitMb, pageFileMb, readCommitMb, readFloors } from "./host-floors.js"
import { captureGitSync } from "../../shared/git.js"
import { workloadSchema } from "../services/machines.js"
import { peakProbe } from "../../shared/peak-rss.js"
import { readHostSettings } from "../config/host-settings.js"
import type { HostSettings } from "../config/host-settings.js"
import { now } from "../state/ledger.js"
import { withCore } from "../state/store.js"
import { logEvent, selfStartMs } from "./slot-store.js"
import { assertNotRemoving } from "../worktree/remove-lock.js"
import { locateOps } from "../config/ops.js"
import { followServer, serverBooking } from "./server-booking.js"

/**
 * What a heavy command is, for its memory cap and its weight: a typecheck, a lint, a test or suite run, a build of a package or a script (`build`), an
 * app's own build that @starci/hfs asks for (`appBuild`: the api and web builds of `app stack`, a compose build, the CI-parity build of `app check`, the
 * Sonar scan), an npm install, a uat container.
 */
export type HeavyKind = "tsc" | "eslint" | "test" | "build" | "appBuild" | "install" | "uat"

const HEAVY_KINDS = ["tsc", "eslint", "test", "build", "appBuild", "install", "uat"] as const

/** The kinds a probe may be (`probe.kinds` of resources.yaml): never an install, an app's own build or a container, whose stop part way leaves work behind it. */
const PROBE_KINDS = ["tsc", "eslint", "test", "build"] as const

/** The memory free for heavy commands, in MB: the free RAM, and on Windows never more than the free commit (`freeCommitMb`). */
export const hostFreeMb = (): number => {
    const ram = Math.floor(Math.min(freemem(), process.availableMemory()) / 1_048_576)
    const commit = freeCommitMb()
    return commit === null ? ram : Math.min(ram, commit)
}

/** The kinds whose one process has a heap cap of its own (`heavy.caps`); a test run's parent and workers have theirs in `heavy.testRun`. */
const FIXED_KINDS = ["tsc", "eslint", "build", "appBuild", "install", "uat"] as const
type FixedKind = (typeof FIXED_KINDS)[number]

const heavySchema = z.strictObject({
    coordinator: z.strictObject({
        safetyFactor: z.number().min(1), historySize: z.number().int().positive(), nestedWaitSeconds: z.number().positive(), backfillSeconds: z.number().nonnegative(),
        /** How a command never measured is estimated from its measured family (memory-history.ts `coldEstimate`); absent: always the kind's cap. */
        cold: z.strictObject({ factor: z.number().min(1), peers: z.number().int().positive() }).optional(),
        /** What a command that ended too soon to be sampled is recorded as; absent: it is not recorded, and keeps its cold estimate for good. */
        shortRun: z.strictObject({ mb: z.number().int().positive(), maxMs: z.number().int().positive() }).optional(),
        /** While a head waits for memory outside the governor: how long others pass it, then how long nothing new starts so that it can be judged and started; absent: they pass without a pause. */
        outside: z.strictObject({ passSeconds: z.number().positive(), drainSeconds: z.number().positive() }).optional(),
        /** How a server under a heavy slot is measured and booked once it is up (core/resources/server-booking.ts); absent: it keeps its estimate. */
        server: z.strictObject({ upSeconds: z.number().positive(), measureSeconds: z.number().positive(), margin: z.number().min(1), idleMinutes: z.number().positive(), idleCpuPercent: z.number().nonnegative() }).optional(),
        baseMb: z.strictObject({ gate: z.number().positive(), batch: z.number().positive(), land: z.number().positive(), check: z.number().positive(), task: z.number().positive() }),
    }).optional(),
    maxHeavyCommands: z.number().int().positive().optional(),
    memoryLimitMb: z.number().int().positive(),
    pageFraction: z.number().min(0).max(1),
    sampleIntervalMs: z.number().int().min(100).max(10000).optional(),
    bytesPerLine: z.number().positive().optional(),
    workload: workloadSchema.optional(),
    ramReserveMb: z.number().int().nonnegative().optional(),
    pageBudgetMb: z.number().int().nonnegative().optional(),
    diskFloorMb: z.number().int().nonnegative(),
    /**
     * The probe (`governed`): a command nothing measured (memory-history.ts `Demand.unmeasured`) of one of `kinds` starts at once, ahead of the queue, while
     * the free memory is at least `minFreeMb` (nothing subtracted), the floors hold and no other probe runs on the host; it is stopped at `maxSeconds`, or
     * when the free commit falls under `commitFloorMb`, and then queued again booked at its peak so far times `margin`. Absent: nothing is probed.
     */
    probe: z.strictObject({ minFreeMb: z.number().int().nonnegative(), maxSeconds: z.number().positive(), margin: z.number().min(1), kinds: z.array(z.enum(PROBE_KINDS)) }).optional(),
    /** The free space under which `lane gate` warns and lists the landed worktrees that can be removed (core/resources/disk-warning.ts); default 50 GB, never under the floor. */
    diskWarnMb: z.number().int().nonnegative().optional(),
    pollSeconds: z.number().positive(),
    caps: z.strictObject(Object.fromEntries(FIXED_KINDS.map((kind) => [kind, z.strictObject({ capMb: z.number().int().positive() })])) as Record<FixedKind, z.ZodObject<{ capMb: z.ZodNumber }, z.core.$strict>>),
    timeoutMinutes: z.partialRecord(z.enum(HEAVY_KINDS), z.number().positive()),
    timeoutMinutesPer1000Files: z.partialRecord(z.enum(HEAVY_KINDS), z.number().positive()).optional(),
    /** The cold weight of a program that is no node tool, by its name: it takes no heap cap, so its kind's cap says nothing about it. */
    tools: z.record(z.string(), z.number().int().positive()).optional(),
    testWorkers: z.string().regex(/^(?:\d+|\d{1,3}%)$/),
    testRun: z.strictObject({ parentMb: z.number().int().positive(), workerMb: z.number().int().positive() }),
    /**
     * The free commit (Windows: the memory the host can still promise, `freeCommitMb`) a heavy command leaves the host: it waits while the free commit, less
     * the planned memory of the commands admitted in the last `commitRampSeconds` and its own, is under this floor. Absent: 8192.
     */
    commitFloorMb: z.number().int().nonnegative().optional(),
    /** How long a just-admitted command counts its planned memory against the free commit, before its own pages show in the reading. Absent: 60. */
    commitRampSeconds: z.number().nonnegative().optional(),
    bootProofTimeoutSeconds: z.number().int().positive(),
    scannerCpuPercent: z.number().positive(),
    plan: z.strictObject({
        parent: z.strictObject({ baseMb: z.number().positive(), perRecordMb: z.number().positive(), perFileMb: z.number().nonnegative().optional(), perKlocMb: z.number().nonnegative().optional(), minMb: z.number().int().positive(), maxMb: z.number().int().positive() }),
        lintChunk: z.strictObject({
            files: z.number().int().positive(),
            referenceHeapMb: z.number().int().positive(),
            sourceKiBPerFile: z.number().int().positive(),
        }),
    }).optional(),
})

/** The merged Core resource policy: the host's MiB budget, the disk floor, each kind's heap cap. */
export type HeavyRules = z.infer<typeof heavySchema>

const loaded = new Map<string, HeavyRules>()

/** Loads the merged Core defaults and installation overrides once per cache key. */
export const loadHeavyRules = (dir: string = locateOps()): HeavyRules => {
    const known = loaded.get(dir)
    if (known !== undefined) return known
    const rules = readHeavyRules()
    loaded.set(dir, rules)
    return rules
}

/** Validates the merged Core defaults and optional .config overrides without using the heavy rules cache. */
export const readHeavyRules = (): HeavyRules => {
    const file = ".config/{liveness,resources,formula/heavy,formula/tasks}.yaml"
    let raw: unknown
    try {
        const liveness = { ...(runtimeConfig("liveness.yaml").heavy as Record<string, unknown>) }
        raw = { heavy: {
            ...liveness,
            ...runtimeConfig("resources.yaml"),
            ...runtimeConfig("formula/heavy.yaml"),
            coordinator: runtimeConfig("formula/tasks.yaml"),
        } }
    } catch (error: unknown) {
        throw new Refusal("OPS_INVALID", `${file} is not readable yaml: ${error instanceof Error ? error.message : String(error)}`)
    }
    const parsed = z.looseObject({ heavy: heavySchema }).safeParse(raw)
    if (!parsed.success) throw new Refusal("OPS_INVALID", `${file} heavy block is invalid: ${z.prettifyError(parsed.error)}`)
    const rules = parsed.data.heavy
    const resources = readHostSettings().resources
    if (resources === undefined) return rules
    const { memoryLimitMb, maxTestWorkers, maxHeavyCommands } = resources
    return {
        ...rules,
        memoryLimitMb: memoryLimitMb ?? rules.memoryLimitMb,
        pageFraction: resources.pageFraction ?? rules.pageFraction,
        ramReserveMb: resources.ramReserveMb ?? rules.ramReserveMb,
        pageBudgetMb: resources.pageBudgetMb ?? rules.pageBudgetMb,
        commitFloorMb: resources.commitReserveMb ?? rules.commitFloorMb,
        sampleIntervalMs: resources.sampleIntervalMs ?? rules.sampleIntervalMs,
        bytesPerLine: resources.bytesPerLine ?? rules.bytesPerLine,
        workload: { ...rules.workload, ...resources.workload },
        testRun: resources.testRun ?? rules.testRun,
        ...(maxTestWorkers === undefined ? {} : { testWorkers: String(Math.min(maxTestWorkers, testWorkerCap(rules))) }),
        ...(maxHeavyCommands === undefined ? {} : { maxHeavyCommands }),
    }
}

/**
 * The disk floor this host keeps and where it is set: settings.yaml `host.diskFloorMb` (core/config/host-settings.ts), the one machine-level place every CLI copy
 * reads, else the `heavy.diskFloorMb` default of .config/resources.yaml. Pure over the settings it is handed.
 */
export const diskFloorOf = (rules: Pick<HeavyRules, "diskFloorMb">, settings: Pick<HostSettings, "diskFloorMb" | "source">): { readonly diskFloorMb: number; readonly source: string } =>
    settings.diskFloorMb === undefined ? { diskFloorMb: rules.diskFloorMb, source: "heavy.diskFloorMb (.config/resources.yaml)" } : { diskFloorMb: settings.diskFloorMb, source: `host.diskFloorMb (${settings.source})` }

/**
 * The heavy rules as they stand now: .config/resources.yaml read again and the host's disk floor laid over it (`diskFloorOf`). A waiting command judges every
 * admission attempt on these, so a floor or a cap the owner changes reaches a command already in the queue. A read that fails keeps `last`.
 */
export const currentHeavyRules = (last: HeavyRules, read: () => HeavyRules = readHeavyRules, settings: () => Pick<HostSettings, "diskFloorMb" | "source"> = readHostSettings): HeavyRules & { readonly diskFloorSource: string } => {
    let rules = last
    try {
        rules = read()
    } catch {
        // .config/resources.yaml mid-write or gone: the rules of the last attempt stand.
    }
    let floor = { diskFloorMb: rules.diskFloorMb, source: "heavy.diskFloorMb (.config/resources.yaml)" }
    try {
        floor = diskFloorOf(rules, settings())
    } catch {
        // settings.yaml unreadable this instant: the liveness default stands for this attempt.
    }
    return { ...rules, diskFloorMb: floor.diskFloorMb, diskFloorSource: floor.source }
}

/**
 * The liveness budget of one heavy command in minutes, or undefined when the kind declares none (the caller's applies): the kind's
 * `timeoutMinutes`, raised for a command that names the number of files it judges to `timeoutMinutesPer1000Files` for each thousand of them, and
 * never below `timeoutMinutes`. It bounds a hung child; it measures no quality, and a command that finishes early is never judged by it.
 */
export const heavyTimeoutMinutes = (rules: HeavyRules, kind: HeavyKind, files?: number): number | undefined => {
    const base = rules.timeoutMinutes[kind]
    if (base === undefined) return undefined
    const rate = rules.timeoutMinutesPer1000Files?.[kind]
    return rate === undefined || files === undefined ? base : Math.max(base, (rate * files) / 1000)
}

/**
 * The environment variable a heavy command's children inherit: the slot ids of the heavy commands they run under, comma-separated. A heavy command a child
 * starts is admitted separately. All ancestors remain charged while the child runs.
 */
export const HEAVY_PARENTS_ENV = parentKey

/** The slot ids of the heavy commands this process runs under (`HEAVY_PARENTS_ENV`). */
const heavyParents = (): string[] => (allocation.getStore() ?? process.env[HEAVY_PARENTS_ENV] ?? "").split(",").filter((id) => id !== "")

/**
 * The host's heavy-command load: `cap` MiB, the MiB the running commands hold
 * (`used`, each its weight, `heavyWeight`) and how many commands run, the host floors held now (the free disk under `heavy.diskFloorMb`), the MiB
 * free now and why, and `pressure` when the command judged (`need` MiB) may not start. The free RAM is shown, never judged.
 */
export interface HostLoad {
    readonly freeMb: number
    readonly cap: number
    readonly used: number
    readonly running: number
    readonly floors: readonly string[]
    /** The MiB a new command may take now: none while a floor holds. */
    readonly free: number
    /** The MiB the command judged needs (its weight, never above `cap`). */
    readonly need: number
    readonly pressure: boolean
    readonly reason: string
}

/** Installed physical memory, limited by the configured host ceiling. */
export const physicalCapMb = (rules: Pick<HeavyRules, "memoryLimitMb">, totalMb: number = Math.floor(totalmem() / 1_048_576)): number => Math.min(rules.memoryLimitMb, Math.round(totalMb / 1024) * 1024)

/**
 * The memory a command of `kind` plans to take, in MB: its kind's heap cap (`heavy.caps`), and for a test run the parent and every worker it is sized to
 * (`testRunSizing`: `heavy.testRun` and `heavy.testWorkers` of the cores, at most `workers` when its caller names them).
 */
export const plannedMb = (rules: HeavyRules, kind: HeavyKind, cores: number = availableParallelism(), workers?: number): number =>
    kind === "test" ? testRunSizing(rules, cores, workers).holdMb : rules.caps[kind].capMb

/** The initial reservation in MiB before the first measurement. */
export const heavyWeight = (rules: HeavyRules, kind: string, cores: number = availableParallelism(), workers?: number): number => {
    if (!(HEAVY_KINDS as readonly string[]).includes(kind)) return 1
    return plannedMb(rules, kind as HeavyKind, cores, workers)
}

/** Every kind with its weight on this host, lightest first: what `host load` prints. */
export const kindWeights = (rules: HeavyRules, cores: number = availableParallelism(), cwd?: string): { readonly kind: HeavyKind; readonly weight: number }[] =>
    HEAVY_KINDS.map((kind) => ({ kind, weight: cwd === undefined ? heavyWeight(rules, kind, cores) : requestMb(rules, kind, cwd, cores, machineWorkers(rules, Math.floor(totalmem() / 1_048_576))) })).sort((left, right) => left.weight - right.weight)

/** What one admission is judged on: the MiB in use, the commands running, the weight and name of the command, the floors held, the free RAM shown. */
export interface Judged {
    readonly used: number
    readonly running?: number
    readonly weight?: number
    readonly budget?: MemoryBudget
    readonly what?: string
    readonly floors?: readonly string[]
    readonly freeMb?: number
    readonly totalMb?: number
}

/**
 * Admission is a sum: a heavy command of weight W starts when `used + W <= cap` (`physicalCapMb`) and no host floor holds (`floors`: the free disk and the free
 * commit, core/resources/host-floors.ts). A request must fit in full. The caller supplies physical memory, commit and disk holds. Each heavy command holds its MiB only while it runs, so a gate that runs several in turn takes each one's
 * as it starts. A running web or api server takes none. Pure.
 */
export const admission = (rules: Pick<HeavyRules, "memoryLimitMb" | "maxHeavyCommands">, judged: Judged): HostLoad & { readonly admits: boolean } => {
    const { used, floors = [], freeMb = 0 } = judged
    const cap = judged.budget?.cap ?? physicalCapMb(rules, judged.totalMb)
    const need = judged.weight ?? 1
    const full = used + need > cap || (judged.budget !== undefined && need > judged.budget.free)
    const limited = rules.maxHeavyCommands !== undefined && judged.running !== undefined && judged.running >= rules.maxHeavyCommands
    const floored = floors.length > 0 || limited
    const inUse = `${String(used)} of ${String(cap)} MiB in use` + (judged.budget === undefined || judged.budget.free >= cap - used ? "" : `, ${String(judged.budget.free)} available after memory reserves`)
    const reasons = [...floors, ...(limited ? [`heavy command limit ${String(rules.maxHeavyCommands)} reached`] : []), ...(full ? [`${inUse}; ${judged.what ?? "the next command"} needs ${String(need)} MiB`] : [])]
    return {
        freeMb,
        cap,
        used,
        running: judged.running ?? 0,
        floors,
        free: floored ? 0 : Math.min(judged.budget?.free ?? cap, Math.max(0, cap - used)),
        need,
        admits: !floored && !full,
        pressure: floored || full,
        reason: reasons.length === 0 ? inUse : reasons.join("; "),
    }
}

/** Runs `work` on the host store (core.sqlite, ledger.ts corePath), the one every checkout and installed CLI of the host resolves. */
const withGovernor = <T>(work: (db: DatabaseSync) => T): T => withCore(work)

const TABLES = `
CREATE TABLE IF NOT EXISTS heavy_slots (
  id TEXT PRIMARY KEY, pid INTEGER NOT NULL, child_pid INTEGER, kind TEXT NOT NULL, label TEXT NOT NULL, cwd TEXT NOT NULL,
  state TEXT NOT NULL, at TEXT NOT NULL);
`

/** Creates the governor's tables, adding the `task` and `weight` columns a store made before them lacks. */
const ensureTables = (db: DatabaseSync): void => {
    db.exec(TABLES)
    const columns = db.prepare("PRAGMA table_info(heavy_slots)").all().map((column) => column.name)
    if (!columns.includes("project_id")) db.exec("ALTER TABLE heavy_slots ADD COLUMN project_id TEXT")
    if (!columns.includes("parent_id")) db.exec("ALTER TABLE heavy_slots ADD COLUMN parent_id TEXT")
    if (!columns.includes("task")) db.exec("ALTER TABLE heavy_slots ADD COLUMN task TEXT")
    if (!columns.includes("page_mb")) db.exec("ALTER TABLE heavy_slots ADD COLUMN page_mb INTEGER")
    if (!columns.includes("weight")) db.exec("ALTER TABLE heavy_slots ADD COLUMN weight INTEGER")
    // The OS start of the holder and of its child, so a kill (`killHeavySlot`) can prove a pid is still the process that took the row.
    if (!columns.includes("pid_start")) db.exec("ALTER TABLE heavy_slots ADD COLUMN pid_start TEXT")
    // When a followed server last did any work (core/resources/server-booking.ts); null on every other row.
    if (!columns.includes("worked_at")) db.exec("ALTER TABLE heavy_slots ADD COLUMN worked_at TEXT")
    if (!columns.includes("child_start")) db.exec("ALTER TABLE heavy_slots ADD COLUMN child_start TEXT")
    // 1 on the row of a probe (`governed`), so the host runs one at a time; a copy that knows no probe writes null and never probes.
    if (!columns.includes("probe")) db.exec("ALTER TABLE heavy_slots ADD COLUMN probe INTEGER")
}

/** A heavy_slots row as a slot. */
const slotOf = (rules: HeavyRules, row: Record<string, unknown>): HeavySlot => ({
    id: String(row.id),
    projectId: typeof row.project_id === "string" ? row.project_id : null,
    pid: Number(row.pid),
    pidStart: typeof row.pid_start === "string" ? row.pid_start : null,
    childPid: row.child_pid === null || row.child_pid === undefined ? null : Number(row.child_pid),
    childStart: typeof row.child_start === "string" ? row.child_start : null,
    parentId: typeof row.parent_id === "string" ? row.parent_id : null,
    workedAt: typeof row.worked_at === "string" ? row.worked_at : null,
    probe: Number(row.probe) === 1,
    kind: String(row.kind),
    label: String(row.label),
    cwd: String(row.cwd),
    task: typeof row.task === "string" ? row.task : null,
    weight: rowWeight(rules, row),
    state: row.state === "running" ? "running" : "waiting",
    at: String(row.at),
    source: "store",
})

/** A running reservation with no MiB marker has an unknown scale and needs to drain before further admission. */
const rowWeight = (rules: HeavyRules, row: { readonly kind?: unknown; readonly weight?: unknown; readonly page_mb?: unknown }): number =>
    row.page_mb === null && row.weight !== null ? rules.memoryLimitMb : typeof row.weight === "number" || typeof row.weight === "bigint" ? Number(row.weight) : heavyWeight(rules, String(row.kind))

/**
 * The page bookings that count: those of the commands that work. A row that waits for a heavy command it started takes no more than it has, and that is in the
 * free RAM and commit readings already; its booking is a second charge for it, and the bookings of many waiting checks held the head of the queue for good.
 */
const bookedPageMb = (db: DatabaseSync, rows: readonly Record<string, unknown>[]): number => {
    const waitedFor = new Set<unknown>(db.prepare("SELECT parent_id FROM heavy_slots WHERE parent_id IS NOT NULL").all().map((row) => row.parent_id))
    return rows.filter((row) => !waitedFor.has(row.id)).reduce((sum, row) => sum + Number(row.page_mb), 0)
}

/** The running commands (live rows) but the `except` ones (the caller's ancestors, which wait on it): how many, and the MiB they hold. */
const inUse = (db: DatabaseSync, rules: HeavyRules, except: ReadonlySet<string> = new Set()): { readonly running: number; readonly used: number; readonly page: number; readonly recent: number } => {
    const rows = db.prepare("SELECT id, kind, weight, page_mb, at FROM heavy_slots WHERE state = 'running'").all().filter((row) => !except.has(String(row.id)))
    const recent = recentMb(rules, rows)
    return { page: bookedPageMb(db, rows), recent, running: rows.length, used: rows.reduce((sum, row) => sum + rowWeight(rules, row), 0) }
}

/** The head of the queue as admission orders it (`tryAcquire`): the commands a running one waits for come first, whenever they asked, then the oldest. Pure. */
export const headOf = <S extends Pick<HeavySlot, "state" | "parentId">>(slots: readonly S[]): S | undefined => {
    const waiting = slots.filter((slot) => slot.state === "waiting")
    return waiting.find((slot) => slot.parentId !== null) ?? waiting[0]
}

/**
 * The host's load now: the MiB the running commands hold against the cap, judged for the head of the queue (its weight and label) when one
 * waits, and the floors held for work in the current folder.
 */
export const hostLoad = (rules: HeavyRules = loadHeavyRules()): HostLoad => {
    const head = headOf(heavySlots(rules))
    const { running, used, page, recent } = withGovernor((db) => inUse(db, rules))
    const freeMb = hostFreeMb()
    const budget = memoryBudget(rules, freeMb, freeCommitMb(), used, page, recent)
    return admission(rules, { used, running, budget, ...(head === undefined ? {} : { weight: head.weight, what: head.label }), floors: heavyFloors(rules, process.cwd()), freeMb })
}

/** One row of the semaphore: a heavy command running (its child's pid once spawned) or waiting for its MiB. */
export interface HeavySlot {
    readonly projectId: string | null
    readonly id: string
    /** The process that holds the row (the CLI that runs the command) and its OS start; null on a row an older copy wrote. */
    readonly pid: number
    readonly pidStart: string | null
    /** The heavy command itself, once spawned, and when: the process the row maps to, which `killHeavySlot` kills. */
    readonly childPid: number | null
    readonly childStart: string | null
    /** The running command that started this one and waits for it; null for one nothing here started. */
    readonly parentId: string | null
    /** When a server under this slot last did any work, once it is followed (core/resources/server-booking.ts); null for any other command. */
    readonly workedAt: string | null
    /** It runs as the host's probe (`governed`): admitted at once to be measured, stopped at `probe.maxSeconds` of resources.yaml. */
    readonly probe: boolean
    readonly source: "store"
    readonly kind: string
    readonly label: string
    readonly cwd: string
    /** The task whose verify the command runs for (`withHeavyBound`), else null. */
    readonly task: string | null
    /** The MiB it holds while it runs (`heavyWeight`). */
    readonly weight: number
    readonly state: "running" | "waiting"
    readonly at: string
}

/** Every slot row of a live process, running first; rows of a process that is gone are dropped on the way. */
export const heavySlots = (rules: HeavyRules = loadHeavyRules()): HeavySlot[] =>
    withGovernor((db) => {
        ensureTables(db)
        const rows = db.prepare("SELECT * FROM heavy_slots ORDER BY state, at").all()
        const live: HeavySlot[] = []
        for (const row of rows) {
            if (!pidAlive(Number(row.pid))) {
                dropDead(db, row, `pid ${String(process.pid)}`)
                continue
            }
            live.push(slotOf(rules, row))
        }
        return live
    })

/**
 * One try for a slot, atomically (withCore runs it under BEGIN IMMEDIATE, so two processes never both take the last MiB). The row joins the
 * queue in order. Descendants take priority, and each pays for its own cost after one exclusive parent credit.
 * Units held by ancestors stay charged. Only the concurrent command count excludes them.
 */
const tryAcquire = (
    slot: Pick<HeavySlot, "id" | "projectId" | "pid" | "pidStart" | "kind" | "label" | "cwd" | "task" | "weight">,
    rules: HeavyRules,
    freeMb: number,
    parents: ReadonlySet<string> = new Set(),
    floors: readonly string[] = [],
    totalMb?: number,
    commitMb: number | null = null,
    pageMb?: number,
    probeFreeMb?: number,
): { readonly load: HostLoad; readonly holders: string[] | null; readonly place: number; readonly probe: boolean } =>
    withGovernor((db) => {
        ensureTables(db)
        for (const row of db.prepare("SELECT id, pid, child_pid, label FROM heavy_slots").all()) if (!pidAlive(Number(row.pid))) dropDead(db, row, `${slot.label} (pid ${String(process.pid)})`)
        db.prepare("INSERT INTO heavy_slots (id, project_id, pid, pid_start, kind, label, cwd, task, weight, page_mb, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'waiting', ?) ON CONFLICT (id) DO NOTHING").run(slot.id, slot.projectId, slot.pid, slot.pidStart, slot.kind, slot.label, slot.cwd, slot.task, slot.weight, now())
        const own = db.prepare("SELECT id, label, pid, at, kind, weight, page_mb, parent_id FROM heavy_slots WHERE state = 'running'").all()
        const parent = [...parents].reverse().map((id) => own.find((row) => row.id === id)).find((row) => row !== undefined)
        const parentId = parent ? String(parent.id) : null
        const weight = slot.weight
        db.prepare("UPDATE heavy_slots SET parent_id = ?, weight = ? WHERE id = ?").run(parentId, weight, slot.id)
        const rows = db.prepare("SELECT id, kind, state, at, parent_id, weight FROM heavy_slots WHERE state = 'waiting' ORDER BY rowid").all()
        const running: Record<string, unknown>[] = own
        const used = running.reduce((sum, row) => sum + rowWeight(rules, row), 0)
        // The commit floor: the planned memory of the commands admitted in the last commitRampSeconds is not in the reading yet, so it is taken off.
        const recent = recentMb(rules, running)
        const page = bookedPageMb(db, own)
        const budget = memoryBudget(rules, freeMb, commitMb, used, page, recent, totalMb, pageMb)
        const commit = commitFloorHeld(commitMb, rules.commitFloorMb ?? COMMIT_FLOOR_MB, weight, recent)
        const ancestors = running.filter((row) => parents.has(String(row.id)))
        const held = ancestors.reduce((sum, row) => sum + rowWeight(rules, row), 0)
        if (held + weight > budget.cap) throw new Refusal(HEAVY_DEFERRED, slot.label + " exceeds host capacity with its ancestors")
        const load = admission(rules, { used, running: running.length - ancestors.length, budget, weight, what: slot.label, floors: [...floors, ...commit], freeMb, ...(totalMb === undefined ? {} : { totalMb }) })
        // A probe starts at once, ahead of the queue and past the sum: the free memory, nothing subtracted, is at least probe.minFreeMb, the floors (disk,
        // commit, the command limit) hold and no other probe runs on the host.
        const limited = rules.maxHeavyCommands !== undefined && running.length - ancestors.length >= rules.maxHeavyCommands
        if (probeFreeMb !== undefined && freeMb >= probeFreeMb && floors.length === 0 && commit.length === 0 && !limited && db.prepare("SELECT 1 FROM heavy_slots WHERE state = 'running' AND probe = 1").get() === undefined) {
            db.prepare("UPDATE heavy_slots SET state = 'running', probe = 1, at = ?, page_mb = ? WHERE id = ?").run(now(), Math.max(0, weight - budget.physical), slot.id)
            return { load: { ...load, reason: `${load.reason}; probed` }, holders: null, place: 0, probe: true }
        }
        // Descendants can release an ancestor. Do not strand them behind a waiting root.
        const nested = rows.filter((row) => row.parent_id !== null)
        const order = nested.length ? [...nested, ...rows.filter((row) => row.parent_id === null)] : rows
        const head = order[0]
        const waiting = new Set(nested.map((row) => row.parent_id))
        const blocked = nested.length > 1 && own.every((row) => waiting.has(row.id) || own.some((child) => child.parent_id === row.id))
        // An expired backfill window must not leave every parent waiting when a nested child fits.
        const windowOpen = head !== undefined && Date.now() - Date.parse(String(head.at)) < (rules.coordinator?.backfillSeconds ?? 0) * 1000
        // The head waits for memory the governor cannot give back: it would not fit even if every running command had ended and returned its whole weight.
        // Commands that fit now do not delay it (what they take, they return), so they pass for as long as that lasts, whatever the window.
        // The commands that started a nested head wait for it, so their weight does not come back first.
        let returned = used
        for (let id: unknown = head?.parent_id ?? null; id !== null;) {
            const row = running.find((one) => one.id === id)
            if (row !== undefined) returned -= rowWeight(rules, row)
            id = row?.parent_id ?? null
        }
        const emptied = memoryBudget(rules, freeMb + returned, commitMb === null ? null : commitMb + returned, used - returned, 0, 0, totalMb, pageMb).free
        // A command that takes more than it reserves makes a head look so while it runs, and a steady supply of them would starve it: at every drainSeconds
        // nothing new passes, what runs ends, and the head starts if the machine alone has room for it. With no command at work (every running row waits for
        // one it started) the reading is the machine alone already: a drain would only hold the queue, so the commands that fit pass at every poll.
        const turn = rules.coordinator?.outside
        const waitedFor = new Set<unknown>([...own, ...rows].map((row) => row.parent_id).filter((id) => id !== null))
        const working = running.some((row) => !waitedFor.has(row.id))
        const waited = head === undefined ? 0 : Date.now() - Date.parse(String(head.at))
        const draining = working && turn !== undefined && waited % ((turn.passSeconds + turn.drainSeconds) * 1000) >= turn.passSeconds * 1000
        const outside = head !== undefined && !draining && Number(head.weight) > emptied
        const canPass = head !== undefined && Number(head.weight) > budget.free && (blocked || windowOpen || outside)
        // If all runnable roots are waiting on descendants and none can fit, unwind
        // the youngest blocked family. A bounded wait also covers external lock inversions.
        if (parent && blocked && nested.at(-1)?.id === slot.id && nested.every((row) => Number(row.weight) > budget.free)) {
            const overCap = nested.every((row) => Number(row.weight) > budget.cap - used)
            // A host can have spare theoretical capacity but all of its page allowance booked by idle parents.
            // Unwind only when the other family could start after this one releases, once startup reservations settle.
            const booked = ancestors.reduce((sum, row) => sum + Number(row.page_mb), 0)
            const after = memoryBudget(rules, freeMb, commitMb, used - held, Math.max(0, page - booked), recent, totalMb, pageMb)
            const unblocks = !windowOpen && recent === 0 && booked > 0 && nested.some((row) => !parents.has(String(row.parent_id)) && Number(row.weight) <= after.free)
            if (overCap || unblocks) throw new Refusal(HEAVY_DEFERRED, slot.label + " deferred to release a blocked parent reservation")
        }
        const next = canPass ? (blocked ? nested : order).find((row) => Number(row.weight) <= budget.free) : head
        if (next?.id !== slot.id || !load.admits) {
            const place = order.findIndex((row) => row.id === slot.id)
            const queued = place <= 0 ? "first in the queue" : `${String(place)} ahead of it in the queue`
            return { load: { ...load, reason: `${load.reason}; ${queued}` }, holders: running.map((row) => `${String(row.label)} (${String(rowWeight(rules, row))} MiB, pid ${String(row.pid)}, since ${String(row.at)})`), place: Math.max(0, place), probe: false }
        }
        db.prepare("UPDATE heavy_slots SET state = 'running', at = ?, page_mb = ? WHERE id = ?").run(now(), Math.max(0, load.need - budget.physical), slot.id)
        return { load, holders: null, place: 0, probe: false }
    })

/** Deletes the row of a holder that is gone and logs it (slot_events). */
const dropDead = (db: DatabaseSync, row: Record<string, unknown>, by: string): void => {
    db.prepare("DELETE FROM heavy_slots WHERE id = ?").run(String(row.id))
    const child = row.child_pid === null || row.child_pid === undefined ? null : Number(row.child_pid)
    logEvent(db, { action: "reclaimed", slot: `heavy ${String(row.id)}`, holder: String(row.label), pid: Number(row.pid), childPid: child, command: String(row.label), by, evidence: `dead: pid ${String(row.pid)} is not alive` })
}

/** Reserve all the MiB actually charged, including the extra cost of a large project. */
export const commitNeedOf = (rules: HeavyRules, kind: string, weight?: unknown): number =>
    (Number.isSafeInteger(Number(weight)) && weight !== null && Number(weight) >= 0 ? Number(weight) : heavyWeight(rules, kind))

const setChild = (id: string, pid: number): void => {
    withGovernor((db) => db.prepare("UPDATE heavy_slots SET child_pid = ?, child_start = ? WHERE id = ?").run(pid, now(), id))
}

/** Books a followed server at what it takes, and records when it last worked; the start of the watch counts as work. */
const bookServer = (id: string, booking: { readonly weight: number; readonly pageMb: number }, worked: boolean | undefined): void => {
    withGovernor((db) => db.prepare("UPDATE heavy_slots SET weight = ?, page_mb = ?, worked_at = CASE WHEN ? OR worked_at IS NULL THEN ? ELSE worked_at END WHERE id = ? AND state = 'running'").run(booking.weight, booking.pageMb, worked === true ? 1 : 0, now(), id))
}

const release = (id: string): void => {
    withGovernor((db) => {
        ensureTables(db)
        db.prepare("DELETE FROM heavy_slots WHERE id = ?").run(id)
    })
}

/**
 * The limits @starci/hfs reads from its environment, from their one owner here: the heap of the ESLint child an app check spawns
 * (`caps.eslint`, as STARCI_ESLINT_HEAP_MB), the heap of the tsc child (`caps.tsc`, as STARCI_TSC_HEAP_MB) and the budget of the boot proof's worker from its spawn (`bootProofTimeoutSeconds`, as
 * STARCI_BOOT_PROOF_TIMEOUT_MS).
 */
export const hfsLimitsEnv = (rules: HeavyRules = loadHeavyRules()): Readonly<Record<string, string>> => ({
    STARCI_ESLINT_HEAP_MB: String(rules.caps.eslint.capMb),
    STARCI_TSC_HEAP_MB: String(rules.caps.tsc.capMb),
    STARCI_BOOT_PROOF_TIMEOUT_MS: String(rules.bootProofTimeoutSeconds * 1000),
    // The ESLint child's liveness budget (heavyTimeoutMinutes), which the rendered CI's lint job outlasts.
    ...(rules.timeoutMinutes.eslint === undefined ? {} : { STARCI_ESLINT_TIMEOUT_MINUTES: String(rules.timeoutMinutes.eslint) }),
    ...(rules.timeoutMinutesPer1000Files?.eslint === undefined ? {} : { STARCI_ESLINT_MINUTES_PER_1000_FILES: String(rules.timeoutMinutesPer1000Files.eslint) }),
})

/** The heap a node tool of `kind` runs under: its cap (`heavy.caps`), a process limit, never an admission rule. */
export const heapFor = (rules: HeavyRules, kind: FixedKind): number => rules.caps[kind].capMb

/** `inherited` NODE_OPTIONS with its `--max-old-space-size` replaced by `mb`. */
const withHeap = (inherited: string, mb: number): string => `${inherited.replaceAll(/--max-old-space-size=\d+/g, "").trim()} --max-old-space-size=${String(mb)}`.trim()

/**
 * A heavy command's run options with its slot: the heap cap, below-normal OS priority, the pid hook and HEAVY_PARENTS_ENV for its children, and,
 * for a test run, the sizing it runs under.
 */
export interface Held {
    readonly options: RunOptions
    readonly rules: HeavyRules
    /** A test run's parent, workers and worker caps. */
    readonly test?: TestRunSizing | undefined
    /** The heap cap the command's node process runs under (a test run's parent), in MB. */
    readonly heapMb?: number | undefined
    /** The RAM free when the command was admitted, in MB. */
    readonly freeMb?: number | undefined
}

/** The most workers a test run takes: `heavy.testWorkers`, a count or a percent of the logical cores, at least one, and one core stays free for the parent. */
export const testWorkerCap = (rules: HeavyRules, cores: number = availableParallelism()): number => {
    const percent = /^(\d{1,3})%$/.exec(rules.testWorkers)?.[1]
    return Math.max(1, Math.min(cores - 1, percent === undefined ? Number(rules.testWorkers) : Math.floor((cores * Number(percent)) / 100)))
}

/** What a test run is sized to: the jest parent's cap, the workers, and the cap of each. */
export interface TestRunSizing {
    /** The jest parent's heap cap and plan, `heavy.testRun.parentMb`. */
    readonly parentMb: number
    readonly workers: number
    /** Each worker's heap cap and the RSS past which jest recycles it (`--workerIdleMemoryLimit`), `heavy.testRun.workerMb`. */
    readonly workerMb: number
    /** What the run plans to take: the parent and every worker. */
    readonly holdMb: number
}

/**
 * The size of a test run, fixed by the rules: the jest parent takes `parentMb`, the workers are min(`testWorkers` of the cores, `maxWorkers`), at
 * least one, each with `workerMb` as its heap. `maxWorkers` is a cap its caller names for a run that can use no more (the jest discovery asks for one).
 */
export const testRunSizing = (rules: HeavyRules, cores: number = availableParallelism(), maxWorkers: number = Number.MAX_SAFE_INTEGER): TestRunSizing => {
    const { parentMb, workerMb } = rules.testRun
    const workers = Math.max(1, Math.min(testWorkerCap(rules, cores), maxWorkers))
    return { parentMb, workers, workerMb, holdMb: parentMb + workers * workerMb }
}

/**
 * The script a test run's parent preloads (`--require`). Jest forks its workers with the parent's environment and flags, so the parent's heap would be
 * every worker's; this gives each fork the worker cap as its heap instead and drops itself from the fork's NODE_OPTIONS.
 */
const WORKER_HEAP_FILE = "starci-jest-worker-heap-1.cjs"
const WORKER_HEAP_SOURCE = `const cp = require("node:child_process")
const mb = Number(process.env.STARCI_WORKER_HEAP_MB)
const ours = /--require[= ](?:"[^"]*starci-jest-worker-heap[^"]*"|\\S*starci-jest-worker-heap\\S*)/g
if (mb > 0) {
  const fork = cp.fork
  cp.fork = function (file, ...rest) {
    const at = rest.findIndex((part) => part !== null && typeof part === "object" && !Array.isArray(part))
    const given = at < 0 ? {} : rest[at]
    const env = given.env ?? process.env
    const kept = (env.NODE_OPTIONS ?? "").replace(/--max-old-space-size=\\d+/g, "").replace(ours, "").trim()
    const options = { ...given, execArgv: (given.execArgv ?? process.execArgv).filter((flag) => !flag.startsWith("--max-old-space-size")), env: { ...env, NODE_OPTIONS: \`\${kept} --max-old-space-size=\${mb}\`.trim() } }
    if (at < 0) rest.push(options)
    else rest[at] = options
    return fork.call(this, file, ...rest)
  }
}
`

/** Writes the preload once and returns its path, slash-separated so NODE_OPTIONS takes it on any host. */
const workerHeapPreload = (): string => {
    const file = join(tmpdir(), WORKER_HEAP_FILE)
    if (!existsSync(file) || readFileSync(file, "utf8") !== WORKER_HEAP_SOURCE) writeFileSync(file, WORKER_HEAP_SOURCE)
    return file.replaceAll("\\", "/")
}

/**
 * The variable naming the workers a test run was admitted with. Jest and vitest get them as `--maxWorkers` (`testWorkerArgs`); a runner the argv does not
 * name (a package's `npm test` running `node --test`) reads it and runs that many spec processes at once, never the cores less one it would take unbounded.
 */
export const TEST_WORKERS_ENV = "STARCI_TEST_WORKERS"

/**
 * The environment a test run's parent takes from its sizing: NODE_OPTIONS with the parent's heap and the preload that gives each worker the worker
 * cap as its heap, STARCI_WORKER_HEAP_MB for it, and TEST_WORKERS_ENV.
 */
export const testRunEnv = (sizing: TestRunSizing, inherited: string, preload: string = workerHeapPreload()): Readonly<Record<string, string>> => ({
    NODE_OPTIONS: `${withHeap(inherited, sizing.parentMb)} --require=${preload}`,
    STARCI_WORKER_HEAP_MB: String(sizing.workerMb),
    [TEST_WORKERS_ENV]: String(sizing.workers),
})

const RUNNER = /^(jest|vitest)(?:\.[cm]?js)?$/

/**
 * The argv of a test runner (jest or vitest, named in the argv) with `--maxWorkers` of the sizing its slot was admitted with and, for jest,
 * `--workerIdleMemoryLimit` at the worker cap (a worker that grows past it is recycled), each unless the argv sets it already. An argv that
 * names neither runner is returned as it is.
 */
export const testWorkerArgs = (argv: readonly string[], held: Held): readonly string[] => {
    const runner = argv.map((part) => RUNNER.exec(basename(part))?.[1]).find((name) => name !== undefined)
    const sizing = held.test
    if (runner === undefined || sizing === undefined) return argv
    const sets = (flag: string): boolean => argv.some((part) => part.startsWith(flag))
    return [...argv, ...(sets("--maxWorkers") ? [] : [`--maxWorkers=${String(sizing.workers)}`]), ...(runner !== "jest" || sets("--workerIdleMemoryLimit") ? [] : [`--workerIdleMemoryLimit=${String(sizing.workerMb)}MB`])]
}

export const HEAVY_DEFERRED = "HEAVY_DEFERRED"


/** The refusal of a heavy command a verify's bound (`withHeavyBound`) stopped in the queue: the host held it, no verdict on the work. */
export const HOST_HELD = "HOST_HELD"

/** The environment variable carrying a verify's queue bound in ms to every process it starts (`withHeavyBound`). */
const HOLD_ENV = "STARCI_HEAVY_HOLD_MS"

/** The environment variable naming the pid whose wait a heavy command's queue time counts toward (`heavyOwner`). */
const OWNER_ENV = "STARCI_HEAVY_OWNER"

/** The environment variable naming the task whose verify a heavy command runs for (`withHeavyBound`). */
const TASK_ENV = "STARCI_HEAVY_TASK"

/** Bound admission time for a command and any children it starts. Restore the caller’s environment on exit. */
export const withHeavyBound = async <T>(holdMs: number, task: string | undefined, work: () => Promise<T>): Promise<T> => {
    const before = { hold: process.env[HOLD_ENV], owner: process.env[OWNER_ENV], task: process.env[TASK_ENV] }
    process.env[HOLD_ENV] = String(holdMs)
    process.env[OWNER_ENV] = before.owner ?? String(process.pid)
    const owned = before.task ?? task
    if (owned !== undefined) process.env[TASK_ENV] = owned
    const restore = (name: string, value: string | undefined): void => {
        if (value === undefined) Reflect.deleteProperty(process.env, name)
        else process.env[name] = value
    }
    try {
        return await work()
    } finally {
        restore(HOLD_ENV, before.hold)
        restore(OWNER_ENV, before.owner)
        restore(TASK_ENV, before.task)
    }
}

/** The pid whose verify a heavy command of this process waits for: the bounding verify's (`withHeavyBound`), else this process's. */
export const heavyOwner = (): number => Number(process.env[OWNER_ENV] ?? process.pid)

/** What one governed command is judged on: the heavy rules, the host's RAM (for its slot count) and the floors. The host's, or a spec's. */
export interface Governed {
    readonly rules: HeavyRules
    readonly freeMb: () => number
    /** The host's physical RAM in MiB, used to calculate capacity; the live host's when absent. */
    readonly totalMb?: number
    /** The host floors held now for a command working in `cwd` under `rules` (core/resources/host-floors.ts); none when absent (a spec's host). */
    readonly floors?: (cwd: string, rules: HeavyRules) => string[]
    /** The rules as they stand now, read again at every admission attempt (`currentHeavyRules`); `rules` throughout when absent. */
    readonly reread?: (last: HeavyRules) => HeavyRules
    /** The host's free commit in MB (`freeCommitMb`), null where the host reports none; no commit floor when absent (a spec's host). */
    readonly commitMb?: () => number | null
    /** Injected pagefile size in MiB for a synthetic host. */
    readonly pageFileMb?: number
    /** The free commit as a running probe is watched with, without blocking (`readCommitMb`); `commitMb` when absent. */
    readonly watchCommitMb?: () => Promise<number | null>
}

/** The host floors held now for work in `cwd`: the free space of its drive under the host's disk floor (`currentHeavyRules`). */
export const heavyFloors = (rules: HeavyRules, cwd: string): string[] => {
    const current = currentHeavyRules(rules, () => rules)
    return floorsHeld({ diskFloorMb: current.diskFloorMb, source: current.diskFloorSource }, readFloors(cwd))
}

const liveHost = (): Governed => {
    const rules = loadHeavyRules()
    return { rules, freeMb: hostFreeMb, commitMb: freeCommitMb, watchCommitMb: readCommitMb, reread: (last) => currentHeavyRules(last), floors: (cwd, now) => floorsHeld({ diskFloorMb: now.diskFloorMb, source: (now as { readonly diskFloorSource?: string }).diskFloorSource }, readFloors(cwd)) }
}

/** How often a waiting command prints its position, so a hook that waits does not look hung. */
const WAIT_LINE_MS = 60_000

/** Keep hook checks separate from the full check that learns and writes app budgets. Never store arbitrary arguments. */
export const coordinatorLabel = (verb: string, args: readonly string[]): string => {
    if (verb !== "app check") return verb
    const hook = ["--profile", "--staged", "--ratchet"].find((flag) => args.includes(flag))
    return hook ? verb + " " + hook : verb
}

const editableCheck = (args: readonly string[]): boolean => !args.some((arg, i) => ["--staged", "--release", "--push-refs", "--explain", "--dry-run"].includes(arg.split("=")[0] ?? "") || (arg === "--env" && args[i + 1] !== "local") || (arg.startsWith("--env=") && arg !== "--env=local"))

/** Whether this process runs on a CI runner: one job on its own machine, so no other command shares it and no queue is kept. */
const onCiRunner = (): boolean => process.env.CI === "true" || process.env.CI === "1"

/** The line a waiting command prints: its place in the first come, first served queue, why it waits (the MiB or a floor) and who runs. Waiting holds nothing. */
export const waitLine = (label: string, place: number, load: Pick<HostLoad, "cap" | "need" | "reason">, holders: readonly string[]): string =>
    `starci: ${label} waits for memory (${String(load.need)} of the ${String(load.cap)} MiB on this host): ${place === 0 ? "first in the queue" : `${String(place)} ahead of it`}; ${load.reason}; running: ${holders.join("; ") || "none"}`

/** The heap-exhaustion signatures of node and jest in a command's output. */
const HEAP_EXHAUSTED = /heap out of memory|ERR_WORKER_OUT_OF_MEMORY|ran out of memory/i

/** The line that names the cause when a command's output shows it ran out of memory: the heap caps it ran under and the RAM free at its admission. Empty otherwise. */
export const oomNote = (output: string, held: Pick<Held, "heapMb" | "freeMb" | "test">): string =>
    HEAP_EXHAUSTED.test(output) && held.heapMb !== undefined
        ? `starci: heap cap ${String(held.heapMb)} MB reached${held.test === undefined ? "" : ` (workers ${String(held.test.workerMb)} MB each)`}; free RAM was ${String(held.freeMb ?? 0)} MB at admission; the caps are in .config/formula/heavy.yaml\n`
        : ""

/** A command's run with the out-of-memory line (`oomNote`) appended to its stderr when it failed; a green run as it is. */
export const withOomNote = <R extends { readonly exitCode: number | null; readonly stdout: string; readonly stderr: string }>(run: R, held: Pick<Held, "heapMb" | "freeMb" | "test">): R =>
    run.exitCode === 0 ? run : { ...run, stderr: `${run.stderr}${oomNote(run.stdout + run.stderr, held)}` }

/**
 * Runs one heavy command (tsc, eslint, a test runner, a build, an npm install, a uat container) under a row of the machine-wide queue (`heavy_slots` in
 * core.sqlite, taken under the store's lock, so admissions are serialised); nothing the harness spawns that is heavy runs any other way (the
 * heavy-sites audit holds it). It holds its weight in MiB (`heavyWeight`) and starts when it heads the queue and those MiB are free
 * (`admission`), else waits in a first come, first served queue, holding nothing, polls every `heavy.pollSeconds` and prints its place, why it waits and
 * the running commands every minute. A test run is sized by `testRunSizing`, any other kind runs under its heap cap (`heapFor`). A wait is recorded as a `heavy-wait` host event and never fails the command: a verify's command (`withHeavyBound`) still in the queue at the verify's bound is refused HOST_HELD, a non-verdict. The child
 * runs below normal priority under its heap caps and inherits HEAVY_PARENTS_ENV with this slot added: a heavy command it starts is admitted on its own,
 * and its ancestors' rows never count against it, so it never waits on them. `options.workers` caps a test run's workers when its caller names a cap. A CI
 * runner keeps no queue: its one job is sized from that runner's own free RAM.
 */
export const withHeavySlot = async <T>(kind: HeavyKind, label: string, cwd: string, options: RunOptions, work: (held: Held) => Promise<T>): Promise<T> => {
    // An install or an npm command writes node_modules and its links: never in a worktree `lane remove` is unlinking (core/worktree/remove-lock.ts).
    if (kind === "install" || kind === "build" || kind === "appBuild") assertNotRemoving(cwd)
    return governed(liveHost(), kind, label, cwd, options, work)
}

/** Source sizes from the index only. A changed index invalidates the sample. Never open source or credentials. */
interface Workload {
    readonly files: number
    readonly bytes: number
    readonly lockBytes: number
}

const sourceTotals = new Map<string, Workload>()
export const workloadAt = (cwd: string, lockOnly: boolean): Workload => {
    if (lockOnly) return { files: 0, bytes: 0, lockBytes: statSync(join(cwd, "package-lock.json"), { throwIfNoEntry: false })?.size ?? 0 }
    const index = captureGitSync(["rev-parse", "--git-path", "index"], cwd)
    const stamp = index.exitCode === 0 ? statSync(resolve(cwd, index.stdout.trim()), { throwIfNoEntry: false })?.mtimeMs : undefined
    const key = `${cwd}:${String(stamp)}`
    const known = sourceTotals.get(key)
    if (known !== undefined && stamp !== undefined) return known
    const result = captureGitSync(["ls-files", "--format=%(objectsize)", "--", "*.ts", "*.tsx", "*.js", "*.jsx", "*.mts", "*.mjs", "*.cts", "*.cjs"], cwd)
    const sizes = result.exitCode === 0 ? result.stdout.split(/\r?\n/u).filter((line) => /^\d+$/u.test(line)).map(Number) : []
    const sample = { files: sizes.length, bytes: sizes.reduce((sum, bytes) => sum + bytes, 0), lockBytes: 0 }
    if (stamp !== undefined) sourceTotals.set(key, sample)
    return sample
}

/** Source-size comparison for diagnostics. The queue uses measured peaks. */
export const estimateMb = (rules: HeavyRules, kind: FixedKind, sample: Workload): number => {
    const cost = rules.workload?.[kind]
    const floor = rules.caps[kind].capMb
    if (cost === undefined) return floor
    const kloc = rules.bytesPerLine === undefined ? 0 : sample.bytes / rules.bytesPerLine / 1000
    return Math.max(floor, Math.ceil(cost.baseMb + sample.files * (cost.perFileMb ?? 0) + kloc * (cost.perKlocMb ?? 0) + sample.lockBytes / 1_048_576 * (cost.perLockMiB ?? 0)))
}

/** Collect workload counters independently of the cold budget. */
const requestCost = (rules: HeavyRules, kind: HeavyKind, cwd: string, cores: number, workers?: number): { readonly mb: number; readonly inputs: Workload } => {
    const cost = kind === "test" ? undefined : rules.workload?.[kind]
    const inputs = cost?.perFileMb || cost?.perKlocMb || cost?.perLockMiB ? workloadAt(cwd, kind === "install") : { files: 0, bytes: 0, lockBytes: 0 }
    return { inputs, mb: plannedMb(rules, kind, cores, workers) }
}

const requestMb = (rules: HeavyRules, kind: HeavyKind, cwd: string, cores: number, workers?: number): number =>
    requestCost(rules, kind, cwd, cores, workers).mb

/** The name `heavy.tools` knows a command by: its program, or `docker-compose-up`, whose work runs in the daemon and not in the client's own tree. */
export const programOf = (argv: readonly string[]): string | undefined =>
    argv[0] !== undefined && basename(argv[0]).replace(/\.exe$/iu, "") === "docker" && argv[1] === "compose" && argv.includes("up") ? COMPOSE_UP : argv[0]
const COMPOSE_UP = "docker-compose-up"

/** The cost with the weight of the program itself (`heavy.tools`), when it is one no heap cap of a kind describes. */
const withToolWeight = <C extends { readonly mb: number }>(rules: HeavyRules, program: string | undefined, cost: C): C => {
    const mb = program === undefined ? undefined : rules.tools?.[basename(program).replace(/\.exe$/iu, "")]
    return mb === undefined ? cost : { ...cost, mb }
}

/** Coordinators use the same SQLite queue without spawning a synthetic child. */
export type CoordinatorKind = "gate" | "batch" | "land" | "check" | "task"
interface CoordinatorPlan {
    readonly parentMb: number
    readonly source?: Pick<Workload, "files" | "bytes"> | undefined
}
export const withCoordinator = async <T>(profile: CoordinatorKind, label: string, cwd: string, work: () => Promise<T>, host: Governed = liveHost(), reservation?: CoordinatorPlan): Promise<T> =>
    governed(host, "build", label, cwd, {}, work, profile, reservation)

/** A test pool is sized to the machine once. Existing work affects admission, never the size of a queued request. */
export const machineWorkers = (rules: HeavyRules, totalMb: number, requested?: number): number => {
    const room = (totalMb - (rules.ramReserveMb ?? 0)) / (rules.coordinator?.safetyFactor ?? 1)
    return Math.max(1, Math.min(requested ?? Infinity, Math.floor((room - rules.testRun.parentMb) / rules.testRun.workerMb)))
}

/** `withHeavySlot` on the given rules and free-RAM reading. */
export const governed = async <T>(host: Governed, kind: HeavyKind, label: string, cwd: string, options: RunOptions, work: (held: Held) => Promise<T>, coordinator?: CoordinatorKind, reservation?: CoordinatorPlan): Promise<T> => {
    const { rules } = host
    const owner = heavyOwner()
    const parents = heavyParents()
    const slotId = `${String(owner)}-${randomBytes(8).toString("hex")}`
    const inherited = options.env?.NODE_OPTIONS ?? process.env.NODE_OPTIONS ?? ""
    const env = { ...options.env, [HEAVY_PARENTS_ENV]: [...parents, slotId].join(",") }
    // The kind's own budget (an install sized for a cold npm ci) replaces the caller's; it runs from the child's spawn, which
    // comes after admission, so time in the queue never counts against it.
    const budget = heavyTimeoutMinutes(rules, kind, options.files)
    const timed = budget === undefined ? options : { ...options, timeoutMs: budget * 60_000 }
    const base: RunOptions = { ...timed, env, priority: constants.priority.PRIORITY_BELOW_NORMAL }
    // The command's process limits: its heap cap in its environment, or a test run's parent, workers and worker caps.
    const totalMb = host.totalMb ?? Math.floor(totalmem() / 1_048_576)
    const workers = kind === "test" ? machineWorkers(rules, totalMb, options.workers) : options.workers
    const plan = rules.coordinator
    const { mb, inputs } = coordinator && plan
        ? { mb: Math.max(plan.baseMb[coordinator], reservation?.parentMb ?? 0), inputs: { files: 0, bytes: 0, lockBytes: 0, ...reservation?.source } }
        : withToolWeight(rules, options.program, requestCost(rules, kind, options.workloadDir ?? cwd, availableParallelism(), workers))
    const pool = kind === "test" ? testRunSizing(rules, availableParallelism(), workers).workers : undefined
    const cacheMode = options.cacheMode ?? "no-cache"
    const profile = onCiRunner() ? undefined : demandFor(options.workloadDir ?? cwd, coordinator ?? kind, label, mb, pool, cacheMode, coordinator ? undefined : plan?.cold)
    // What the client of a daemon takes says nothing of the images the daemon builds, so a measurement never lowers the declared weight.
    let estimate = Math.max(profile?.estimateMb ?? mb, options.program === COMPOSE_UP ? mb : 0)
    const limits = ((): Pick<Held, "test" | "options" | "heapMb"> => {
        if (kind === "test") {
            const sizing = testRunSizing(rules, availableParallelism(), workers)
            const parentMb = Math.max(sizing.parentMb, profile?.heapMb ?? 0)
            const test = { ...sizing, parentMb, holdMb: parentMb + sizing.workerMb * sizing.workers }
            return { test, heapMb: test.parentMb, options: { ...base, env: { ...env, ...testRunEnv(test, inherited) } } }
        }
        const heapMb = Math.max(heapFor(rules, kind), profile?.heapMb ?? 0)
        return { heapMb, options: { ...base, env: { ...env, NODE_OPTIONS: withHeap(inherited, heapMb) } } }
    })()
    // CI skips the local queue. Several runner services may still share a cgroup (heavyRoomMb).
    let charged = estimate
    const execute = async (held: Held, local: boolean, stop?: ProbeStop): Promise<T> => {
        const probe = peakProbe(rules.sampleIntervalMs)
        const before = Date.now()
        let result: unknown
        let completed = false
        let failure = ""
        try {
            if (local && coordinator && parents.length === 0) probe.start(process.pid)
            const onSpawn = (pid: number): void => {
                if (!coordinator) probe.start(pid)
                stop?.spawned(pid)
                held.options.onSpawn?.(pid)
            }
            const value = await allocation.run(env[HEAVY_PARENTS_ENV], () => work({ ...held, options: { ...held.options, onSpawn } }))
            result = value
            completed = true
            // A probe stopped part way: what it answered is the stop's, never the command's.
            if (stop?.reason !== undefined) throw new ProbeStopped(stop)
            return value
        } catch (error) {
            if (error instanceof ProbeStopped) throw error
            failure = String(error)
            if (stop?.reason !== undefined) throw new ProbeStopped(stop)
            throw error
        } finally {
            stop?.end()
            const observed = probe.finish()
            const { peak: hostTreeMb, samples, processes, rootPeak } = observed
            const reply = result
            const container = kind === "uat" && reply !== null && typeof reply === "object" && "containerPeakMb" in reply
            const peak = coordinator ? rootPeak : container ? typeof reply.containerPeakMb === "number" ? reply.containerPeakMb : undefined : hostTreeMb
            if (peak !== undefined) options.onPeakMb?.(peak)
            if (stop !== undefined) stop.peakMb = peak
            if (local) {
                const exit = result !== null && typeof result === "object" ? ("exitCode" in result ? result.exitCode : "status" in result ? result.status : null) : null
                const output = reply !== null && typeof reply === "object" ? [("stderr" in reply ? reply.stderr : ""), ("stdout" in reply ? reply.stdout : "")].join("\n") : ""
                const stopped = stop?.reason
                const rejected = !completed || stopped !== undefined || (reply !== null && typeof reply === "object" && "ok" in reply && reply.ok === false)
                const code = stopped !== undefined ? null : typeof exit === "number" ? exit : typeof reply === "number" ? reply : !rejected && coordinator ? 0 : null
                const oom = code !== 0 && stopped === undefined && HEAP_EXHAUSTED.test(failure + output)
                const parentRunId = parents.at(-1)
                const data: MemorySample = {
                    runId: slotId, failed: rejected || (code !== null && code !== 0), ...(parentRunId ? { parentRunId } : {}),
                    ...(profile ? { projectId: profile.project, job: profile.key, cacheMode } : {}), oom,
                    ...(!coordinator && kind !== "test" ? { sourceEstimateMb: estimateMb(rules, kind, inputs) } : {}),
                    kind: coordinator ?? kind, folder: basename(options.workloadDir ?? cwd), inputs, workers: held.test?.workers ?? null, estimateMb: estimate, reservedMb: charged,
                    peakMb: peak ?? null, deltaMb: peak === undefined ? null : peak - estimate,
                    deltaPercent: peak === undefined ? null : Math.round(1000 * (peak - estimate) / estimate) / 10,
                    elapsedMs: Date.now() - before, exitCode: code,
                    measurement: peak === undefined ? "unmeasured" : coordinator ? "root-rss" : container ? "cgroup-peak" : "tree-rss",
                    scope: !coordinator ? "command" : parents.length > 0 ? "nested" : "shared" in observed ? "shared" : "coordinator",
                    hostTreeMb: hostTreeMb ?? null, samples, processesAtPeak: processes,
                    ...(stop === undefined ? {} : { probe: stopped ?? "finished" }),
                }
                withGovernor((db) => {
                    // A probe stopped part way books its peak so far with the probe's margin, as a first estimate only (memory-history.ts recordPartial).
                    if (stop !== undefined && stopped !== undefined) {
                        const booked = stop.bookingMb()
                        const nextMb = profile && booked !== undefined ? recordPartial(db, profile, booked) : booked
                        db.prepare("INSERT INTO host_events (at, kind, subject, data_json) VALUES (?, 'heavy-memory', ?, ?)").run(now(), data.kind, JSON.stringify({ ...data, nextMb }))
                        return
                    }
                    // A command that ends before three samples has no true peak. Unrecorded it would keep its cold weight for good, so it is recorded as the most a run that short is given.
                    const short = !coordinator && !container && samples < 3 && data.elapsedMs <= (plan?.shortRun?.maxMs ?? -1) ? plan?.shortRun : undefined
                    const success = !rejected && code === 0 && (container || short !== undefined || samples >= 3) && data.scope !== "shared"
                    const measuredMb = short === undefined ? data.peakMb : Math.max(data.peakMb ?? 0, Math.min(short.mb, estimate))
                    const nextMb = profile && plan ? recordDemand(db, profile, { success, oom, peakMb: measuredMb, heapMb: coordinator ? mb : held.heapMb ?? 0 }, plan.safetyFactor, plan.historySize) : undefined
                    db.prepare("INSERT INTO host_events (at, kind, subject, data_json) VALUES (?, 'heavy-memory', ?, ?)").run(now(), data.kind, JSON.stringify({ ...data, nextMb }))
                })
                if (profile && parents.length === 0 && label === "app check" && coordinator === "check" && editableCheck(process.argv)) syncMemory(profile)
            }
        }
    }
    if (onCiRunner()) return execute({ rules, freeMb: host.freeMb(), ...limits }, false)
    const task = process.env[TASK_ENV] ?? null
    const ancestors = new Set(parents)
    // The MiB it holds: its kind's planned memory in MiB, a test run's from the workers it is sized to.
    const ceiling = memoryBudget(rules, totalMb, host.commitMb?.() == null ? null : Infinity, 0, 0, 0, totalMb, host.pageFileMb).free
    if (estimate > ceiling) throw new Refusal(HEAVY_DEFERRED, `${label} requires ${String(estimate)} MiB, host capacity ${String(ceiling)}`)
    let slot = { id: slotId, projectId: profile?.project ?? null, pid: process.pid, pidStart: new Date(selfStartMs()).toISOString(), kind: coordinator ?? kind, label, cwd, task, weight: estimate }
    // A command nothing measured is probed (`probe` of resources.yaml): admitted at once while the host has room for it to be measured, stopped at the probe's limit.
    // Never a coordinator, a server, a compose up, a command whose stop leaves work behind it (options.restartable) or a kind probe.kinds leaves out.
    const probing = rules.probe !== undefined && profile?.unmeasured === true && rules.probe.kinds.some((one) => one === kind) && coordinator === undefined && options.server !== true && options.program !== COMPOSE_UP && options.restartable !== false
    const holdMs = Math.min(Number(process.env[HOLD_ENV] ?? Infinity), parents.length && plan ? plan.nestedWaitSeconds * 1000 : Infinity)
    let live = rules
    const admit = async (started: number, asProbe: boolean, lastLineAt: number | null): Promise<{ readonly load: HostLoad; readonly waited: boolean; readonly probe: boolean }> => {
        // Re-judged at every poll: the rules as they stand now (the host's disk floor and the caps, read again), the running count and the floors now.
        live = host.reread?.(live) ?? live
        const tried = tryAcquire(slot, live, host.freeMb(), ancestors, host.floors?.(cwd, live) ?? [], host.totalMb, host.commitMb?.() ?? null, host.pageFileMb, asProbe ? live.probe?.minFreeMb : undefined)
        const { load } = tried
        if (tried.holders === null) return { load, waited: lastLineAt !== null, probe: tried.probe }
        if (Number.isFinite(holdMs) && Date.now() - started >= holdMs) {
            release(slot.id)
            withGovernor((db) => db.prepare("INSERT INTO host_events (at, kind, subject, data_json) VALUES (?, 'heavy-wait', ?, ?)").run(now(), label, JSON.stringify({ kind, cwd, waitedMs: Date.now() - started, pid: process.pid, owner, task, held: true })))
            throw new Refusal(HOST_HELD, `${label} waited ${String(Math.round((Date.now() - started) / 60_000))} min in the heavy queue, past its verify's bound of ${String(Math.round(holdMs / 60_000))} min (${load.reason}): the host held it, nothing judged the work; no verdict, no try spent, it is verified again once a slot frees`, EXIT_HOST_HELD)
        }
        const due = lastLineAt === null || Date.now() - lastLineAt >= WAIT_LINE_MS
        if (due) process.stderr.write(`${waitLine(label, tried.place, load, tried.holders)}\n`)
        await sleep(rules.pollSeconds * 1000)
        return admit(started, asProbe, due ? Date.now() : lastLineAt)
    }
    // One pass through the queue and one run; the wait of each pass is its own, so the time a stopped probe ran never counts against a verify's bound.
    const pass = async (asProbe: boolean): Promise<T> => {
        const started = Date.now()
        let admitted: { readonly load: HostLoad; readonly waited: boolean; readonly probe: boolean }
        try {
            admitted = await admit(started, asProbe, null)
        } catch (error: unknown) {
            release(slot.id)
            throw error
        }
        const { load, waited } = admitted
        charged = load.need
        if (waited) {
            const waitedMs = Date.now() - started
            withGovernor((db) => db.prepare("INSERT INTO host_events (at, kind, subject, data_json) VALUES (?, 'heavy-wait', ?, ?)").run(now(), label, JSON.stringify({ kind, cwd, waitedMs, pid: process.pid, owner, task })))
        }
        const stop = admitted.probe && live.probe !== undefined ? probeStop(live.probe, live.commitFloorMb ?? COMMIT_FLOOR_MB, rules.pollSeconds, host.watchCommitMb ?? (() => Promise.resolve(host.commitMb?.() ?? null)), ceiling) : undefined
        let unfollow = (): void => undefined
        try {
            const onSpawn = (pid: number): void => {
                setChild(slot.id, pid)
                if (options.server === true && plan?.server !== undefined) {
                    const { server } = plan
                    const taken = { weight: load.need, pageMb: Number(withGovernor((db) => db.prepare("SELECT page_mb FROM heavy_slots WHERE id = ?").get(slot.id))?.page_mb ?? 0) }
                    unfollow = followServer(pid, server, ({ treeMb, worked }) => { bookServer(slot.id, serverBooking(taken, treeMb, server.margin), worked) })
                }
                options.onSpawn?.(pid)
            }
            // A probe's own stop must take its whole tree: elsewhere than Windows that needs the child to lead its process group, which a deadline gives it.
            // The deadline lies a minute past the stop, so the stop, never the deadline, ends a probe at its limit.
            const deadline = stop === undefined || limits.options.timeoutMs !== undefined ? {} : { timeoutMs: stop.limitMs + PROBE_DEADLINE_SLACK_MS }
            return await execute({ options: { ...limits.options, ...deadline, onSpawn }, rules, freeMb: load.freeMb, heapMb: limits.heapMb, test: limits.test }, true, stop)
        } finally {
            unfollow()
            release(slot.id)
        }
    }
    const runs = async (asProbe: boolean): Promise<T> => {
        let stopped: ProbeStop
        try {
            return await pass(asProbe)
        } catch (error: unknown) {
            if (!(error instanceof ProbeStopped)) throw error
            stopped = error.stop
        }
        // Stopped at the probe's limit or the commit floor: it goes back to the queue and runs for real, booked at its peak so far times the margin.
        const booked = stopped.bookingMb() ?? estimate
        const why = stopped.reason === "commit" ? "the free commit fell under heavy.commitFloorMb" : `the probe's limit of ${String(stopped.limitMs / 1000)} s`
        process.stderr.write(`starci: ${label} ran as a probe until ${why} (peak ${stopped.peakMb === undefined ? "unmeasured" : `${String(stopped.peakMb)} MiB`}); it runs again, booked at ${String(booked)} MiB\n`)
        estimate = booked
        charged = booked
        slot = { ...slot, weight: booked }
        return runs(false)
    }
    return runs(probing)
}

/** How long past a probe's limit the deadline of its child lies (`governed`): the deadline only makes the child lead its process group. */
const PROBE_DEADLINE_SLACK_MS = 60_000

/** Why a probe was stopped: its limit (`probe.maxSeconds` of resources.yaml) or the free commit under `heavy.commitFloorMb`. */
type StopReason = "time" | "commit"

/** What a run its probe stop ended throws, past whatever the command answered: the stop, with the reason, the peak it reached and the booking it leaves. */
class ProbeStopped extends Error {
    public constructor(public readonly stop: ProbeStop) {
        super(`stopped as a probe: ${stop.reason ?? "time"}`)
    }
}

/** The stop of one probe: armed at its first spawn, it kills every process tree the run spawned at its limit, or once the free commit is under the floor. */
interface ProbeStop {
    readonly limitMs: number
    readonly reason: StopReason | undefined
    /** The run's peak, set once it ended. */
    peakMb: number | undefined
    /** What its run is booked at when queued again: its peak times the margin, never above what the host can give; undefined without a peak. */
    readonly bookingMb: () => number | undefined
    readonly spawned: (pid: number) => void
    readonly end: () => void
}

/** Kills the process tree of `pid` this process started; where no group leads it, the process itself. */
const stopTree = (pid: number): void => {
    if (killPidTree(pid)) return
    try {
        process.kill(pid, "SIGKILL")
    } catch {
        // It ended on its own between the check and the kill.
    }
}

/**
 * The stop of a probe (`probe` of resources.yaml): at `maxSeconds` after its first spawn every tree it spawned is killed, its own and nothing else; the free commit is read
 * every `pollSeconds` without blocking, and under `commitFloorMb` (past it Windows gives no process any more memory) it is killed too. No free RAM stop: a
 * probe that grows past minFreeMb may take the RAM and the page file. `capMb` bounds the booking it leaves at what the host can give at all.
 */
const probeStop = (rules: NonNullable<HeavyRules["probe"]>, commitFloorMb: number, pollSeconds: number, commitMb: () => Promise<number | null>, capMb: number): ProbeStop & { readonly kill: (why: StopReason) => void } => {
    const pids: number[] = []
    const limitMs = rules.maxSeconds * 1000
    let reason: StopReason | undefined
    let timer: NodeJS.Timeout | undefined
    let watch: NodeJS.Timeout | undefined
    let reading = false
    const kill = (why: StopReason): void => {
        if (reason !== undefined) return
        reason = why
        for (const pid of pids) stopTree(pid)
    }
    const check = async (): Promise<void> => {
        if (reading) return
        reading = true
        try {
            const free = await commitMb()
            if (free !== null && free < commitFloorMb) kill("commit")
        } finally {
            reading = false
        }
    }
    const stop = {
        limitMs,
        get reason(): StopReason | undefined { return reason },
        peakMb: undefined as number | undefined,
        bookingMb: (): number | undefined => (stop.peakMb === undefined ? undefined : Math.min(capMb, Math.ceil(stop.peakMb * rules.margin))),
        kill,
        spawned: (pid: number): void => {
            pids.push(pid)
            if (reason !== undefined) stopTree(pid)
            if (timer !== undefined) return
            timer = setTimeout(() => { kill("time") }, limitMs)
            watch = setInterval(() => { void check() }, pollSeconds * 1000)
        },
        end: (): void => {
            clearTimeout(timer)
            clearInterval(watch)
        },
    }
    return stop
}

/** Megabytes as gigabytes with one decimal ("2.6 GB"), the unit every hold reason speaks in. */
export const gb = (mb: number): string => `${(mb / 1024).toFixed(1).replace(/\.0$/, "")} GB`

/** An ISO time as the short UTC clock a hold reason names ("21:02Z"); the date too when it is not today. */
export const clockOf = (at: string): string => {
    const date = new Date(at)
    if (Number.isNaN(date.getTime())) return at
    const clock = `${date.toISOString().slice(11, 16)}Z`
    return date.toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10) ? clock : `${date.toISOString().slice(0, 10)} ${clock}`
}

/** Why a heavy command of `weight` (named `what`) is not admitted now, in one short clause (the MiB, or a floor); undefined when it would be admitted. */
export const heldWhy = (rules: HeavyRules, used: number, floors: readonly string[] = [], weight = 1, what?: string): string | undefined => {
    const judged = admission(rules, { used, floors, weight, ...(what === undefined ? {} : { what }) })
    return judged.admits ? undefined : judged.reason
}

/** Per-command estimates and observations. Never persist command arguments, environment or child output. */
interface MemorySample {
    readonly failed?: boolean
    readonly runId?: string
    readonly parentRunId?: string
    readonly projectId?: string
    readonly job?: string
    readonly cacheMode?: "cache" | "no-cache" | "unknown"
    readonly nextMb?: number
    readonly sourceEstimateMb?: number
    readonly oom?: boolean
    readonly inputs: Workload
    readonly workers: number | null
    readonly kind: HeavyKind | CoordinatorKind
    readonly folder: string
    readonly estimateMb: number
    readonly reservedMb: number
    readonly peakMb: number | null
    readonly deltaMb: number | null
    readonly deltaPercent: number | null
    readonly elapsedMs: number
    readonly exitCode: number | null
    readonly samples?: number
    readonly processesAtPeak?: number
    readonly hostTreeMb?: number | null
    readonly scope?: "coordinator" | "nested" | "shared" | "command"
    readonly measurement: "root-rss" | "cgroup-peak" | "tree-rss" | "unmeasured" | "largest-node" | "jest-proxy"
}

/** Recent local commands, newest first. */
export const memorySamples = (limit = 12): (MemorySample & { readonly at: string })[] =>
    withGovernor((db) => db.prepare("SELECT at, data_json FROM host_events WHERE kind = 'heavy-memory' ORDER BY rowid DESC LIMIT ?").all(limit).map((row) => ({ at: String(row.at), ...JSON.parse(String(row.data_json)) as MemorySample })))

/** Units available from RAM and from a separate host-wide allowance for commit-backed overflow. */
interface MemoryBudget {
    readonly cap: number
    readonly physical: number
    readonly free: number
}

const recentMb = (rules: HeavyRules, rows: readonly { readonly at?: unknown; readonly kind?: unknown; readonly weight?: unknown; readonly page_mb?: unknown }[]): number => {
    const from = Date.now() - (rules.commitRampSeconds ?? COMMIT_RAMP_SECONDS) * 1000
    return rows.filter((row) => Date.parse(String(row.at)) >= from).reduce((total, row) => total + commitNeedOf(rules, String(row.kind), rowWeight(rules, row)), 0)
}

/** F and C are already net of resident and committed work. Subtract only startup promises during the ramp. */
export const memoryBudget = (rules: HeavyRules, freeMb: number, commitMb: number | null, used: number, page: number, recent: number, totalMb?: number, pageMb: number = pageFileMb()): MemoryBudget => {
    const available = (mb: number): number => Math.max(0, Math.floor(mb))
    const extra = commitMb === null ? 0 : available(Math.min(rules.pageBudgetMb ?? 0, pageMb * rules.pageFraction))
    const cap = Math.min(rules.memoryLimitMb, physicalCapMb(rules, totalMb) + extra)
    const physical = available(freeMb - (rules.ramReserveMb ?? 0) - recent)
    const commit = commitMb === null ? Infinity : available(commitMb - (rules.commitFloorMb ?? COMMIT_FLOOR_MB) - recent)
    const free = Math.max(0, Math.min(cap - used, physical + Math.max(0, extra - page), commit))
    return { cap, physical, free }
}

/** The caller divides the available MiB by its own process cap. Admission rechecks the complete request. */
export const parallelRoomMb = (rules: HeavyRules, freeMb: number, used: number, running: number, totalMb?: number, commitMb: number | null = null, page = 0, recent = 0): number => {
    const budget = memoryBudget(rules, freeMb, commitMb, used, page, recent, totalMb)
    if (running >= (rules.maxHeavyCommands ?? Infinity)) return 0
    return budget.free
}

/** The room a family sees before dispatch, including live parent reservations. */
export const heavyRoomMb = (host: Governed = liveHost()): number => {
    const { used, running, page, recent } = onCiRunner() ? { used: 0, running: 0, page: 0, recent: 0 } : withGovernor((db) => {
        ensureTables(db)
        return inUse(db, host.rules)
    })
    const room = parallelRoomMb(host.rules, host.freeMb(), used, running, host.totalMb, host.commitMb?.() ?? null, page, recent)
    return onCiRunner() && process.platform === "linux" ? cgroupRoomMb(room) : room
}

/** The MiB the running heavy commands hold now, from the governor's store (live rows only after `heavySlots`). */
export const heavyUnitsInUse = (rules: HeavyRules = loadHeavyRules()): number =>
    withGovernor((db) => {
        ensureTables(db)
        return inUse(db, rules).used
    })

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

/** How far a recorded start may sit from the OS's reading of it and still be the same process (the child's is stamped right after its spawn). */
const START_MATCH_MS = 2000

/**
 * The last resort on a heavy slot (`starci slot kill heavy <id>`): kills the process tree of the heavy command the row maps to (its child, else its
 * holder while nothing is spawned yet) and deletes the row, logged in slot_events. Refused HEAVY_SLOT_UNKNOWN for no such row of the store, SLOT_KILL_UNPROVEN when the row records no start to match, and SLOT_KILL_REUSED when the pid now runs a process
 * started at another time. A holder already gone is not killed: its row is reclaimed. Dry unless `execute`; `startOf`, `alive` and `kill` are seams.
 */
export const killHeavySlot = (
    id: string,
    given: { readonly execute: boolean; readonly by: string; readonly startOf: (pid: number) => number | null; readonly alive?: (pid: number) => boolean; readonly kill?: (pid: number) => boolean },
    rules: HeavyRules = loadHeavyRules(),
): HeavyKill => {
    const alive = given.alive ?? pidAlive
    const row = withGovernor((db) => {
        ensureTables(db)
        const found = db.prepare("SELECT * FROM heavy_slots WHERE id = ?").get(id)
        return found === undefined ? undefined : slotOf(rules, found)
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
            withGovernor((db) => {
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
    withGovernor((db) => {
        ensureTables(db)
        db.prepare("DELETE FROM heavy_slots WHERE id = ?").run(id)
        logEvent(db, { action: "killed", slot: `heavy ${id}`, holder: row.label, pid: row.pid, childPid: row.childPid, command: row.label, by: given.by, evidence: `killed the process tree of pid ${String(target)}: ${evidence}` })
    })
    return { ...base, evidence, killed: true, reclaimedOnly: false }
}
