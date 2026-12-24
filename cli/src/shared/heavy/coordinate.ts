import { basename } from "node:path"
import { allocation } from "../allocation.js"
import { INTERRUPTED, wasInterrupted } from "../interrupt.js"
import { closeRun, hasStore, liveDoor, messageOf, missOf, parentsOf } from "./door.js"
import type { DoorHost } from "./door.js"
import { demandFor, recordSample } from "./figure.js"
import type { Demand, MemorySample } from "./figure.js"
import { ledgerHost, thisProcess } from "./host.js"
import { runLogOn } from "./log.js"
import { acquire, release } from "./pool.js"
import type { Admitted } from "./pool.js"
import type { CoordinatorKind, Figure, PlannedStep, RunEnd } from "./types.js"

/** A verb that only calls other runs. */
export interface Coordination {
    readonly kind: CoordinatorKind
    readonly label: string
    readonly cwd: string
    readonly lane?: string | undefined
    /** The MiB it books for work it still does in its own process; absent for a true coordinator, which takes nothing from the pool and never waits for it. */
    readonly ownMb?: number | undefined
    /** The work is done by processes it starts itself (a browser), so the whole tree is what it takes. */
    readonly tree?: boolean | undefined
}

/** What a verb's answer says of its end: the exit code it names, 1 when it says it is not ok, else 0. */
const exitOf = (value: unknown): number => {
    if (typeof value === "number") return value
    if (typeof value !== "object" || value === null) return 0
    if ("exitCode" in value && typeof value.exitCode === "number") return value.exitCode
    return "ok" in value && value.ok === false ? 1 : 0
}

/** The row is a record. A store that cannot take it (a read-only job container, a full disk) never fails the verb. */
const recorded = <V>(write: () => V): V | undefined => {
    try {
        return write()
    } catch {
        return undefined
    }
}

const endOf = (value: unknown): RunEnd => {
    if (wasInterrupted()) return { state: "stopped", exitCode: null, peakMb: null, reason: INTERRUPTED }
    const exitCode = exitOf(value)
    return exitCode === 0 ? { state: "passed", exitCode, peakMb: null } : { state: "failed", exitCode, peakMb: null, reason: `exit ${String(exitCode)}` }
}

/** Does the work under the row `id` and hands `close` what it came to. */
const judged = async <T>(parents: readonly string[], id: string | undefined, work: () => Promise<T>, close: (end: RunEnd) => void): Promise<T> => {
    try {
        const value = await (id === undefined ? work() : allocation.run([...parents, id].join(","), work))
        close(endOf(value))
        return value
    } catch (error: unknown) {
        close(wasInterrupted() ? endOf(undefined) : { state: "failed", exitCode: null, peakMb: null, reason: messageOf(error) })
        throw error
    }
}

type Asked = Omit<Coordination, "ownMb" | "tree">

/** What a coordinator that works in its own process is booked at: what it took before, else what it says. */
const figureOf = (demand: Demand | undefined, ownMb: number): Figure =>
    demand?.source === "history" || demand?.source === "declared" ? { mb: demand.estimateMb, source: demand.source } : { mb: ownMb, source: "cap" }

/** It judges inside its own process: it books that like a command, and is measured by its own RSS, or by its tree when it starts what does the work. */
const booked = async <T>(host: DoorHost, asked: Asked, ownMb: number, tree: boolean, work: () => Promise<T>): Promise<T> => {
    const { machine, ledger } = host
    const parents = parentsOf()
    const parentRunId = parents.at(-1)
    const rules = machine.rules()
    const demand = demandFor({ cwd: asked.cwd, kind: asked.kind, label: asked.label, fallback: ownMb }, rules.cold)
    const figure = figureOf(demand, ownMb)
    const id = ledger.open({ ...asked, parentId: parentRunId }, figure, "coordinator")
    const log = host.log(id, asked.kind)
    let admitted: Admitted
    try {
        admitted = await acquire(machine, { id, projectId: demand?.project ?? null, kind: asked.kind, label: asked.label, cwd: asked.cwd, mb: figure.mb, parents }, thisProcess(), { say: (line) => { log.event("info", line) } })
    } catch (error: unknown) {
        closeRun(ledger, log, { id, label: asked.label }, { state: "stopped", exitCode: null, peakMb: null, reason: messageOf(error) })
        throw error
    }
    recorded(() => ledger.start(id))
    const probe = host.probe(rules.sampleSeconds * 1000)
    // Its process is measured once: a check nested in another verb's process shares that one's RSS.
    if (tree || parents.length === 0) probe.start(process.pid)
    const before = Date.now()
    const scopeOf = (shared: boolean): MemorySample["scope"] => {
        if (parents.length > 0) return "nested"
        return shared ? "shared" : "coordinator"
    }
    try {
        return await judged(parents, id, work, (end) => {
            const seen = probe.finish()
            const peakMb = (tree ? seen.peak : seen.rootPeak) ?? null
            const read = tree ? "tree-rss" : "root-rss"
            const sample: MemorySample = {
                runId: id, ...(parentRunId === undefined ? {} : { parentRunId }), ...(demand === undefined ? {} : { projectId: demand.project, job: demand.key }),
                kind: asked.kind, folder: basename(asked.cwd), cacheMode: "no-cache", inputs: { files: 0, bytes: 0, lockBytes: 0 }, workers: null, source: figure.source, estimateMb: figure.mb, reservedMb: admitted.reservedMb,
                peakMb, ...missOf(peakMb, figure.mb), elapsedMs: Date.now() - before, exitCode: end.exitCode, failed: end.state !== "passed", oom: false, samples: seen.samples, processesAtPeak: seen.processes,
                hostTreeMb: seen.peak ?? null, scope: scopeOf(seen.shared === true), measurement: peakMb === null ? "unmeasured" : read,
            }
            closeRun(ledger, log, { id, label: asked.label }, { ...end, peakMb }, (db) => { recordSample(db, rules, demand, sample, { success: end.state === "passed", heapMb: ownMb, measurable: peakMb !== null, outside: false }) })
        })
    } finally {
        release(id)
    }
}

/** `coordinate` on the given seams. */
export const coordinateOn = async <T>(host: DoorHost, { ownMb, tree = false, ...asked }: Coordination, work: () => Promise<T>): Promise<T> => {
    if (ownMb !== undefined && hasStore()) return booked(host, asked, ownMb, tree, work)
    const { ledger } = host
    const parents = parentsOf()
    const id = recorded(() => ledger.open({ ...asked, parentId: parents.at(-1) }, null, "coordinator"))
    if (id === undefined) return judged(parents, undefined, work, () => undefined)
    recorded(() => ledger.start(id))
    return judged(parents, id, work, (end) => { recorded(() => ledger.finish(id, end)) })
}

/** Writes the steps an orchestrator is about to run into the log of its own row, the run this process is in. */
export const recordPlan = (steps: readonly PlannedStep[]): void => {
    const id = parentsOf().at(-1)
    if (id === undefined) return
    const log = runLogOn({ runtimeDir: ledgerHost().runtimeDir, silent: true }, id, "task")
    log.plan(steps)
    log.close()
}

/** Runs a verb that calls other runs under a row of its own (mode `coordinator`), so that their `parent_id` points at a real one. */
export const coordinate = <T>(asked: Coordination, work: () => Promise<T>): Promise<T> => coordinateOn(liveDoor(), asked, work)
