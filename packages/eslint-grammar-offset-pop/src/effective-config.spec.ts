/** The Offset Pop factories resolve, file by file, to the rule levels it had before Common was split out, plus the two Fragment rules the canon handed to Common. */
import assert from "node:assert/strict"
import test from "node:test"
import { baseline, expectedAfterSplit, resolveFiles } from "../../eslint-grammar-common/fixtures/effective-config.ts"
import { offsetPopGrammarConfig, offsetPopGrammarPackagesConfig } from "./index.ts"

const view = { repoRoot: process.cwd(), profile: "fe" as const, grammar: "offset-pop" as const, slotOf: () => "fe.components" }

for (const [name, factory] of [["config", offsetPopGrammarConfig], ["packages", offsetPopGrammarPackagesConfig]] as const) {
  test(`offset-pop resolves the same rule levels as before the split (${name})`, async () => {
    const found = await resolveFiles(factory({ hfs: view }))
    for (const file of baseline.fixtureFiles) {
      const expected = expectedAfterSplit(`offset-pop/${name}`, file)
      const actual = found[file]
      if (expected === null) assert.equal(actual, null, `offset-pop/${name} ${file} stays unlinted`)
      else assert.deepEqual(actual?.rules, expected, `offset-pop/${name} ${file}`)
    }
  })
}

test("offset-pop shares the Grammar's minor line and peers Common, not the core grammar's lint", async () => {
  const { readFileSync } = await import("node:fs")
  const read = (path: string): { version: string; peerDependencies: Record<string, string> } => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"))
  const minor = (version: string): string => version.split(".").slice(0, 2).join(".")
  const self = read("../package.json")
  assert.equal(minor(self.version), minor(read("../../grammar/package.json").version))
  assert.equal(self.peerDependencies["@starci/eslint-grammar-common"], `~${minor(read("../../eslint-grammar-common/package.json").version)}.0`)
  assert.equal(self.peerDependencies["@starci/eslint-grammar-core"], undefined)
})
