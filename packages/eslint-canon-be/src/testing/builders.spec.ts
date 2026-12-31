/**
 * Twin tests for the builder rules (`be-test-builder-arranges`, `be-test-builder-home`, `be-test-row-by-builder`, `be-test-constraints-on`, contexts/code/test.md).
 *
 *   node --test src/testing/builders.spec.ts
 */
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { builderArrangesOnly } from "./builders.ts"

const UNIT = at("src/modules/domain/order/order.service.spec.ts")
const BUILDER = at("src/tests/fixtures/builders/order.builder.ts")
const WORLD = at("src/tests/world/seed.ts")
const tester = plainTester()

test("contexts/code/test.md: a builder arranges data only, with deterministic defaults", () => {
    tester.run("builder-arranges-only", builderArrangesOnly, {
        valid: [
            { filename: BUILDER, code: 'const CREATED_AT = new Date("2026-01-01T00:00:00.000Z")\nexport const commissionRow = (overrides = {}) => ({ id: "commission-1", createdAt: CREATED_AT, bps: 3000, ...overrides })' },
            { filename: BUILDER, code: "declare const ids: { next(): string }\nexport const accrueInput = (overrides = {}) => ({ orderId: ids.next(), ...overrides })" },
            // a local named like a framework global is not one
            { filename: BUILDER, code: "const test = (x: number) => x\nexport const value = test(1)" },
            { filename: BUILDER, code: "declare const seeded: { next(): number }\nexport const n = seeded.next()" },
            // not a builder: the rule has nothing to say
            { filename: UNIT, code: "it('x', () => { expect(1).toBe(1) })" },
            { filename: WORLD, code: "export const at = Date.now()" },
        ],
        invalid: [
            { filename: BUILDER, code: "export const arrange = (row: object) => { expect(row).toBeDefined(); return row }", errors: [{ messageId: "assertion" }] },
            { filename: BUILDER, code: 'import { expect } from "@jest/globals"\nexport const noop = 1', errors: [{ messageId: "assertion" }] },
            { filename: BUILDER, code: "export const stub = jest.fn()", errors: [{ messageId: "assertion" }] },
            { filename: BUILDER, code: "describe('x', () => {})", errors: [{ messageId: "assertion" }] },
            { filename: BUILDER, code: "export const at = Date.now()", errors: [{ messageId: "random" }] },
            { filename: BUILDER, code: "export const at = new Date()", errors: [{ messageId: "random" }] },
            { filename: BUILDER, code: "export const n = Math.random()", errors: [{ messageId: "random" }] },
            { filename: BUILDER, code: 'import { randomUUID } from "node:crypto"\nexport const id = randomUUID()', errors: [{ messageId: "random" }] },
            { filename: BUILDER, code: 'import crypto from "node:crypto"\nexport const id = crypto.randomUUID()\nexport const b = crypto.randomBytes(4)', errors: [{ messageId: "random" }, { messageId: "random" }] },
        ],
    })
})
