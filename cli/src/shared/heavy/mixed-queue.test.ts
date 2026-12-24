// The queue older CLI copies and this one share: whatever the order they came in, something starts for as long as something fits.
import assert from "node:assert/strict"
import test from "node:test"
import { withCore } from "../state/store.js"
import type { Machine } from "./host.js"
import { JAM_RUNNING, JAM_WAITING, OLDER, olderBudget } from "./older-queue-fixture.js"
import type { OlderRules } from "./older-queue-fixture.js"
import { heavySlots } from "./pool.js"
import { ownStore, rulesOf, virtualHost } from "./virtual-host-fixture.js"
import type { Job, VirtualHost } from "./virtual-host-fixture.js"

const store = ownStore("starci-mixed-")
test.after(store.remove)

const GB = 1024
const POLL_SECONDS = 20
const BACKFILL_SECONDS = 120
/** What a row may wait beside room it fits in while nothing works: its copy's poll, and one of each copy whose sums had to change first. */
const GRACE_SECONDS = 4 * POLL_SECONDS

const EVERY = 60

const RealDate = Date

/** An older copy reads the clock itself, so the clock of the whole process is the virtual host's for as long as `work` runs. */
const onClockOf = async <T>(nowMs: () => number, work: () => Promise<T>): Promise<T> => {
    globalThis.Date = class extends RealDate {
        constructor(...given: [] | [number | string]) {
            super(...(given.length === 0 ? [nowMs()] : given) as [number])
        }
        static override now(): number {
            return nowMs()
        }
    } as DateConstructor
    try {
        return await work()
    } finally {
        globalThis.Date = RealDate
    }
}

interface Mixed {
    readonly host: VirtualHost
    /** One command of an older copy of `version`. */
    readonly older: (version: string, name: string, job: Job) => Promise<void>
    /** The commands of either copy that run now, by name. */
    readonly running: ReadonlyMap<string, number>
    readonly started: string[]
    /** What an older copy, and this one, counts as free now. */
    readonly free: () => { readonly older: number; readonly newer: number }
}

