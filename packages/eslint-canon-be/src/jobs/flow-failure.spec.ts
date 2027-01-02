/** Specs of `job-failure-reaches-runner`: a catch that throws on passes, one that ends a job as done is refused. */
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { jobFailureReachesRunner } from "./flow-failure.ts"

const STEP = at("src/features/jobs/order-notice/steps/order-notice.step.ts")
const SERVICE = at("src/modules/domain/order/order.service.ts")
const inMethod = (parameters: string, body: string) => `import type { ClaimedJob } from "@starci/jobs"\nclass OrderNotice { async run(${parameters}) { ${body} } }`

test("job-failure-reaches-runner: a failure inside a job is thrown on", () => {
    plainTester().run("job-failure-reaches-runner", jobFailureReachesRunner, {
        valid: [
            { filename: STEP, code: inMethod("", "await send()") },
            { filename: STEP, code: inMethod("", "try { await send() } catch (cause) { logger.warn(cause); throw cause }") },
            { filename: STEP, code: inMethod("", "try { await send() } catch (cause) { if (cause instanceof OrderError) return; throw cause }") },
            { filename: SERVICE, code: inMethod("job: ClaimedJob", "try { await send() } catch (cause) { await claims.park(job, cause) }") },
            { filename: STEP, code: inMethod("", "await send().catch((cause) => { throw new OrderError({ cause }) })") },
            // the caller is told
            { filename: STEP, code: inMethod("", "const sent = await send().catch((cause) => ({ ok: false, error: cause.code }))") },
            { filename: STEP, code: inMethod("", "try { await send() } catch (cause) { return failed(cause) }") },
            // no job stands behind it
            { filename: SERVICE, code: inMethod("orderId: string", "try { await send() } catch { return null }") },
        ],
        invalid: [
            { filename: STEP, code: inMethod("", "try { await send() } catch { return ok() }"), errors: [{ messageId: "swallowed" }] },
            { filename: STEP, code: inMethod("", "try { await send() } catch (cause) { logger.error(cause); return ok() }"), errors: [{ messageId: "swallowed" }] },
            { filename: STEP, code: inMethod("", "try { await send() } catch {}"), errors: [{ messageId: "swallowed" }] },
            { filename: STEP, code: inMethod("", "await send().catch(() => undefined)"), errors: [{ messageId: "swallowed" }] },
            { filename: STEP, code: inMethod("", "try { await send() } catch { later(() => { throw new OrderError() }) }"), errors: [{ messageId: "swallowed" }] },
            { filename: SERVICE, code: inMethod("job: ClaimedJob", "await each(rows, async (row) => { try { await send(row) } catch (cause) { logger.error(cause) } })"), errors: [{ messageId: "swallowed" }] },
        ],
    })
})
