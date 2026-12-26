import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { describe, it } from "node:test"
import { watchProcess } from "./process.ts"
import type { WatchedProcess } from "./process.ts"
import type { ProcessErrorReporter } from "./reporter.ts"

const reporterOf = (calls: string[]): ProcessErrorReporter => ({
    capture: () => { calls.push("in passing"); return "sent" },
    captureLast: () => { calls.push("last"); return "sent" },
    flush: () => Promise.resolve(),
})

const emitter = (): { readonly events: EventEmitter; readonly watched: WatchedProcess } => {
    const events = new EventEmitter()
    const watched: Pick<EventEmitter, keyof WatchedProcess> = events
    return { events, watched: watched as WatchedProcess }
}

describe("watchProcess", () => {
    it("stands still only for an error that ends the process", () => {
        const calls: string[] = []
        const outcomes: string[] = []
        const { events, watched } = emitter()
        const stop = watchProcess(reporterOf(calls), (outcome) => { outcomes.push(outcome) }, watched)
        events.emit("uncaughtExceptionMonitor", new Error("x"))
        events.on("uncaughtException", () => undefined)
        events.emit("uncaughtExceptionMonitor", new Error("x"))
        stop()
        events.emit("uncaughtExceptionMonitor", new Error("x"))
        assert.deepEqual(calls, ["last", "in passing"])
        assert.deepEqual(outcomes, ["sent", "sent"])
    })

    it("does not take a listener that ends the process for one that lives on", () => {
        const calls: string[] = []
        const { events, watched } = emitter()
        const ending = Object.assign(() => undefined, { [Symbol.for("starci.ends-process")]: true })
        const stop = watchProcess(reporterOf(calls), undefined, watched)
        events.on("uncaughtException", ending)
        events.emit("uncaughtExceptionMonitor", new Error("x"))
        events.on("uncaughtException", () => undefined)
        events.emit("uncaughtExceptionMonitor", new Error("x"))
        stop()
        assert.deepEqual(calls, ["last", "in passing"])
    })

    it("stands still once: the errors that follow while the process ends are sent in passing", () => {
        const calls: string[] = []
        const { events, watched } = emitter()
        const stop = watchProcess(reporterOf(calls), undefined, watched)
        events.on("uncaughtException", Object.assign(() => undefined, { [Symbol.for("starci.ends-process")]: true }))
        events.emit("uncaughtExceptionMonitor", new Error("x"))
        events.emit("uncaughtExceptionMonitor", new Error("y"))
        stop()
        assert.deepEqual(calls, ["last", "in passing"])
    })
})
