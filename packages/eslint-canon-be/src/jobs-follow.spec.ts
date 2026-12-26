/**
 * The one door that follows jobs (R404 `job-progress-shape`) and what it may inject and pass (R185, R186).
 *
 *   node --test src/jobs-follow.spec.ts
 */
import test from "node:test"
import { at, typedTester, BE_DECLARATION } from "../fixtures/typed/tester.ts"
import { jobProgressShape } from "./jobs.ts"
import { realtimeReadOnly, realtimeTopicScope } from "./realtime.ts"

const tester = typedTester({ declaration: { ...BE_DECLARATION, patterns: ["fenced-job", "queue", "realtime"] } })

const DOOR = at("src/features/realtime/job-progress/transport/sse/job-progress.controller.ts")
const OTHER = at("src/features/realtime/orders/transport/sse/orders.controller.ts")

const head = `import { Controller, Query, Sse } from "@nestjs/common"
import type { JobFollow } from "@modules/platform/jobs-reexport"
import { CurrentPrincipal } from "@modules/domain/identity"
import type { Principal } from "@modules/platform/cqrs"
`
const door = (request: string, extra = ""): string => `${head}@Controller("jobs")
export class JobProgressController {
    constructor(private readonly jobs: JobFollow) {}
    @Sse("stream")
    stream(@CurrentPrincipal() principal: Principal, @Query("roots") roots: string[]) {
        ${extra}return this.jobs.follow(${request})
    }
}`
const SOUND = "{ caller: principal, principalId: principal.id, roots }"

test("the door injects the follow service, and only the door follows", () => {
    tester.run("realtime-read-only", realtimeReadOnly, { valid: [{ filename: DOOR, code: door(SOUND) }], invalid: [] })
    tester.run("job-progress-shape", jobProgressShape, {
        valid: [],
        invalid: [
            { filename: OTHER, code: door(SOUND), errors: [{ messageId: "followElsewhere" }] },
            { filename: DOOR, code: `${head}export class JobProgressController { constructor(private readonly jobs: JobFollow, private readonly audit: { note(): void }) {}\n stream() { this.audit.note() } }`, errors: [{ messageId: "noProgress" }, { messageId: "noGuard" }, { messageId: "doorCalls" }] },
        ],
    })
})

test("the follow request names the principal, and an owner no client chose", () => {
    tester.run("realtime-topic-scope", realtimeTopicScope, {
        valid: [{ filename: DOOR, code: door(SOUND) }],
        invalid: [
            { filename: DOOR, code: door("{ caller: principal, principalId: roots[0] ?? \"\", roots }"), errors: [{ messageId: "followScope" }] },
            { filename: DOOR, code: door("{ caller: { id: \"x\" }, principalId: principal.id, roots }"), errors: [{ messageId: "followScope" }] },
        ],
    })
})
