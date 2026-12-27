import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { Machine } from "../../test/doubles.ts"
import { createSteps } from "../create.ts"
import { STEPS_ERROR_CODES } from "../errors.ts"

const world = (environment: Readonly<Record<string, string>> = {}) => {
    const machine = new Machine()
    return { machine, steps: createSteps(machine.settings({ environment: (name) => environment[name] }), machine.parts) }
}

const passphrase = { env: "SHOP_PASSPHRASE", confirm: true, least: 8 }

describe("ask", () => {
    it("takes the environment first and masks what it took", async () => {
        const { machine, steps } = world({ SHOP_PASSPHRASE: "open sesame" })

        assert.equal(await steps.asker.ask("passphrase", passphrase), "open sesame")

        assert.deepEqual(machine.screen.asked, [])
        assert.equal(steps.secrets.mask("say open sesame"), "say [secret]")
    })

    it("asks a person, hidden and twice, when the environment has none", async () => {
        const { machine, steps } = world({ SHOP_PASSPHRASE: "" })
        machine.screen.answers = ["open sesame", "open sesame"]

        assert.equal(await steps.asker.ask("passphrase", passphrase), "open sesame")

        assert.deepEqual(machine.screen.asked, [
            { question: "Passphrase: ", hidden: true },
            { question: "Once more: ", hidden: true },
        ])
    })

    it("refuses two that differ, one that is short and none at all, and names the variable", async () => {
        const { machine, steps } = world()
        machine.screen.answers = ["open sesame", "open sesami"]
        await assert.rejects(steps.asker.ask("passphrase", passphrase), { code: STEPS_ERROR_CODES.SecretDiffers })
        machine.screen.answers = ["short"]
        await assert.rejects(steps.asker.ask("passphrase", { ...passphrase, confirm: false }), { code: STEPS_ERROR_CODES.SecretShort, params: { least: 8 } })
        await assert.rejects(steps.asker.ask("passphrase", passphrase), { code: STEPS_ERROR_CODES.SecretMissing, params: { name: "The passphrase", variable: "SHOP_PASSPHRASE" } })
    })
})

describe("confirmWord", () => {
    it("ends on exactly the word and refuses anything else", async () => {
        const { machine, steps } = world()
        machine.screen.answers = ["restore ", "yes", null]

        await steps.asker.confirmWord("sure", "restore")
        assert.deepEqual(machine.screen.asked, [{ question: "Type restore: ", hidden: false }])
        await assert.rejects(steps.asker.confirmWord("sure", "restore"), { code: STEPS_ERROR_CODES.WordMissing })
        await assert.rejects(steps.asker.confirmWord("sure", "restore"), { code: STEPS_ERROR_CODES.WordMissing })
    })
})
