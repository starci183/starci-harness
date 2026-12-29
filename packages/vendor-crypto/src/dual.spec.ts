import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { test } from "node:test"

/** A CommonJS and an ESM consumer get one and the same build. Needs the built `dist` (`npm test` builds first). */
test("require and import answer the same function and the same error class", async () => {
    const name = "@starci/vendor-crypto"
    const required = createRequire(import.meta.url)(name) as Record<string, unknown>
    const imported = (await import(name)) as Record<string, unknown>
    assert.deepEqual(Object.keys(required).sort(), ["VendorCryptoError", "vendorCrypto"])
    for (const key of Object.keys(required)) assert.equal(imported[key], required[key])
})