/** A host both ages work on; `floorMb` is the commit floor of this copy, the older ones keep 4 GiB. What a command books it takes at once, a coordinator nothing; `outsideMb` is taken by programs the pool does not know. */
const mixedHost = (given: { readonly totalMb?: number; readonly outsideMb?: () => number; readonly pageMb?: number; readonly floorMb?: number } = {}): Mixed => {
    const { totalMb = 48 * GB, outsideMb = () => 0, pageMb = 32 * GB, floorMb = 4 * GB } = given
    const running = new Map<string, number>()
    const started: string[] = []
    const idle = new Set<string>()
    const taken = (): number => [...running].reduce((sum, [name, mb]) => sum + (idle.has(name) ? 0 : mb), 0)
    const machine: Partial<Machine> = { totalMb, pageFileMb: () => pageMb, freeMb: () => Math.max(0, totalMb - outsideMb() - taken()), commitMb: () => totalMb + pageMb - outsideMb() - taken() }
    const rules = rulesOf({ commitRampSeconds: 0, pollSeconds: POLL_SECONDS, backfillSeconds: BACKFILL_SECONDS, ramLimitMb: totalMb, pageLimitMb: pageMb, commitFloorMb: floorMb })
    const host = virtualHost({ rules: () => rules, ...machine })
    heavySlots(rules, host.machine)
    withCore((db) => db.prepare("DELETE FROM heavy_slots").run())
    const olderRules: OlderRules = { memoryLimitMb: totalMb + pageMb, ramReserveMb: 0, pageBudgetMb: pageMb, pageFraction: 1, commitFloorMb: 4 * GB, commitRampSeconds: 0, coordinator: { backfillSeconds: BACKFILL_SECONDS, outside: { passSeconds: 600, drainSeconds: 120 } } }
    const read = (): { readonly freeMb: number; readonly commitMb: number | null } => ({ freeMb: host.machine.freeMb(), commitMb: host.machine.commitMb() })
    const runs = async (name: string, job: Job): Promise<void> => {
        started.push(name)
        running.set(name, job.mb)
        if (job.inside !== undefined) idle.add(name)
        try {
            await (job.inside?.() ?? host.sleep(job.seconds ?? 60))
        } finally {
            running.delete(name)
            idle.delete(name)
        }
    }
    const older = async (version: string, name: string, job: Job): Promise<void> => {
        const tries = OLDER[version]
        assert.ok(tries !== undefined)
        const slot = { id: name, projectId: null, pid: process.pid, pidStart: new Date(0).toISOString(), kind: job.inside === undefined ? "build" : "task", label: name, cwd: process.cwd(), task: null, weight: job.mb }
        const { freeMb, commitMb } = read()
        let tried = tries(slot, olderRules, freeMb, new Set(job.parents), [], totalMb, commitMb, pageMb)
        while (tried.holders !== null) {
            await host.sleep(POLL_SECONDS)
            const now = read()
            tried = tries(slot, olderRules, now.freeMb, new Set(job.parents), [], totalMb, now.commitMb, pageMb)
        }
        try {
            await runs(name, job)
        } finally {
            withCore((db) => db.prepare("DELETE FROM heavy_slots WHERE id = ?").run(name))
        }
    }
    const free = (): { readonly older: number; readonly newer: number } => {
        const rows = heavySlots(rules, host.machine).filter((row) => row.state === "running")
        const { freeMb, commitMb } = read()
        const used = rows.reduce((sum, row) => sum + row.weight, 0)
        const pageBooked = withCore((db) => Number(db.prepare("SELECT COALESCE(SUM(page_mb), 0) AS mb FROM heavy_slots WHERE state = 'running'").get()?.mb))
        return { older: olderBudget(olderRules, freeMb, commitMb, used, pageBooked, 0, totalMb, pageMb).free, newer: olderBudget({ ...olderRules, commitFloorMb: floorMb }, freeMb, commitMb, used, 0, 0, totalMb, pageMb).free }
    }
    return { host: { ...host, job: (name, job) => host.job(name, { ...job, inside: () => runs(name, job) }) }, older, running, started, free }
}

/** Fails once a row waits beside room it fits in while nothing works, for longer than the grace. Ends when `done` does. */
const watched = async (mixed: Mixed, work: Promise<unknown>, limitSeconds = 6 * 3600): Promise<void> => {
    let over = false
    const end = work.finally(() => { over = true })
    let stuckSince: number | undefined
    const watch = async (): Promise<void> => {
        for (;;) {
            await mixed.host.sleep(POLL_SECONDS)
            if (over) return
            const rows = heavySlots(mixed.host.machine.rules(), mixed.host.machine)
            const waiting = rows.filter((row) => row.state === "waiting")
            const working = rows.some((row) => row.state === "running" && !waiting.some((one) => one.parentId === row.id) && !rows.some((one) => one.parentId === row.id))
            const free = Math.min(mixed.free().older, mixed.free().newer)
            const fits = waiting.filter((row) => row.weight <= free)
            stuckSince = working || fits.length === 0 ? undefined : stuckSince ?? mixed.host.seconds()
            const say = (): string => `${rows.map((row) => `${row.label} ${row.state} ${String(row.weight)}`).join(", ")}; ${JSON.stringify(mixed.free())} free at ${String(mixed.host.seconds())} s`
            assert.ok(stuckSince === undefined || mixed.host.seconds() - stuckSince <= GRACE_SECONDS, `nothing works and ${fits.map((row) => row.label).join(", ")} would fit: ${say()}`)
            assert.ok(mixed.host.seconds() < limitSeconds, `not over after ${String(limitSeconds)} s: ${say()}`)
        }
    }
    await Promise.all([watch(), end])
}

const orders = <T>(items: readonly T[]): T[][] => (items.length < 2 ? [[...items]] : items.flatMap((item, at) => orders(items.filter((_, other) => other !== at)).map((rest) => [item, ...rest])))

