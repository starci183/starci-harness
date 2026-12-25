import { Worker } from "node:worker_threads"
import type { TrackerRequest } from "./sender.ts"

/** Runs in the thread: sends the request and wakes the process, whatever became of it. */
const SEND = `
const { workerData } = require("node:worker_threads")
const { url, body, timeoutMs, done } = workerData
const wake = (value) => { const flag = new Int32Array(done); Atomics.store(flag, 0, value); Atomics.notify(flag, 0) }
fetch(url, { method: "POST", body, redirect: "error", signal: AbortSignal.timeout(timeoutMs) }).then((answer) => wake(answer.ok ? 1 : 2), () => wake(2))
`

/**
 * Sends one event while the process dies. Node ends it right after its listeners have run, so nothing that is waited for would still happen:
 * a thread sends, and this one stands still until it has, or the time is over. True when the tracker took it.
 */
export const sendNow = ({ url, body }: TrackerRequest, timeoutMs: number): boolean => {
    const done = new SharedArrayBuffer(4)
    const flag = new Int32Array(done)
    const worker = new Worker(SEND, { eval: true, workerData: { url, body, timeoutMs, done }, env: {}, execArgv: [] })
    worker.unref()
    Atomics.wait(flag, 0, 0, timeoutMs)
    return Atomics.load(flag, 0) === 1
}
