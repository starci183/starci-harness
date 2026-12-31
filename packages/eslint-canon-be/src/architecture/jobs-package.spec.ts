/**
 * The laws of the jobs hold for an app that takes them from `@starci/jobs`: a type the package declares counts as declared by
 * `platform/jobs`, `platform/queue` or `platform/effects`, and the package and its broker have one owner (`be-infra-owner` `BE_INFRA_OWNER`).
 *
 *   node --test src/architecture/jobs-package.spec.ts
 */
import test from "node:test"
import { at, BE_DECLARATION, typedTester } from "../../fixtures/typed/tester.ts"
import { outboxWriteTx } from "../background/event-bus.ts"
import { featureThin } from "./feature-thin.ts"
import { jobFenceRequired, jobProgressShape } from "../background/jobs.ts"
import { userCopyThroughCatalog } from "../api/user-copy.ts"

const tester = typedTester({ declaration: { ...BE_DECLARATION, patterns: ["fenced-job", "queue", "realtime"] } })

const DOMAIN = at("src/modules/domain/order/placing.service.ts")
const HANDLER = at("src/features/checkout/application/place-order.handler.ts")
const STEP = at("src/features/jobs/send/steps/mail.step.ts")
const PROCESSOR = at("src/features/jobs/send/transport/queue/send.processor.ts")
const QUEUE_JOBS = at("src/modules/queues/search/other.jobs.ts")

test("a guarded write of the package is neither cast nor swallowed", () => {
    const head = `import type { GuardedWrite, JobClaims } from "@starci/jobs"\n`
    tester.run("job-fence-required", jobFenceRequired, {
        valid: [{ filename: STEP, code: `${head}export const run = (claims: JobClaims, write: GuardedWrite) => claims.complete(write)` }],
        invalid: [
            { filename: STEP, code: `${head}export const run = (claims: JobClaims) => claims.complete({ jobId: "a", expectedFencingToken: 1 as number })`, errors: [{ messageId: "cast" }] },
            { filename: STEP, code: `${head}export const run = async (claims: JobClaims, write: GuardedWrite) => { try { await claims.complete(write) } catch (error) { console.log(error) } }`, errors: [{ messageId: "swallowed" }] },
        ],
    })
})

const declared = (next: string, progress = "undefined"): string => `import { defineJob, type JobProgressTopic } from "@starci/jobs"
const guard = (value: unknown): value is { id: string } => typeof value === "object"
export const topicOf = (payload: { id: string }): JobProgressTopic => ({ principalId: payload.id, root: payload.id })
export const OTHER_JOB = defineJob<{ id: string }>({ name: "search.other", queue: "search", ladder: "background", guard, onceKey: (payload) => payload.id, next: ${next}, effects: [], progress: ${progress} })
`

test("a job declared with the package names only jobs that exist, and a principal-first topic", () => {
    tester.run("job-progress-shape", jobProgressShape, {
        valid: [{ filename: QUEUE_JOBS, code: declared("[]", "{ topic: topicOf }") }],
        invalid: [],
    })
})

test("a job never calls the hub itself, and the types of the package are known through the app's re-export", () => {
    const head = `import type { RealtimeHub } from "@modules/platform/realtime"\n`
    const telling = `${head}export class MailStep { constructor(private readonly hub: RealtimeHub) {}\n run(): void { this.hub.publish("sent:a", {}) } }`
    const reexported = `import { defineJob, type JobProgressTopic } from "@modules/platform/jobs-reexport"
const guard = (value: unknown): value is { id: string } => typeof value === "object"
export const topicOf = (payload: { id: string }): JobProgressTopic => ({ principalId: payload.id, root: payload.id })
export const OTHER_JOB = defineJob<{ id: string }>({ name: "search.other", queue: "search", ladder: "background", guard, onceKey: (payload) => payload.id, next: [], effects: [], progress: `
    tester.run("job-progress-shape", jobProgressShape, {
        valid: [{ filename: QUEUE_JOBS, code: `${reexported}{ topic: topicOf } })` }],
        invalid: [
            { filename: STEP, code: telling, errors: [{ messageId: "jobHub" }] },
            { filename: PROCESSOR, code: telling, errors: [{ messageId: "jobHub" }] },
        ],
    })
})

test("the outbox of the package is written in the transaction of a domain service", () => {
    const head = `import type { EntityManager } from "typeorm"\nimport type { QueueOutbox } from "@starci/jobs"\n`
    const write = (tier: string, manager: string): string => `${head}export class ${tier} { constructor(private readonly em: EntityManager, private readonly outbox: QueueOutbox) {}\n async run(tx: EntityManager): Promise<void> { await this.outbox.write(${manager}, "search", { id: "a" }, {}); void tx } }`
    tester.run("outbox-write-tx", outboxWriteTx, {
        valid: [{ filename: DOMAIN, code: write("Finishing", "tx") }],
        invalid: [
            { filename: DOMAIN, code: write("Finishing", "this.em"), errors: [{ messageId: "noTransaction" }] },
            { filename: HANDLER, code: write("Handler", "tx"), errors: [{ messageId: "foreignTier" }] },
        ],
    })
})

test("a step may record itself through the claims of the package beside its one call, and copy handed to the outbox comes from the catalog", () => {
    const step = (claims: string): string => `import type { ClaimedJob } from "@starci/jobs"
import type { JobClaims } from "${claims}"
import { OrderService } from "@modules/domain/order"
export class Door {
    constructor(private readonly claims: JobClaims, private readonly orders: OrderService) {}

    async run(job: ClaimedJob): Promise<void> {
        await this.claims.advance({ jobId: job.jobId, expectedFencingToken: job.fencingToken, step: "expire" })
        await this.orders.open(job.jobId)
    }
}`
    tester.run("feature-thin", featureThin, { valid: [{ filename: STEP, code: step("@starci/jobs") }], invalid: [] })
    const copy = (text: string): string => `import type { EntityManager } from "typeorm"
import type { QueueOutbox } from "@starci/jobs"
export const tell = (outbox: QueueOutbox, tx: EntityManager, words: string) => outbox.write(tx, "mail", { subject: ${text} }, {})`
    tester.run("user-copy-through-catalog", userCopyThroughCatalog, {
        valid: [{ filename: DOMAIN, code: copy("words") }],
        invalid: [{ filename: DOMAIN, code: copy("\"Your order is on its way\""), errors: [{ messageId: "notification" }] }],
    })
})