for (const version of Object.keys(OLDER)) {
    void test(`beside ${version}: a large nested row of this copy and ten nested ones of an older copy, on what a busy host has left, all run`, async () => {
        // The stop of 2026-12-24, 07:11: an appBuild of 12,288 MB at the head with about 15,900 MB to have, and nothing heavy ran for five minutes.
        const mixed = mixedHost({ outsideMb: () => 80 * GB - 4 * GB - 15_900 - 10 * 1024 })
        await onClockOf(mixed.host.machine.nowMs, async () => {
            const checks = Array.from({ length: 10 }, (_, at) => mixed.older(version, `older check ${String(at)}`, { mb: 384, inside: () => mixed.older(version, `older eslint ${String(at)}`, { mb: 7177, seconds: 90, parents: [`older check ${String(at)}`] }) }))
            const ours = mixed.older(version, "older slot run", { mb: 1024, inside: () => mixed.host.job("our appBuild", { mb: 12_288, seconds: 90, parents: ["older slot run"] }) })
            await watched(mixed, Promise.all([ours, ...checks]))
        })
        assert.equal(mixed.started.length, 22)
    })

    void test(`beside ${version}: a row of this copy that fits their floor and not its own holds none of theirs, nor the smaller ones of its own`, async () => {
        // The numbers of 2026-12-24, 07:16: 19,710 MiB of free commit, floors of 4 and 8 GiB, and coordinators that all wait.
        let outsideMb = 80 * GB - 19_710
        const mixed = mixedHost({ outsideMb: () => outsideMb, floorMb: 8 * GB })
        await onClockOf(mixed.host.machine.nowMs, async () => {
            const under = (name: string, run: (parent: string) => Promise<void>): Promise<void> => mixed.older(version, `caller of ${name}`, { mb: 1024, inside: () => run(`caller of ${name}`) })
            const ours = (name: string, mb: number): Promise<void> => under(name, (parent) => mixed.host.job(name, { mb, parents: [parent] }))
            const all = [ours("our 12288", 12_288)]
            await mixed.host.sleep(300)
            all.push(ours("our 8192", 8192), ours("our 1731", 1731), ...[2400, 3000].map((mb) => under(`older ${String(mb)}`, (parent) => mixed.older(version, `older ${String(mb)}`, { mb, parents: [parent] }))))
            const rest = Promise.all(all)
            const watch = watched(mixed, rest)
            await mixed.host.sleep(600)
            assert.deepEqual(mixed.started.filter((name) => !name.startsWith("caller")).toSorted((left, right) => left.localeCompare(right)), ["older 2400", "older 3000", "our 1731", "our 8192"])
            outsideMb = 40 * GB
            await watch
        })
        assert.ok(mixed.started.includes("our 12288"))
    })

    void test(`beside ${version}: whatever the order of nested and root rows, large and small, of both copies, something starts while something fits`, async () => {
        const kinds = ["older nested large", "older nested small", "older root", "our nested large", "our nested small", "our root"]
        // Every sixtieth of the 720 orders: each kind comes first twice.
        for (const order of orders(kinds).filter((_, at) => at % EVERY === 0)) {
            const mixed = mixedHost({ outsideMb: () => 60 * GB })
            const job = (name: string): Promise<void> => {
                const mb = name.endsWith("large") ? 14 * GB : name.endsWith("small") ? 2 * GB : 6 * GB
                const run = (parents: readonly string[]): Promise<void> => (name.startsWith("older") ? mixed.older(version, name, { mb, seconds: 100, parents }) : mixed.host.job(name, { mb, seconds: 100, parents }))
                return name.includes("nested") ? mixed.older(version, `caller of ${name}`, { mb: 512, inside: () => run([`caller of ${name}`]) }) : run([])
            }
            await onClockOf(mixed.host.machine.nowMs, () => watched(mixed, Promise.all(order.map(job))))
            assert.equal(mixed.started.length, 10, order.join(", "))
        }
    })
}

