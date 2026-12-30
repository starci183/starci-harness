/**
 * Twin tests for the worker law (`be-worker-stall-limit` `BE_WORKER_STALL_LIMIT`).
 *
 *   node --test src/background/queue-worker.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, BE_DECLARATION, typedTester } from "../../fixtures/typed/tester.ts"
import { workerStallLimit } from "./queue-worker.ts"

const tester = typedTester({ declaration: { ...BE_DECLARATION, patterns: ["queue"] } })

const CLIENT = at("src/modules/platform/queue/bullmq-queue-transport.client.ts")
const MODULE = at("src/modules/platform/queue/queue.module.ts")
const POLICY = at("src/modules/platform/queue/queue.policy.ts")
const SPEC = at("src/modules/platform/queue/bullmq-queue-transport.client.spec.ts")
const DOMAIN = at("src/modules/domain/order/placing.service.ts")

const FACTORY = `interface Factory { worker(name: string, run: () => void, options?: object): object }
declare const factory: Factory
declare const more: { maxStalledCount?: number }
const run = (): void => undefined
`
const LIMIT = `import { ATTEMPTS, MAX_STALLED } from "./queue.policy"\n`
const HEAD = `${LIMIT}${FACTORY}`
const missing = [{ messageId: "noLimitNamed" }]

test("worker-stall-limit: every worker of platform/queue leaves the end of a job to its row", () => {
    assert.doesNotThrow(() => {
        tester.run("worker-stall-limit", workerStallLimit, {
            valid: [
                { filename: CLIENT, code: `${HEAD}export const w = factory.worker("a", run, { ...more, concurrency: 2, maxStalledCount: MAX_STALLED })` },
                { filename: CLIENT, code: `${HEAD}export class C { constructor(private readonly factory: Factory) {}\n work(): object { return this.factory.worker("a", run, { maxStalledCount: MAX_STALLED }) } }` },
                { filename: CLIENT, code: `${HEAD}const options = { maxStalledCount: MAX_STALLED } as const\nexport const w = factory.worker("a", run, options)` },
                { filename: CLIENT, code: `${HEAD}const base = { maxStalledCount: MAX_STALLED }\nexport const w = factory.worker("a", run, { ...base, concurrency: 2 })` },
                { filename: CLIENT, code: `import { MAX_STALLED as NONE } from "./queue.policy"\n${FACTORY}export const w = factory.worker("a", run, { maxStalledCount: NONE })` },
                { filename: MODULE, code: `${LIMIT}import { Worker } from "bullmq"\nexport const w = new Worker("a", async () => undefined, { maxStalledCount: MAX_STALLED })` },
                // the factory hands its options on; the calls of worker are judged
                { filename: MODULE, code: `import { Worker } from "bullmq"\nexport const made = { worker: (name: string, run: () => Promise<void>, options: object) => new Worker(name, run, options) }` },
                { filename: POLICY, code: `export const MAX_STALLED = Number.MAX_SAFE_INTEGER` },
                { filename: POLICY, code: `export const MAX_STALLED: number = Number.MAX_SAFE_INTEGER` },
                // no worker of BullMQ, a spec, another owner
                { filename: CLIENT, code: `import { Worker } from "node:worker_threads"\nexport const w = new Worker("a", {})` },
                { filename: SPEC, code: `${HEAD}export const w = factory.worker("a", run, { maxStalledCount: 1 })` },
                { filename: DOMAIN, code: `${FACTORY}export const w = factory.worker("a", run, {})` },
            ],
            invalid: [
                // left out: BullMQ gives a stopped worker one more go
                { filename: CLIENT, code: `${HEAD}export const w = factory.worker("a", run, { concurrency: 2 })`, errors: missing },
                { filename: CLIENT, code: `${HEAD}export const w = factory.worker("a", run)`, errors: missing },
                { filename: MODULE, code: `import { Worker } from "bullmq"\nexport const w = new Worker("a", async () => undefined, {})`, errors: missing },
                { filename: MODULE, code: `import { Worker as Run } from "bullmq"\nexport const w = new Run("a", async () => undefined, {})`, errors: missing },
                { filename: MODULE, code: `import * as bullmq from "bullmq"\nexport const w = new bullmq.Worker("a", async () => undefined, {})`, errors: missing },
                // the number of starts, or a number of one's own
                { filename: CLIENT, code: `${HEAD}export const w = factory.worker("a", run, { maxStalledCount: ATTEMPTS })`, errors: missing },
                { filename: CLIENT, code: `${HEAD}export const w = factory.worker("a", run, { maxStalledCount: 5 })`, errors: missing },
                { filename: CLIENT, code: `${HEAD}export const w = factory.worker("a", run, { maxStalledCount: Number.MAX_SAFE_INTEGER })`, errors: missing },
                { filename: CLIENT, code: `${FACTORY}const MAX_STALLED = 3\nexport const w = factory.worker("a", run, { maxStalledCount: MAX_STALLED })`, errors: missing },
                { filename: CLIENT, code: `import { MAX_STALLED } from "./other"\n${FACTORY}export const w = factory.worker("a", run, { maxStalledCount: MAX_STALLED })`, errors: missing },
                // overwritten, or not to be seen here
                { filename: CLIENT, code: `${HEAD}export const w = factory.worker("a", run, { maxStalledCount: MAX_STALLED, ...more })`, errors: missing },
                { filename: CLIENT, code: `${HEAD}export const w = factory.worker("a", run, { maxStalledCount: MAX_STALLED, ...{ maxStalledCount: 2 } })`, errors: missing },
                { filename: CLIENT, code: `${HEAD}export const start = (options: object): object => factory.worker("a", run, options)`, errors: missing },
                { filename: MODULE, code: `import { Worker } from "bullmq"\nexport const made = { start: (name: string, run: () => Promise<void>, options: object) => new Worker(name, run, options) }`, errors: missing },
                // the limit itself
                { filename: POLICY, code: `export const ATTEMPTS = 5\nexport const MAX_STALLED = ATTEMPTS`, errors: [{ messageId: "limited" }] },
                { filename: POLICY, code: `export const MAX_STALLED = 100`, errors: [{ messageId: "limited" }] },
            ],
        })
    })
})
