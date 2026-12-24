/** Package and factory contracts prove family adoption alongside the independent universal canon. */
import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import test, { after } from "node:test"
import { Linter } from "eslint"
import type { Rule } from "eslint"
import { parseYaml } from "@starci/hfs/runtime/engine/yaml.mjs"
import { gatheredPluginSpec } from "../../eslint-canon-be/fixtures/gathered-plugin.ts"
import { FE_DECLARATION, fixtureHfs } from "../../eslint-canon-fe/fixtures/typed/tester.ts"
import { rules as universal } from "../../eslint-canon-fe/src/index.ts"
import plugin, { lawOwners, recommended, ruleDeclarations, rules, grammarConfig, why } from "./index.ts"
import { RULE_OWNERSHIP } from "./lib/rule-contract.ts"

/**
 * The gathered-plugin contract lists the law modules of a folder by their `.mjs` names. The sources here are `.ts`, so the
 * folder it reads is a mirror of this one with every law module named as the contract expects.
 */
const SOURCE_DIR = dirname(fileURLToPath(import.meta.url))
const lawFolder = mkdtempSync(join(tmpdir(), "grammar-core-laws-"))
for (const name of readdirSync(SOURCE_DIR)) {
  // `families.ts` is the registry of family names, not a law
  if (name.endsWith(".ts") && !name.endsWith(".d.ts") && name !== "families.ts") writeFileSync(join(lawFolder, name.replace(/\.ts$/, ".mjs")), "")
}
after(() => rmSync(lawFolder, { recursive: true, force: true }))

const pluginRules = plugin.rules
assert.ok(pluginRules, "the plugin publishes its rules")
gatheredPluginSpec({ side: "grammar", dir: lawFolder, plugin: { ...plugin, rules: pluginRules }, lawOwners, recommended, ruleDeclarations, rules })

/** The behavioral citations `defineFamilyRules` attaches to a rule's docs. */
const citationsOf = (rule: Rule.RuleModule): { readonly url: unknown; readonly knowledge: unknown; readonly ownership: unknown } => {
  const docs = rule.meta?.docs
  return {
    url: docs?.url,
    knowledge: docs !== undefined && "knowledge" in docs ? docs.knowledge : undefined,
    ownership: docs !== undefined && "ownership" in docs ? docs.ownership : undefined,
  }
}

test("family rules and universal rules have distinct owners and retain behavioral citations", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.equal(universal[name], undefined, `${name} has two package owners`)
    const citations = citationsOf(rule)
    assert.equal(citations.ownership, RULE_OWNERSHIP)
    assert.ok(citations.knowledge)
  }
  for (const name of Object.keys(why)) assert.ok(rules[name], `${name} has guidance without a rule`)
})

/** A cited file: a context page of this repository (the lint's laws), else the knowledge of the installed @starci/hfs runtime. */
const citedFile = (file: string): string => file.startsWith("contexts/")
  ? fileURLToPath(new URL(`../../../${file}`, import.meta.url))
  : join(dirname(createRequire(import.meta.url).resolve("@starci/hfs/package.json")), "runtime", file)

