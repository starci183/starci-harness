import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { counter, gauge, histogram } from "./definition.ts"
import type { LabelLists } from "./definition.ts"
import { sharedMetrics } from "./shared.ts"

const help = "What it counts."
const refusal = (why: RegExp): ((error: unknown) => boolean) => (error) => error instanceof Error && Reflect.get(error, "code") === "MONITOR_METRIC_INVALID" && why.test(error.message)

describe("the declaration of a metric", () => {
    it("keeps what it was given", () => {
        const metric = histogram({ name: "shop_unlock_seconds", help, labels: { outcome: ["ok", "failed"] }, buckets: [1, 5, 30] })
        assert.deepEqual({ ...metric }, { kind: "histogram", name: "shop_unlock_seconds", help, labels: { outcome: ["ok", "failed"] }, buckets: [1, 5, 30] })
        assert.deepEqual(gauge({ name: "shop_days_left", help }).labels, {})
    })

    const refused: readonly (readonly [string, RegExp, LabelLists])[] = [
        ["a label that names a person", /email says a person/u, { email: ["a"] }],
        ["a label that names an id", /order_id says a person, an id/u, { order_id: ["a"] }],
        ["a label Prometheus writes itself", /job is one that Prometheus writes/u, { job: ["mail"] }],
        ["a label without values", /brings no list/u, { outcome: [] }],
        ["a value listed twice", /twice/u, { outcome: ["ok", "ok"] }],
        ["a value that is an e-mail", /no plain name/u, { kind: ["a@b.vn"] }],
        ["a value that is free text", /no plain name/u, { kind: ["not a name"] }],
        ["a value that is a phone number", /looks like an id/u, { kind: ["0901234567"] }],
        ["a value that is a uuid", /looks like an id/u, { kind: ["3f2504e0-4f89-41d3-9a0c-0305e82c3301"] }],
        ["more series than a metric may have", /1600 series/u, { first: Array.from({ length: 40 }, (_, at) => `a${String(at)}`), second: Array.from({ length: 40 }, (_, at) => `b${String(at)}`) }],
    ]
    for (const [what, why, labels] of refused) {
        it(`refuses ${what}`, () => { assert.throws(() => counter({ name: "shop_orders_total", help, labels }), refusal(why)) })
    }

    it("refuses a label without a closed list, as an untyped caller writes it", () => {
        const open = { outcome: undefined } as unknown as LabelLists
        assert.throws(() => counter({ name: "shop_orders_total", help, labels: open }), refusal(/brings no list/u))
    })

    it("refuses a name that says the wrong thing", () => {
        assert.throws(() => counter({ name: "shop_orders", help }), refusal(/ends in _total/u))
        assert.throws(() => gauge({ name: "shop_orders_total", help }), refusal(/only the name of a counter/u))
        assert.throws(() => gauge({ name: "shop_wait_ms", help }), refusal(/in seconds/u))
        assert.throws(() => gauge({ name: "Shop-Wait", help }), refusal(/lower case/u))
        assert.throws(() => counter({ name: "starci_orders_total", help }), refusal(/take sharedMetrics/u))
        assert.throws(() => counter({ name: "shop_orders_total", help: " " }), refusal(/says nothing/u))
    })

    it("refuses buckets that do not rise", () => {
        assert.throws(() => histogram({ name: "shop_wait_seconds", help, buckets: [] }), refusal(/no buckets/u))
        assert.throws(() => histogram({ name: "shop_wait_seconds", help, buckets: [1, 1] }), refusal(/do not rise/u))
    })
})

describe("the shared metrics", () => {
    it("take the lists of the app and keep name and labels", () => {
        const ai = sharedMetrics.ai({ providers: ["openai", "other"], tiers: ["fast"], operations: ["embed"] })
        assert.deepEqual(Object.values(ai).map(({ name }) => name), ["starci_ai_request_duration_seconds", "starci_ai_tokens_total", "starci_ai_errors_total", "starci_ai_provider_keys_dropped_total"])
        assert.deepEqual(sharedMetrics.signIns({ methods: ["password"] }).labels, { method: ["password"], outcome: ["ok", "failed"] })
        const others = [sharedMetrics.webhooks({ doors: ["hook"], outcomes: ["taken"] }), sharedMetrics.mail(), sharedMetrics.payments(), sharedMetrics.signUps(), sharedMetrics.rateLimited({ tiers: ["login"] })]
        assert.deepEqual(others.map(({ name }) => name), ["starci_webhook_received_total", "starci_mail_sent_total", "starci_payment_events_total", "starci_auth_sign_ups_total", "starci_http_rate_limited_total"])
    })
})
