/**
 * Twin tests for the gathered back-end plugin.
 *
 *   node --test src/index.spec.ts
 *
 * The failures worth catching here are the ones a build never reports: a law module nobody imported,
 * whose rules then ship as a document; two laws publishing one rule name, where whichever imports
 * last silently wins; and a rule absent from the recommended set, which reaches a consuming
 * repository switched off while looking adopted. The shared contract lives in
 * ./fixtures/gathered-plugin.ts; what follows is the back end's own.
 */
import assert from "node:assert/strict"
import { readdirSync } from "node:fs"
import { fileURLToPath, pathToFileURL } from "node:url"
import { basename, dirname, join } from "node:path"
import test from "node:test"
import plugin, { lawOwners, recommended, ruleDeclarations, ruleOwners, rules } from "./index.ts"
import { gatheredPluginSpec, SUPPORT } from "../fixtures/gathered-plugin.ts"
import type { RuleEntry } from "./lib/rule.ts"

const HERE = dirname(fileURLToPath(import.meta.url))

gatheredPluginSpec({ side: "be", dir: HERE, plugin, lawOwners, recommended, ruleDeclarations, rules })

// The spec of one law judges its own module; what the plugin makes of each module is proven here, for every one.
test("be: every law's rules are registered under its file name, owned once, at the level the law asks", async () => {
    const files = readdirSync(HERE, { recursive: true, encoding: "utf8" })
        .map((file) => file.replaceAll("\\", "/"))
        .filter((file) => !SUPPORT.has(file.split("/")[0] ?? "") && file.endsWith(".ts") && !/\.spec\.ts$|\.d\.ts$|^index\.ts$/.test(file))
    assert.ok(files.length > 0)
    for (const file of files) {
        const law = basename(file, ".ts")
        const declared = (await import(pathToFileURL(join(HERE, file)).href)) as { readonly rules: Readonly<Record<string, unknown>>; readonly recommended: Readonly<Record<string, RuleEntry>> }
        assert.equal(lawOwners.filter((owner) => owner === law).length, 1, `${law} is gathered once`)
        for (const [name, rule] of Object.entries(declared.rules)) {
            assert.equal(rules[name], rule, `${name} of ${law} is not the published rule`)
            assert.equal(plugin.rules[name], rule, `${name} of ${law} is not in the plugin`)
            assert.equal(ruleOwners[name], law, `${name} is owned by ${law}`)
            assert.deepEqual(ruleDeclarations.filter((entry) => entry.name === name), [{ law, name }])
        }
        for (const [key, entry] of Object.entries(declared.recommended)) assert.deepEqual(recommended[key], entry, `${key} of ${law} keeps its level`)
    }
})

test("be: every level is one a linter understands", () => {
    // A law may ask for a stock rule WITH options - `["error", { ... }]` - so the level is the head
    // of the entry rather than the entry itself. Reading only the plain form reported those as
    // broken, which is the gate being wrong about a shape ESLint has always accepted.
    const levelOf = (entry: RuleEntry): unknown => (Array.isArray(entry) ? entry[0] : entry)
    const levels: readonly unknown[] = ["error", "warn", "off"]
    const strange = Object.entries(recommended).filter(
        ([, entry]) => !levels.includes(levelOf(entry)),
    )
    assert.deepEqual(strange, [], "a level no linter accepts silently disables the rule it belongs to")
})