/** The anchors a context page declares: its headings' slugs. */
const anchorsOf = (page: string): ReadonlySet<string> => new Set([...page.matchAll(/^#+\s+(.+?)\s*$/gm)]
  .map((match) => (match[1] ?? "").toLowerCase().replace(/[^\w\- ]/g, "").replaceAll(" ", "-"))
  .concat([...page.matchAll(/<a id="([^"]+)"/g)].map((match) => match[1] ?? "")))

test("published family citations resolve to a context page or an hfs knowledge file and a declared anchor", () => {
  const declares = (value: unknown, anchor: string): boolean => value !== null && typeof value === "object" &&
    ("id" in value && value.id === anchor || Object.values(value as Record<string, unknown>).some((child) => declares(child, anchor)))
  for (const [name, rule] of Object.entries(rules)) {
    const citations = citationsOf(rule)
    assert.equal(citations.url, citations.knowledge, `${name} publishes two behavioral sources`)
    for (const citation of [citations.knowledge, citations.ownership]) {
      assert.ok(typeof citation === "string", `${name} cites nothing`)
      assert.match(citation, /^(?:contexts\/[A-Za-z0-9/_-]+\.md#[a-z0-9_-]+|knowledge\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.yaml(?:#[a-zA-Z0-9-]+)?)$/, `${name}: ${citation}`)
      const [file = "", anchor] = citation.split("#")
      const text = readFileSync(citedFile(file), "utf8")
      if (file.endsWith(".md")) assert.ok(anchorsOf(text).has(anchor ?? ""), `${name}: ${citation} does not declare its anchor`)
      else if (anchor !== undefined) assert.ok(declares(parseYaml(text), anchor), `${name}: ${citation} does not declare its anchor`)
    }
  }
})

test("the lint package is versioned with the Grammar line", () => {
  const manifest = (relative: string): object => {
    const parsed: unknown = JSON.parse(readFileSync(new URL(relative, import.meta.url), "utf8"))
    assert.ok(typeof parsed === "object" && parsed !== null)
    return parsed
  }
  const field = (target: object, key: string): unknown => Reflect.get(target, key)
  const peerOf = (relative: string, name: string): unknown => {
    const peers = field(manifest(relative), "peerDependencies")
    assert.ok(typeof peers === "object" && peers !== null)
    return field(peers, name)
  }
  // The lint shares the Grammar's minor, not its exact version: a Grammar patch changes nothing in the lint and does not re-release it.
  const minorOf = (target: object): string => String(field(target, "version")).split(".").slice(0, 2).join(".")
  assert.equal(minorOf(manifest("../package.json")), minorOf(manifest("../../grammar/package.json")))
  // The lint is the base: it peers no lint canon (the canon peers it), so there is no package cycle.
  assert.equal(peerOf("../package.json", "@starci/eslint-canon-fe"), undefined)
})

/** The factory's input with the family id widened to a string, for the inputs the factory must refuse. */
type FactoryInput = Parameters<typeof grammarConfig>[0]
type RefusedInput = { readonly hfs: Omit<FactoryInput["hfs"], "grammar"> & { readonly grammar: string } }
const refused = (input: RefusedInput): FactoryInput => input as FactoryInput

/** The one block of a family config. */
const only = (configs: Linter.Config[]): Linter.Config => {
  const [first] = configs
  assert.ok(first)
  return first
}

test("the selected-family flat config attaches every rule at error and rejects an unrelated Grammar", () => {
  const hfs = fixtureHfs({ ...FE_DECLARATION, grammar: "core" })
  const block = only(grammarConfig({ hfs }))
  const starci = block.settings?.["starci"]
  assert.ok(typeof starci === "object" && starci !== null && "hfs" in starci)
  assert.equal(starci.hfs, hfs)
  assert.equal(block.plugins?.["starci-grammar"], plugin)
  assert.deepEqual(block.files, ["apps/*/src/**/*.{ts,tsx}", "packages/*/src/**/*.{ts,tsx}"])
  assert.deepEqual(block.linterOptions, { noInlineConfig: true, reportUnusedDisableDirectives: "error" })
  for (const name of Object.keys(rules)) assert.equal(block.rules?.[`starci-grammar/${name}`], "error")
  assert.throws(() => (grammarConfig as () => Linter.Config[])(), /FE view/)
  assert.throws(() => grammarConfig(refused({ hfs: { ...hfs, grammar: "heritage" } })), /does not serve/)
})

test("sides.fe.grammar core, the canonical id, loads the core family config without a deprecation note", (t) => {
  const warn = t.mock.method(process, "emitWarning", () => {})
  const hfs = fixtureHfs({ ...FE_DECLARATION, grammar: "core" })
  const block = only(grammarConfig({ hfs }))
  assert.equal(block.plugins?.["starci-grammar"], plugin)
  for (const name of Object.keys(rules)) assert.equal(block.rules?.[`starci-grammar/${name}`], "error")
  assert.equal(warn.mock.callCount(), 0)
})

test("only core and offset-pop are families; any other id, starci and starci-core included, is refused", () => {
  for (const other of ["starci", "starci-core"]) {
    assert.throws(() => grammarConfig(refused({ hfs: fixtureHfs({ ...FE_DECLARATION, grammar: other }) })), /does not serve the selected Grammar/)
  }
})

test("every published Grammar rule runs at error - no counting cohort or warn rule remains", () => {
  const loose = Object.entries(recommended).filter(([, level]) => level !== "error").map(([name]) => name)
  assert.deepEqual(loose, [])
})
