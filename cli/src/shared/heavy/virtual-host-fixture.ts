import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleepReal } from "node:timers/promises"
import { parentKey } from "../allocation.js"
import { captureCommand } from "../exec.js"
import { peakProbe } from "../peak-rss.js"
import { connectHeavy, ledgerHost, thisProcess } from "./host.js"
import type { Machine } from "./host.js"
import type { DoorHost } from "./index.js"
import { ledgerOn } from "./ledger.js"
import { runLogOn } from "./log.js"
import { acquire, release } from "./pool.js"
import { heavyDefaults, parseHeavyRules } from "./rules.js"
import type { HeavyRules } from "./rules.js"

/** The shipped rules with some of them replaced. */
export const rulesOf = (over: Partial<HeavyRules> = {}): HeavyRules => ({ ...parseHeavyRules(heavyDefaults), ...over })

/** How long an install a spec starts may go without working: it has a few files of the spec's own to place, so one that says nothing for this long hangs, and the run names it. */
const SPEC_INSTALL_MINUTES = 2

/**
 * A host store of the spec's own in a temporary folder, and no trace of the run, its heap flags or the CI job the spec itself may be under. What it runs through the
 * live door waits for no floor either: how full the disk of the machine is that runs the spec is no question of it. Nor does its npm look for a newer npm, which it
 * does over the network as soon as no CI job is named.
 */
export const ownStore = (prefix: string): { readonly dir: string; readonly remove: () => void } => {
    const dir = mkdtempSync(join(tmpdir(), prefix))
    process.env.STARCI_LOCAL_ROOT = dir
    Reflect.deleteProperty(process.env, parentKey)
    delete process.env.CI
    delete process.env.NODE_OPTIONS
    process.env.npm_config_update_notifier = "false"
    connectHeavy({ rules: () => rulesOf({ diskFloorMb: 0, commitFloorMb: 0, timeoutMinutes: { ...heavyDefaults.timeoutMinutes, install: SPEC_INSTALL_MINUTES } }) })
    return { dir, remove: () => { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) } }
}

/** One command of a virtual host: what it books, how long it runs, and what it starts and waits for in between. */
export interface Job {
    readonly mb: number
    readonly seconds?: number
    readonly parents?: readonly string[]
    readonly priority?: number
    readonly smokeAtMb?: number
    readonly inside?: () => Promise<unknown>
}

/** A host whose clock moves only when everything on it sleeps, so hours of queueing are over in a moment and always in the same order. */
export interface VirtualHost {
    readonly machine: Machine
    /** The names in the order they started. */
    readonly started: string[]
    /** What runs now, by name. */
    readonly running: ReadonlyMap<string, number>
    /** The most MiB that ran at once. */
    readonly mostMb: () => number
    /** Every line a waiting command printed. */
    readonly said: string[]
    readonly seconds: () => number
    readonly job: (name: string, job: Job) => Promise<void>
    readonly sleep: (seconds: number) => Promise<void>
    /** The clock stands: nothing on the host goes on, so a spec that found a fault can end. */
    readonly stop: () => void
}

export const virtualHost = (over: Partial<Machine> = {}): VirtualHost => {
    const from = Date.parse("2026-12-24T00:00:00Z")
    let nowMs = from
    let ticking = false
    let stopped = false
    const sleepers: { readonly at: number; readonly wake: () => void }[] = []
    const tick = (): void => {
        // The earliest, and of those the one that slept first.
        const next = sleepers.reduce<(typeof sleepers)[number] | undefined>((least, one) => (least === undefined || one.at < least.at ? one : least), undefined)
        if (stopped || next === undefined) {
            ticking = false
            return
        }
        sleepers.splice(sleepers.indexOf(next), 1)
        nowMs = Math.max(nowMs, next.at)
        next.wake()
        setImmediate(tick)
    }
    const sleep = (ms: number): Promise<void> => new Promise((wake) => {
        sleepers.push({ at: nowMs + ms, wake })
        if (ticking) return
        ticking = true
        setImmediate(tick)
    })
    const rules = rulesOf({ commitRampSeconds: 0 })
    const machine: Machine = {
        rules: () => rules, look: () => Promise.resolve(), totalMb: 16_384, cores: 64, freeMb: () => machine.totalMb, commitMb: () => null, watchCommitMb: () => Promise.resolve(null), pageFileMb: () => 0, cgroup: () => null, floors: () => [], startsOf: () => Promise.resolve(new Map()), ci: false,
        nowMs: () => nowMs, sleep, ...over,
    }
    const started: string[] = []
    const said: string[] = []
    const running = new Map<string, number>()
    let most = 0
    const job = async (name: string, { mb, seconds = 60, parents = [], priority, smokeAtMb, inside }: Job): Promise<void> => {
        await acquire(machine, { id: name, projectId: null, kind: "build", label: name, cwd: process.cwd(), mb, parents, priority }, thisProcess(), { smokeAtMb, say: (line) => { said.push(line) } })
        started.push(name)
        running.set(name, mb)
        most = Math.max(most, [...running.values()].reduce((sum, one) => sum + one, 0))
        try {
            await (inside?.() ?? sleep(seconds * 1000))
        } finally {
            running.delete(name)
            release(name)
        }
    }
    return { machine, started, running, mostMb: () => most, said, seconds: () => (nowMs - from) / 1000, job, sleep: (seconds) => sleep(seconds * 1000), stop: () => { stopped = true } }
}

/** A host of `totalMb` with the real clock, for the specs whose children are real processes. */
export const steadyMachine = (rules: Partial<HeavyRules> = {}, over: Partial<Machine> = {}): Machine => {
    const merged = rulesOf({ commitRampSeconds: 0, pollSeconds: 0.05, ...rules })
    const machine: Machine = {
        rules: () => merged, look: () => Promise.resolve(), totalMb: 32_768, cores: 64, freeMb: () => machine.totalMb, commitMb: () => null, watchCommitMb: () => Promise.resolve(null), pageFileMb: () => 0, cgroup: () => null, floors: () => [], startsOf: () => Promise.resolve(new Map()), ci: false,
        nowMs: Date.now, sleep: (ms) => sleepReal(ms), ...over,
    }
    return machine
}

/** What a sampler says of one child: its peak, undefined when nothing read it, and how often it was read. */
export interface Reading {
    readonly peak: number | undefined
    readonly samples: number
}

/** A sampler that has read each child as it says, one reading after another and the last for all that follow: what a loaded host would measure is no question of the spec. */
export const readAs = (...readings: readonly Reading[]): DoorHost["probe"] => {
    let at = 0
    return () => ({ start: () => undefined, now: () => undefined, work: () => 0, look: () => Promise.resolve(true), finish: () => ({ processes: 1, ...(readings[Math.min(at++, readings.length - 1)] ?? { peak: undefined, samples: 0 }) }) })
}

/** The door on `machine` and the spec's own store. */
export const doorOn = (machine: Machine, capture: DoorHost["capture"] = captureCommand, probe: DoorHost["probe"] = peakProbe): DoorHost => {
    const host = ledgerHost()
    return { machine, ledger: ledgerOn(host), log: (id, kind) => runLogOn({ runtimeDir: host.runtimeDir, silent: true }, id, kind), capture, probe, tidy: () => Promise.resolve() }
}
