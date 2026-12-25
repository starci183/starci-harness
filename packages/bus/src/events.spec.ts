import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { isDomainError } from "@starci/common"
import { BUS_ERROR_CODES, BusError, assertValidCorrelationId, defineEvent } from "./index.ts"

interface OrderPlaced {
    readonly orderId: string
    readonly totalCents: number
}

const parseOrderPlaced = (raw: unknown): OrderPlaced => {
    if (typeof raw !== "object" || raw === null) {
        throw new Error("expected object")
    }
    const candidate = raw as Partial<OrderPlaced>
    if (typeof candidate.orderId !== "string" || typeof candidate.totalCents !== "number") {
        throw new Error("missing fields")
    }
    return { orderId: candidate.orderId, totalCents: candidate.totalCents }
}

describe("defineEvent and BusError", () => {
    it("creates and parses valid typed domain events", () => {
        const orderPlaced = defineEvent({
            topic: "orders.placed",
            version: 1,
            consumers: ["ledger"],
            parse: parseOrderPlaced,
        })

        assert.equal(orderPlaced.topic, "orders.placed")
        assert.equal(orderPlaced.version, 1)

        const event = orderPlaced.create({ orderId: "ord-1", totalCents: 2500 }, "order:ord-1")
        assert.deepEqual(event, {
            topic: "orders.placed",
            version: 1,
            consumers: ["ledger"],
            payload: { orderId: "ord-1", totalCents: 2500 },
            dedupeKey: "order:ord-1",
        })

        const parsed = orderPlaced.parse({ orderId: "ord-2", totalCents: 100 })
        assert.deepEqual(parsed, { orderId: "ord-2", totalCents: 100 })
    })

    it("rejects invalid topic, version, dedupeKey, correlationId, and payload", () => {
        assert.throws(
            () => defineEvent({ topic: "   ", version: 1, consumers: ["ledger"], parse: parseOrderPlaced }),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.InvalidTopic && err.kind === "invalid",
        )

        assert.throws(
            () => defineEvent({ topic: "bad topic", version: 1, consumers: ["ledger"], parse: parseOrderPlaced }),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.InvalidTopic,
        )

        assert.throws(
            () => defineEvent({ topic: "orders.placed", version: 0, consumers: ["ledger"], parse: parseOrderPlaced }),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.InvalidVersion,
        )

        const orderPlaced = defineEvent({
            topic: "orders.placed",
            version: 2,
            consumers: ["ledger"],
            parse: parseOrderPlaced,
        })

        assert.throws(
            () => orderPlaced.create({ orderId: "ord-1", totalCents: 10 }, "  "),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.InvalidDedupeKey,
        )

        assert.throws(
            () => orderPlaced.parse("not-an-object"),
            (err: unknown) =>
                err instanceof BusError &&
                isDomainError(err) &&
                err.code === BUS_ERROR_CODES.PayloadInvalid &&
                err.params.topic === "orders.placed" &&
                err.params.version === 2,
        )

        assert.throws(
            () => assertValidCorrelationId("   "),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.InvalidCorrelationId,
        )

        assert.equal(assertValidCorrelationId("corr-123"), "corr-123")
    })

    it("refuses a contract without a consumer, with a blank one or with the same one twice", () => {
        for (const consumers of [[], [" "], ["ledger", "ledger"]]) {
            assert.throws(
                () => defineEvent({ topic: "orders.placed", version: 1, consumers, parse: parseOrderPlaced }),
                (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.NoConsumer && err.params.topic === "orders.placed",
            )
        }
    })

    it("preserves a BusError thrown directly by a custom parser", () => {
        const custom = defineEvent({
            topic: "custom.event",
            version: 1,
            consumers: ["ledger"],
            parse: (): { readonly ok: true } => {
                throw new BusError(BUS_ERROR_CODES.PayloadInvalid, { params: { reason: "custom" } })
            },
        })

        assert.throws(
            () => custom.parse({}),
            (err: unknown) => err instanceof BusError && err.params.reason === "custom",
        )
    })
})
