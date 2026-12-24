import { killPidTree } from "../exec.js"
import { asksDaemon, programOf } from "./figure.js"
import type { Demand } from "./figure.js"
import type { HeavyRules } from "./rules.js"
import type { Kind, RunRequest } from "./types.js"

/**
 * The smoke: the short first run of a command nothing measured (`smoke` of .config/heavy.yaml). It starts while the host has `minFreeMb` free, ahead of the queue
 * and past the sum of the bookings; each counts as `minFreeMb` against the free memory until its own reading shows, so as many run as fit. What ends by itself in time is a finished run like any other. At `maxSeconds`, or once the free
 * commit is under the floor, its tree is killed: its peak so far with the margin is the command's first figure, and it runs again for real, booked at that.
 *
 * What a stop would leave half done (an install, an app's build, `restartable: false`) is measured whole instead: it starts as a smoke does and nothing stops it.
 */

/** Why a command can never be smoked, or undefined when it can: a stop part way must leave nothing behind that running it again does not undo. */
export const smokeBar = (request: Pick<RunRequest, "kind" | "argv" | "server" | "restartable">, rules: Pick<HeavyRules, "smoke">): string | undefined => {
    const { kinds } = rules.smoke
    if (!(kinds as readonly Kind[]).includes(request.kind)) return `a ${request.kind} is never smoked (smoke.kinds: ${kinds.join(", ")})`
    if (request.server === true) return "a server does not end by itself"
    if (request.restartable === false) return "a stop part way would leave work that running it again does not undo"
    return asksDaemon(programOf(request.argv)) ? "its work runs in a daemon, which a stop of the client does not reach" : undefined
}

/** How a command nothing measured starts ahead of the queue: as a smoke, or to be measured whole. */
export type FirstRun = "smoke" | "whole"

/**
 * How the first run of a command is made, on its own account: undefined once anything measured it or its family. A server has no end that could be measured, and
 * what a daemon's client takes says nothing of the work, so neither would ever be known by it: they take their turn.
 */
export const firstRun = (request: RunRequest, rules: HeavyRules, demand: Demand | undefined): FirstRun | undefined => {
    if (demand?.source !== "cap" && demand?.source !== "kind") return undefined
    if (smokeBar(request, rules) === undefined) return "smoke"
    return request.server === true || asksDaemon(programOf(request.argv)) ? undefined : "whole"
}

/** What stopped a smoke: its limit, or the free commit under the floor. */
export type SmokeStop = "time" | "commit"

/** The watch over one running smoke. */
export interface SmokeWatch {
    readonly stopped: () => SmokeStop | undefined
    readonly end: () => void
}

/** Kills the process tree of `pid` this process started; where no group leads it, the process itself. */
export const stopTree = (pid: number): void => {
    if (killPidTree(pid)) return
    try {
        process.kill(pid, "SIGKILL")
    } catch {
        // It ended on its own between the check and the kill.
    }
}

/**
 * Watches the smoke `pid` from its spawn: its tree, and nothing else, is killed at `maxSeconds`, or when the free commit, read every `pollSeconds` without
 * blocking, is under the floor (past it Windows gives no process any more memory). Low free RAM is no reason: a smoke may take the RAM and the page file.
 */
export const watchSmoke = (pid: number, rules: Pick<HeavyRules, "smoke" | "commitFloorMb" | "pollSeconds">, commitMb: () => Promise<number | null>): SmokeWatch => {
    let reason: SmokeStop | undefined
    let ended = false
    const stop = (why: SmokeStop): void => {
        if (ended || reason !== undefined) return
        reason = why
        stopTree(pid)
    }
    let reading = false
    const check = async (): Promise<void> => {
        if (reading) return
        reading = true
        try {
            const free = await commitMb()
            if (free !== null && free < rules.commitFloorMb) stop("commit")
        } finally {
            reading = false
        }
    }
    const limit = setTimeout(() => { stop("time") }, rules.smoke.maxSeconds * 1000)
    const watch = setInterval(() => { void check() }, rules.pollSeconds * 1000)
    return {
        stopped: () => reason,
        end: () => {
            ended = true
            clearTimeout(limit)
            clearInterval(watch)
        },
    }
}

/**
 * Watches the free commit beside a first run that is measured whole, from its spawn until the returned stop is called. Under the floor nothing else starts
 * (`acquire` of every copy holds it), and this one goes on: killed in the middle of writing it would leave what running it again does not undo.
 */
export const watchFloor = (rules: Pick<HeavyRules, "commitFloorMb" | "pollSeconds">, commitMb: () => Promise<number | null>, say: (line: string) => void): (() => void) => {
    let under = false
    let ended = false
    const check = async (): Promise<void> => {
        const free = await commitMb().catch(() => null)
        if (ended || free === null || free < rules.commitFloorMb === under) return
        under = !under
        say(under
            ? `the free commit is ${String(free)} MiB, under commitFloorMb (${String(rules.commitFloorMb)}): it goes on, because a stop would leave its files half written, and nothing else starts until it ends or the commit recovers`
            : `the free commit is ${String(free)} MiB again, over commitFloorMb: others start again`)
    }
    const watch = setInterval(() => { void check() }, rules.pollSeconds * 1000)
    return () => {
        ended = true
        clearInterval(watch)
    }
}

/** What the real run after a stopped smoke is booked at: the peak so far with the margin, never above the pool; undefined without a peak. */
export const smokeBookingMb = (rules: Pick<HeavyRules, "smoke">, peakMb: number | null, capMb: number): number | undefined =>
    peakMb === null ? undefined : Math.min(capMb, Math.ceil(peakMb * rules.smoke.margin))
