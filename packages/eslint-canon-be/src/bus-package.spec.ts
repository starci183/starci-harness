/**
 * Twin tests for the bus owner law (R90 `BE_INFRA_OWNER`, judged by `infra-import-owner`): `eventemitter2` and `nats`
 * are dependencies of `@starci/bus` and no app file imports them, and the package is imported only by
 * `platform/event-bus` or `integrations/bus`.
 *
 *   node --test src/bus-package.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { canonRuleTester } from "../fixtures/rule-tester.ts"
import { at, fixtureHfs } from "../fixtures/typed/tester.ts"
import { infraImportOwner } from "./infra-owner.ts"

const tester = canonRuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
    settings: { starci: { hfs: fixtureHfs() } },
})

const PLATFORM_BUS = at("src/modules/platform/event-bus/event-bus.module.ts")
const PLATFORM_BUS_SPEC = at("src/modules/platform/event-bus/event-bus.service.spec.ts")
const INTEGRATION_BUS = at("src/modules/integrations/bus/bus.module.ts")
const DOMAIN = at("src/modules/domain/order/order.service.ts")
const OTHER_INTEGRATION = at("src/modules/integrations/mail/mail.module.ts")

const PACKAGE = `import { BusModule } from "@starci/bus"; export const m = BusModule`
const TESTING = `import { createMemoryBus } from "@starci/bus/testing"; export const s = createMemoryBus`

test("the slot manifest gives @starci/bus to platform/event-bus and integrations/bus, and eventemitter2 and nats to nobody", () => {
    const table = fixtureHfs().ruleParams.infraOwners
    assert.deepEqual(table["@starci/bus"], ["platform/event-bus", "integrations/bus"])
    assert.deepEqual(table.eventemitter2, [])
    assert.deepEqual(table.nats, [])
})

test("infra-import-owner: @starci/bus belongs to platform/event-bus and integrations/bus while eventemitter2 and nats belong to nobody", () => {
    tester.run("infra-import-owner", infraImportOwner, {
        valid: [
            { filename: PLATFORM_BUS, code: PACKAGE },
            { filename: PLATFORM_BUS, code: `import type { BusClient } from "@starci/bus"; export type B = BusClient` },
            { filename: PLATFORM_BUS_SPEC, code: TESTING },
            { filename: INTEGRATION_BUS, code: PACKAGE },
        ],
        invalid: [
            { filename: DOMAIN, code: PACKAGE, errors: [{ messageId: "foreign" }] },
            { filename: DOMAIN, code: TESTING, errors: [{ messageId: "foreign" }] },
            { filename: OTHER_INTEGRATION, code: PACKAGE, errors: [{ messageId: "foreign" }] },
            { filename: PLATFORM_BUS, code: `import { EventEmitter2 } from "eventemitter2"; export const e = EventEmitter2`, errors: [{ messageId: "nowhere" }] },
            { filename: INTEGRATION_BUS, code: `import { connect } from "nats"; export const c = connect`, errors: [{ messageId: "nowhere" }] },
            { filename: DOMAIN, code: `const nats = require("nats"); export { nats }`, errors: [{ messageId: "nowhere" }] },
            { filename: DOMAIN, code: `export const load = () => import("eventemitter2")`, errors: [{ messageId: "nowhere" }] },
        ],
    })
})