const JAM_CASES = [
    { name: "with the same settings", freeMb: 19_710, pageMb: 32 * GB, floorMb: 4 * GB, never: [] },
    { name: "with too little free for the largest", freeMb: 13_722, pageMb: 32 * GB, floorMb: 4 * GB, never: ["N05"] },
    { name: "with a floor and a page limit of this copy that older ones do not have", freeMb: 19_710, pageMb: 0, floorMb: 8 * GB, never: undefined },
] as const

for (const version of Object.keys(OLDER)) {
    for (const one of JAM_CASES) {
        void test(`the jam of 2026-12-24, 07:09, beside ${version} ${one.name}: all that fits starts within 15 minutes`, async () => {
            const older = OLDER[version]
            assert.ok(older !== undefined)
            const totalMb = 65_381
            const taken = new Map<string, number>()
            const free = (): number => one.freeMb - [...taken.values()].reduce((sum, mb) => sum + mb, 0)
            const rules = rulesOf({ commitRampSeconds: 60, pollSeconds: 5, backfillSeconds: 120, pageLimitMb: one.pageMb, commitFloorMb: one.floorMb, testWorkers: "2" })
            const host = virtualHost({ rules: () => rules, totalMb, cores: 28, pageFileMb: () => 9687, freeMb: free, commitMb: free })
            const olderRules: OlderRules = { memoryLimitMb: 81_920, ramReserveMb: 0, pageBudgetMb: 32_768, pageFraction: 1, commitFloorMb: 4096, commitRampSeconds: 60, coordinator: { backfillSeconds: 120, outside: { passSeconds: 600, drainSeconds: 120 } } }
            heavySlots(rules, host.machine)
            const ago = (seconds: number): string => new Date(host.machine.nowMs() - seconds * 1000).toISOString()
            withCore((db) => {
                db.prepare("DELETE FROM heavy_slots").run()
                for (const [id, kind, mb, parent] of JAM_RUNNING) db.prepare("INSERT INTO heavy_slots (id, pid, kind, label, cwd, weight, page_mb, parent_id, state, at) VALUES (?, ?, ?, ?, '/jam', ?, 0, ?, 'running', ?)").run(id, process.pid, kind, id, mb, parent, ago(900))
            })
            const started: string[] = []
            await onClockOf(host.machine.nowMs, async () => {
                const jobs = JAM_WAITING.map(async ([id, kind, mb, parent, waited, seconds, takes]) => {
                    const parents = parent === null ? [] : [parent]
                    const slot = { id, projectId: null, pid: process.pid, pidStart: ago(waited), kind, label: id, cwd: process.cwd(), task: null, weight: mb }
                    const inside = async (): Promise<void> => {
                        started.push(id)
                        taken.set(id, takes)
                        await host.sleep(seconds)
                        taken.delete(id)
                    }
                    if (id.startsWith("N")) await host.job(id, { mb, parents, inside })
                    else {
                        while (older(slot, olderRules, free(), new Set(parents), [], totalMb, free(), 9687).holders !== null) await host.sleep(5)
                        await inside()
                    }
                    // A verb ends once nothing hangs under it; `app push` worked on by itself.
                    withCore((db) => {
                        db.prepare("DELETE FROM heavy_slots WHERE id = ?").run(id)
                        if (parent !== null) db.prepare("DELETE FROM heavy_slots WHERE id = ? AND NOT EXISTS (SELECT 1 FROM heavy_slots WHERE parent_id = ?)").run(parent, parent)
                    })
                })
                withCore((db) => { for (const [id, , , , waited] of JAM_WAITING) db.prepare("UPDATE heavy_slots SET at = ? WHERE id = ? AND state <> 'running'").run(ago(waited), id) })
                await host.sleep(900)
                const missing = JAM_WAITING.map(([id]) => id).filter((id) => !started.includes(id))
                // The largest may start or not where it only just does not fit; it holds nobody either way.
                assert.deepEqual(one.never === undefined ? missing.filter((id) => id !== "N05") : missing, one.never ?? [])
                taken.set("the programs outside ended", -40 * GB)
                await Promise.all(jobs)
            })
        })
    }
}
