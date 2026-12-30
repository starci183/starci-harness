/**
 * Twin tests for the gathered plugin.
 *
 *   node --test src/index.spec.ts
 *
 * The failures worth catching here are the ones a build never reports: two laws publishing one
 * rule name, where whichever imports last silently wins; and a rule that exists but is absent from
 * the recommended set, which reaches a consuming repository switched off and looks adopted.
 * The shared contract lives in ../eslint-canon-be/fixtures/gathered-plugin.ts; what follows is the front end's own.
 */
import assert from "node:assert/strict"
import { readdirSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import plugin, { lawOwners, linterOptions, recommended, ruleDeclarations, ruleOwners, rules, why } from "./index.ts"
import { why as catalogue } from "./lib/why.ts"
import { gatheredPluginSpec } from "../../eslint-canon-be/fixtures/gathered-plugin.ts"

const HERE = dirname(fileURLToPath(import.meta.url))

gatheredPluginSpec({ side: "fe", dir: HERE, plugin, lawOwners, recommended, ruleDeclarations, rules })

/** Every law module of this canon: the sources of `src/` that are no spec, not the index and nothing the laws share. */
const LAWS = readdirSync(HERE, { recursive: true, encoding: "utf8" })
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".spec.ts") && file !== "index.ts" && !/^(lib|types)\//.test(file))

test("fe: every rule is published as its law module declares it: that object, that owner, one declaration, at error", async () => {
  for (const file of LAWS) {
    const law = basename(file, ".ts")
    const module = await import(pathToFileURL(join(HERE, file)).href) as { readonly rules: typeof rules; readonly recommended: Readonly<Record<string, string>> }
    assert.equal(lawOwners.filter((owner) => owner === law).length, 1, `${law} is gathered once`)
    for (const [name, rule] of Object.entries(module.rules)) {
      assert.equal(rules[name], rule, name)
      assert.equal(ruleOwners[name], law, name)
      assert.deepEqual(ruleDeclarations.filter((entry) => entry.name === name), [{ law, name }])
      assert.equal(module.recommended[`starci-fe/${name}`], "error", name)
      assert.equal(recommended[`starci-fe/${name}`], "error", name)
    }
  }
})

test("fe: the plugin publishes the catalogue of whys as lib/why.ts declares it", () => {
  assert.equal(why, catalogue)
})

test("fe: the plugin publishes rules only - no repository audit rides beside it", async () => {
  const module: Readonly<Record<string, unknown>> = await import("./index.ts")
  assert.equal(module.audits, undefined, "the plugin exports rules only; the managed eslint.config.mjs carries the effective config (`rule-off-without-replacement`)")
  assert.equal(module.auditOwners, undefined)
})

test("fe: every FE canon rule is strict - no warn or off rollout", () => {
  const loose = Object.entries(recommended).filter(([, level]) => level !== "error")
  assert.deepEqual(loose, [], "FE canon contains a rule that is not an error")
})

test("fe: the gathered config refuses inline lint directives and reports dead ones", () => {
  assert.deepEqual(linterOptions, { noInlineConfig: true, reportUnusedDisableDirectives: "error" })
})

test("fe: the hardcoded-copy rule is published", () => {
  assert.equal(typeof rules["no-hardcoded-copy"]?.create, "function")
})
