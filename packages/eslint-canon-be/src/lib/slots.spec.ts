/** `slots.ts`: where a module specifier leads, told from its text and the path of the file that writes it. */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainHfs } from "../../fixtures/plain-tester.ts"
import { ownerOfModule, pathOfModule, tierOfModule } from "./slots.ts"

const hfs = plainHfs()
const SERVICE = at("src/modules/domain/order/order.service.ts")

test("an alias and a relative path lead to the same slot; a package leads to none", () => {
    assert.equal(pathOfModule(hfs, SERVICE, "@modules/platform/http"), "src/modules/platform/http")
    assert.equal(pathOfModule(hfs, SERVICE, "../../platform/http"), "src/modules/platform/http")
    assert.equal(pathOfModule(hfs, SERVICE, "typeorm"), null)
    assert.equal(tierOfModule(hfs, SERVICE, "@modules/integrations/stripe"), "integrations")
    assert.equal(tierOfModule(hfs, SERVICE, "@modules/integrations/stripe/stripe.client"), "integrations")
    assert.equal(tierOfModule(hfs, SERVICE, "../../platform/http/http.client"), "platform")
    assert.equal(tierOfModule(hfs, SERVICE, "@modules/domain/order"), "domain")
    assert.equal(tierOfModule(hfs, SERVICE, "@nestjs/common"), null)
    assert.equal(ownerOfModule(hfs, SERVICE, "@modules/domain/billing"), "src/modules/domain/billing")
})
