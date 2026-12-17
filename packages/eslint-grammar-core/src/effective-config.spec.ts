/** The core family's factories resolve, file by file, to the rule levels `@starci/eslint-grammar-core` had before Common was split out, plus the two Fragment rules the canon handed to Common. */
import assert from "node:assert/strict"
import test from "node:test"
import { baseline, expectedAfterSplit, resolveFiles } from "../../eslint-grammar-common/fixtures/effective-config.ts"
import { commonGrammarConfig, rules } from "@starci/eslint-grammar-common"
import plugin, { coreGrammarConfig, coreGrammarPackagesConfig } from "./index.ts"

const view = { repoRoot: process.cwd(), profile: "fe" as const, grammar: "core" as const, slotOf: () => "fe.components" }

for (const [name, factory] of [["config", coreGrammarConfig], ["packages", coreGrammarPackagesConfig]] as const) {
  test(`core resolves the same rule levels as before the split (${name})`, async () => {
    const found = await resolveFiles(factory({ hfs: view }))
    for (const file of baseline.fixtureFiles) {
      const expected = expectedAfterSplit(`core/${name}`, file)
      const actual = found[file]
      if (expected === null) assert.equal(actual, null, `core/${name} ${file} stays unlinted`)
      else assert.deepEqual(actual?.rules, expected, `core/${name} ${file}`)
    }
  })
}

test("core adds no rule of its own: its plugin and config are Common's with the core family selected", () => {
  assert.equal(plugin.rules, rules)
  assert.deepEqual(coreGrammarConfig({ hfs: view }).map((block) => block.rules), commonGrammarConfig({ hfs: view, family: "core" }).map((block) => block.rules))
  assert.throws(() => coreGrammarConfig({ hfs: { ...view, grammar: "offset-pop" as never } }), /does not match the selected Grammar/)
})

test("core shares the Grammar's minor line and peers Common by that line", async () => {
  const { readFileSync } = await import("node:fs")
  const read = (path: string): { version: string; peerDependencies: Record<string, string> } => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"))
  const minor = (version: string): string => version.split(".").slice(0, 2).join(".")
  const self = read("../package.json")
  assert.equal(minor(self.version), minor(read("../../grammar/package.json").version))
  assert.equal(self.peerDependencies["@starci/eslint-grammar-common"], `~${minor(read("../../eslint-grammar-common/package.json").version)}.0`)
})
