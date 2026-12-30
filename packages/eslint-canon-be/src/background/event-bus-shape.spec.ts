/**
 * Twin tests for the event-bus law (`be-event-bus-shape` `BE_EVENT_BUS_SHAPE`): a
 * subscription is static data. The @starci/hfs templates of the receipt event and the event bus pass both rules.
 *
 *   node --test src/background/event-bus-shape.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { canonRuleTester } from "../../fixtures/rule-tester.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { at, BE_DECLARATION, TYPED_ROOT } from "../../fixtures/typed/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { eventSubscriptionStatic, rules } from "./event-bus-shape.ts"

const tester = canonRuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
    settings: { starci: { hfs: hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT) } },
})
const REACTOR = at("src/features/reactors/mailer/transport/message/order-paid.consumer.ts")

const SUBSCRIBE_HEAD = "import { InjectEventConsumerRegistry, BILLING_ORDER_PAID_MAILER_TOPIC_QUEUE } from \"@modules/platform/event-bus\"\ndeclare const registry: { subscribe(queue: string, consumer: unknown, options?: object): void }\ndeclare const consumer: unknown\n"

test("the law publishes its rule under its name", () => {
    assert.equal(rules["event-subscription-static"], eventSubscriptionStatic)
})

test("event-subscription-static: a subscription names an imported topic-queue constant and literal options", () => {
    tester.run("event-subscription-static", eventSubscriptionStatic, {
        valid: [
            { filename: REACTOR, code: `${SUBSCRIBE_HEAD}registry.subscribe(BILLING_ORDER_PAID_MAILER_TOPIC_QUEUE, consumer)` },
            { filename: REACTOR, code: `${SUBSCRIBE_HEAD}registry.subscribe(BILLING_ORDER_PAID_MAILER_TOPIC_QUEUE, consumer, { maxDeliveries: 8 })` },
            { filename: REACTOR, code: "declare const emitter: { subscribe(topic: string, handler: unknown): void }\nemitter.subscribe(\"anything\", () => undefined)" },
        ],
        invalid: [
            { filename: REACTOR, code: `${SUBSCRIBE_HEAD}registry.subscribe("billing_order_paid__mailer", consumer)`, errors: [{ messageId: "queue" }] },
            { filename: REACTOR, code: `${SUBSCRIBE_HEAD}const LOCAL_TOPIC_QUEUE = "q"\nregistry.subscribe(LOCAL_TOPIC_QUEUE, consumer)`, errors: [{ messageId: "queue" }] },
            { filename: REACTOR, code: `${SUBSCRIBE_HEAD}declare const name: string\nregistry.subscribe(\`\${name}__mailer\`, consumer)`, errors: [{ messageId: "queue" }] },
            { filename: REACTOR, code: `${SUBSCRIBE_HEAD}declare const budget: number\nregistry.subscribe(BILLING_ORDER_PAID_MAILER_TOPIC_QUEUE, consumer, { maxDeliveries: budget })`, errors: [{ messageId: "options" }] },
        ],
    })
})

