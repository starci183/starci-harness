/**
 * Twin tests for the bus owner law (`be-infra-owner` `BE_INFRA_OWNER`, judged by `infra-import-owner`): `eventemitter2` and `nats`
 * are dependencies of `@starci/bus` and no app file imports them, and the package is imported only by
 * `platform/event-bus`. Older HFS peers also assign the database adapter to `integrations/bus`.
 *
 *   node --test src/architecture/bus-package.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { fixtureHfs } from "../../fixtures/typed/tester.ts"

const packageUse = Object.hasOwn(fixtureHfs().ruleParams, "packageUse")

test("the slot manifest gives @starci/bus to the declared bus owners, and eventemitter2 and nats to nobody", () => {
    const table = fixtureHfs().ruleParams.infraOwners
    assert.deepEqual(table["@starci/bus"], packageUse ? ["platform/event-bus"] : ["platform/event-bus", "integrations/bus"])
    assert.deepEqual(table.eventemitter2, [])
    assert.deepEqual(table.nats, [])
})
