import { Writable } from "node:stream"
import { Test } from "@nestjs/testing"
import { mock } from "@starci/jest-preset"
import { backlogGate, BACKLOG_BYTES, drainOutputAtExit, ENDS_PROCESS, type ProcessHost } from "./process-output.adapter"
import { LOGGER } from "./logging.decorators"
import type { Logger } from "./logging.port"

/** A stream whose reader stands still until `read` is called. */
const stalledStream = () => {
    const waiting: Array<() => void> = []
    const stream = new Writable({
        write: (_chunk, _encoding, done) => {
            waiting.push(() => done())
        },
    })
    const read = async (): Promise<void> => {
        while (waiting.length > 0) {
            waiting.shift()?.()
            await new Promise(setImmediate)
        }
    }
    return { stream, read }
}

/** The listeners of a process, by event. */
const listenersOfProcess = () => {
    type Listener = Parameters<ProcessHost["on"]>[1]
    const held = new Map<string, Array<Listener>>()
    const listeners = (event: string): Array<Listener> => held.get(event) ?? []
    return {
        listeners,
        on: (event: string, listener: Listener) => held.set(event, [...listeners(event), listener]),
        removeListener: (event: string, listener: Listener) =>
            held.set(
                event,
                listeners(event).filter((one) => one !== listener),
            ),
        emit: (event: string, cause?: unknown, origin?: unknown): void =>
            listeners(event).forEach((listener) => listener(cause, origin)),
    }
}

/** A process that records how it is ended instead of ending. */
const fakeProcess = () => {
    const events = listenersOfProcess()
    const out = stalledStream()
    const err = stalledStream()
    const ended: Array<string> = []
    const host: ProcessHost = {
        pid: 7,
        stdout: out.stream,
        stderr: err.stream,
        on: (event, listener) => events.on(event, listener),
        removeListener: (event, listener) => events.removeListener(event, listener),
        listenerCount: (event) => events.listeners(event).length,
        kill: (_pid, signal) => ended.push(`kill ${signal}`),
        exit: (code) => ended.push(`exit ${code}`),
    }
    return { events, host, out, err, ended }
}

const settle = (): Promise<unknown> => new Promise(setImmediate)

/** The logger of the app, as the module provides it. */
const appLogger = async () => {
    const logger = mock<Logger>()
    const moduleRef = await Test.createTestingModule({ providers: [{ provide: LOGGER, useValue: logger }] }).compile()
    return moduleRef.get<typeof logger>(LOGGER)
}

describe("backlogGate", () => {
    it("shuts once the reader is too far behind, and reports how many lines it refused when the reader is back", async () => {
        const { stream, read } = stalledStream()
        const lost: Array<number> = []
        const open = backlogGate(stream, (count) => lost.push(count))
        expect(open()).toBe(true)
        stream.write("x".repeat(BACKLOG_BYTES + 1))
        expect([open(), open()]).toEqual([false, false])
        expect(lost).toEqual([])
        await read()
        expect(lost).toEqual([2])
        expect(open()).toBe(true)
    })
})

describe("drainOutputAtExit", () => {
    it("logs an uncaught error and exits 1 only once the reader has taken what waited", async () => {
        const { events, host, out, ended } = fakeProcess()
        const logger = await appLogger()
        const cause = new Error("boom")
        drainOutputAtExit(logger, undefined, host, () => new AbortController().signal)
        out.stream.write("a line")
        events.emit("uncaughtException", cause, "unhandledRejection")
        await settle()
        expect(logger.error).toHaveBeenCalledWith("process.crashed", cause, { origin: "unhandledRejection" })
        expect(ended).toEqual([])
        await out.read()
        expect(ended).toEqual(["exit 1"])
    })

    it("marks its crash listener as one that ends the process, and says so also for an error already logged", async () => {
        const { events, host } = fakeProcess()
        const logger = await appLogger()
        drainOutputAtExit(logger, undefined, host, () => new AbortController().signal)
        const listeners = events.listeners("uncaughtException")
        expect(listeners).toHaveLength(1)
        for (const listener of listeners) expect(Reflect.get(listener, ENDS_PROCESS)).toBe(true)
        events.emit("uncaughtException", new Error("boom"), "uncaughtException")
        expect(logger.warn).toHaveBeenCalledWith("process.ending", { origin: "uncaughtException" })
    })

    it("stops taking work at the crash and exits once that is done", async () => {
        const { events, host, ended } = fakeProcess()
        const stops: Array<() => void> = []
        const stopWork = (): Promise<void> => new Promise((resolve) => stops.push(resolve))
        drainOutputAtExit(await appLogger(), stopWork, host, () => new AbortController().signal)
        events.emit("uncaughtException", new Error("boom"), "uncaughtException")
        await settle()
        expect(stops).toHaveLength(1)
        expect(ended).toEqual([])
        stops[0]?.()
        await settle()
        expect(ended).toEqual(["exit 1"])
    })

    it("ends at the deadline when the reader stays stopped", async () => {
        const { events, host, out, ended } = fakeProcess()
        const deadline = new AbortController()
        drainOutputAtExit(await appLogger(), undefined, host, () => deadline.signal)
        out.stream.write("a line")
        events.emit("SIGTERM")
        await settle()
        expect(ended).toEqual([])
        deadline.abort()
        await settle()
        expect(ended).toEqual(["kill SIGTERM", "exit 143"])
    })

    it("leaves a stop signal to the shutdown hooks while they still listen", async () => {
        const { events, host, ended } = fakeProcess()
        drainOutputAtExit(await appLogger(), undefined, host)
        const hooks = (): void => undefined
        events.on("SIGINT", hooks)
        events.emit("SIGINT")
        await settle()
        expect(ended).toEqual([])
        events.removeListener("SIGINT", hooks)
        events.emit("SIGINT")
        await settle()
        expect(ended).toEqual(["kill SIGINT", "exit 130"])
    })
})
