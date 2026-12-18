/** Common selected for either family resolves, file by file, to the rule levels the Grammar lint had before the split, plus the two Fragment rules the canon handed over. */
import assert from "node:assert/strict"
import test from "node:test"
import { baseline, expectedAfterSplit, resolveFiles } from "../fixtures/effective-config.ts"
import { commonGrammarConfig, commonGrammarPackagesConfig } from "./index.ts"

for (const family of ["core", "offset-pop"] as const) {
  const view = { repoRoot: process.cwd(), profile: "fe" as const, grammar: family, slotOf: () => "fe.components" }
  for (const [name, factory] of [["config", commonGrammarConfig], ["packages", commonGrammarPackagesConfig]] as const) {
    test(`Common with ${family} selected resolves the same rule levels as before the split (${name})`, async () => {
      const found = await resolveFiles(factory({ hfs: view, family }))
      assert.deepEqual(Object.keys(found), [...baseline.fixtureFiles])
      for (const file of baseline.fixtureFiles) {
        const expected = expectedAfterSplit(`${family}/${name}`, file)
        const actual = found[file]
        if (expected === null) {
          assert.equal(actual, null, `${family}/${name} ${file} stays unlinted`)
          continue
        }
        assert.ok(actual, `${family}/${name} ${file} is linted`)
        assert.deepEqual(actual.rules, expected, `${family}/${name} ${file}`)
        assert.deepEqual(actual.plugins, baseline.linterOptions[0])
        assert.equal(actual.noInlineConfig, baseline.linterOptions[1])
      }
    })
  }
}

test("the baseline is the whole of the former rule set: 58 rules, the counting cohort at warn, nothing off", () => {
  const sets = Object.values(baseline.ruleSets)
  assert.equal(sets.length, 1)
  const entries = sets[0] ?? []
  assert.equal(entries.length, 58)
  assert.deepEqual(entries.filter((entry) => entry.endsWith(":1")).map((entry) => entry.slice(0, -2)).sort(), [
    "starci-grammar/link-placement",
    "starci-grammar/no-raw-spacing-style",
    "starci-grammar/no-raw-type-size",
    "starci-grammar/one-control-size",
  ])
  assert.equal(entries.filter((entry) => entry.endsWith(":0")).length, 0)
  const effective = expectedAfterSplit("core/config", "apps/web/src/app/page.tsx")
  assert.ok(effective !== null)
  assert.deepEqual(Object.entries(effective).filter(([, level]) => level !== 2), [], "every resolved rule after A18-06 promotion is error (2)")
})
