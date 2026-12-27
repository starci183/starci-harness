import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { holdsBytes, knownSecrets } from "./secrets.ts"

describe("knownSecrets", () => {
    it("masks a secret, each line of one, and a longer one before the one inside it", () => {
        const secrets = knownSecrets()
        secrets.learn("abcdef")
        secrets.learn("abcdefghij")
        secrets.learn("-----BEGIN\nMIIB1234\n-----END")

        assert.equal(secrets.mask("a abcdefghij b abcdef"), "a [secret] b [secret]")
        assert.equal(secrets.mask("line MIIB1234"), "line [secret]")
    })

    it("knows a secret as JSON, a URL and base64 write it", () => {
        const secrets = knownSecrets()
        const secret = 'p"ss w?rd/é1'
        secrets.learn(secret)

        for (const form of [JSON.stringify(secret), encodeURIComponent(secret), Buffer.from(secret).toString("base64"), Buffer.from(secret).toString("base64url")]) {
            assert.equal(secrets.mask(`tool answered ${form}`).includes("[secret]"), true, form)
            assert.equal(secrets.mask(`tool answered ${form}`).includes("w%3Frd"), false)
            assert.equal(secrets.holds({ line: form }), true, form)
        }
        secrets.learn("half \ud800 a character")
    })

    it("sees bytes anywhere in a value", () => {
        assert.equal(holdsBytes({ list: [{ key: Buffer.from("x") }] }), true)
        assert.equal(holdsBytes({ key: new ArrayBuffer(1) }), true)
        assert.equal(holdsBytes({ list: [1, null, "text"] }), false)
    })

    it("leaves short words alone", () => {
        const secrets = knownSecrets()
        secrets.learn("admin")

        assert.equal(secrets.mask("the admin page"), "the admin page")
        assert.equal(secrets.holds("admin"), false)
    })

    it("finds a secret anywhere in a value, whatever JSON would make of it", () => {
        const secrets = knownSecrets()
        secrets.learn('quo"te\\back')

        assert.equal(secrets.holds({ list: [1, null, { deep: 'x quo"te\\back' }] }), true)
        assert.equal(secrets.holds({ 'quo"te\\back': 1 }), true)
        assert.equal(secrets.holds({ list: [1, true] }), false)
    })
})
