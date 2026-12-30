/**
 * The one door to a weak format a vendor demands (`contexts/code/be/infra/vendor-format.yaml`): a raw MD5 or AES-CBC in a file of an app stays
 * refused by the Sonar way block, and a use of `@starci/vendor-crypto` passes it.
 *
 *   node --test src/code/vendor-crypto-door.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { TSESLint } from "@typescript-eslint/utils"
import tsParser from "@typescript-eslint/parser"
import sonarjs from "eslint-plugin-sonarjs"
import { sonarWayRules } from "../../runtime/scripts/lib/sonar-way.mjs"

const DOOR_RULES = ["sonarjs/hashing", "sonarjs/encryption-secure-mode"]
const linter = new TSESLint.Linter({ configType: "flat" })
// The two rules at the setting the Sonar way block gives them, over a provider's client.
const refusedBy = (code: string): (string | null)[] => {
    const { rules } = sonarWayRules(sonarjs, "be")
    const picked = Object.fromEntries(Object.entries(rules).filter(([name]) => DOOR_RULES.includes(name))) as TSESLint.FlatConfig.Rules
    const config: TSESLint.FlatConfig.ConfigArray = [{ files: ["**/*.ts"], languageOptions: { parser: tsParser } }, { files: ["**/*.ts"], plugins: { sonarjs }, rules: picked }]
    return linter.verify(code, config, { filename: "src/modules/integrations/acme/acme.client.ts" }).map((message) => message.ruleId)
}

test("a raw MD5 and a raw AES-CBC in an app file are refused", () => {
    const md5 = 'import { createHash } from "node:crypto"\nexport const sum = (data: string) => createHash("md5").update(data).digest("hex")\n'
    const cbc = 'import { createCipheriv } from "node:crypto"\nexport const seal = (key: Buffer, iv: Buffer) => createCipheriv("aes-256-cbc", key, iv)\n'
    assert.deepEqual(refusedBy(md5), ["sonarjs/hashing"])
    assert.deepEqual(refusedBy(cbc), ["sonarjs/encryption-secure-mode"])
})

test("a use of @starci/vendor-crypto passes both rules", () => {
    const door = [
        'import { vendorCrypto } from "@starci/vendor-crypto"',
        'const acme = vendorCrypto({ vendor: "Acme", reason: "the checksum field", docs: "https://docs.acme.example/checksum" })',
        'export const sum = (data: string) => acme.md5(data).toString("hex")',
        'export const seal = (key: string, iv: string, data: string) => acme.encryptAesCbc({ key, iv, data }).toString("base64")',
        "",
    ].join("\n")
    assert.deepEqual(refusedBy(door), [])
})
