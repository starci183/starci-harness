/** Package and factory contracts prove family adoption alongside the independent universal canon. */
import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import test, { after } from "node:test"
import { Linter } from "eslint"
import type { Rule } from "eslint"
import { parseYaml } from "@starci/hfs/runtime/engine/yaml.mjs"
import { gatheredPluginSpec, SUPPORT } from "../../eslint-canon-be/fixtures/gathered-plugin.ts"
import { FE_DECLARATION, fixtureHfs } from "../../eslint-canon-fe/fixtures/tester.ts"
import { rules as universal } from "../../eslint-canon-fe/src/index.ts"
import plugin, { familyParts, lawOwners, lawsOf, recommended, ruleDeclarations, ruleOwners, rules, grammarConfig, why } from "./index.ts"
import { isLeavingFragments } from "./shared/fragment.ts"
import { RULE_OWNERSHIP } from "./lib/rule-contract.ts"

/**
 * The gathered-plugin contract lists the law modules of a folder by their `.mjs` names. The sources here are `.ts`, so the
 * folder it reads is a mirror of this one with every law module named as the contract expects.
 */
const SOURCE_DIR = dirname(fileURLToPath(import.meta.url))
const lawFolder = mkdtempSync(join(tmpdir(), "grammar-core-laws-"))
for (const file of readdirSync(SOURCE_DIR, { recursive: true, encoding: "utf8" })) {
  const path = file.replaceAll("\\", "/")
  if (SUPPORT.has(path.split("/")[0] ?? "")) continue
  const name = path.slice(path.lastIndexOf("/") + 1)
  // `families.ts` is the registry of family names, not a law
  if (name.endsWith(".ts") && !name.endsWith(".d.ts") && name !== "families.ts") writeFileSync(join(lawFolder, name.replace(/\.ts$/, ".mjs")), "")
}
after(() => rmSync(lawFolder, { recursive: true, force: true }))

const pluginRules = plugin.rules
assert.ok(pluginRules, "the plugin publishes its rules")
gatheredPluginSpec({ side: "grammar", dir: lawFolder, plugin: { ...plugin, rules: pluginRules }, lawOwners, recommended, ruleDeclarations, rules })

// The spec of one law judges its own module; what the plugin makes of each module is proven here, for every one.
test("every law's rules are registered under its file name, owned once, at error", async () => {
  const files = readdirSync(SOURCE_DIR, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => !SUPPORT.has(file.split("/")[0] ?? "") && file.endsWith(".ts") && !/\.spec\.ts$|\.d\.ts$/.test(file) && basename(file) !== "index.ts" && file !== "families.ts")
  assert.ok(files.length > 0)
  for (const file of files) {
    const law = basename(file, ".ts")
    const declared = (await import(pathToFileURL(join(SOURCE_DIR, file)).href)) as { readonly rules: Readonly<Record<string, Rule.RuleModule>>; readonly recommended?: Readonly<Record<string, string>> }
    assert.equal(lawOwners.filter((owner) => owner === law).length, 1, `${law} is gathered once`)
    for (const [name, rule] of Object.entries(declared.rules)) {
      assert.equal(rules[name], rule, `${name} of ${law} is not the published rule`)
      assert.equal(plugin.rules?.[name], rule, `${name} of ${law} is not in the plugin`)
      assert.equal(ruleOwners[name], law, `${name} is owned by ${law}`)
      assert.deepEqual(ruleDeclarations.filter((entry) => entry.name === name), [{ law, name }])
      assert.equal(recommended[`starci-grammar/${name}`], "error", `${name} of ${law} is recommended at error`)
    }
    for (const [key, level] of Object.entries(declared.recommended ?? {})) assert.equal(recommended[key], level, `${key} of ${law} keeps its level`)
  }
})

/** The rules that judge the region itself (the element, the sheet it loads, what is built inside it), so they read its code. */
const JUDGE_THE_REGION = ["brand-theme-props", "fragment-css-import", "fragment-has-reason", "fragment-reason-form", "no-app-inline-style", "no-grammar-internals", "no-hand-built-lookalike"]

test("every published rule leaves a Fragment region alone, except those that judge the region itself", () => {
  const judging = Object.entries(rules).filter(([, rule]) => !isLeavingFragments(rule)).map(([name]) => name)
  assert.deepEqual(judging.sort(), JUDGE_THE_REGION)
})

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

/** A cited file: a page, a catalog rule or a Grammar contract file of this repository, else the knowledge of the installed @starci/hfs runtime. */
const citedFile = (file: string): string => file.startsWith("contexts/") || file.startsWith("packages/")
  ? fileURLToPath(new URL(`../../../${file}`, import.meta.url))
  : join(dirname(createRequire(import.meta.url).resolve("@starci/hfs/package.json")), "runtime", file)

test("published family citations resolve to a page of contexts/, a file of the catalog or of the Grammar contract, a doc of the rule or an hfs knowledge file and a declared anchor", () => {
  const declares = (value: unknown, anchor: string): boolean => value !== null && typeof value === "object" &&
    ("id" in value && value.id === anchor || Object.values(value as Record<string, unknown>).some((child) => declares(child, anchor)))
  for (const [name, rule] of Object.entries(rules)) {
    const citations = citationsOf(rule)
    assert.equal(citations.url, citations.knowledge, `${name} publishes two behavioral sources`)
    for (const citation of [citations.knowledge, citations.ownership]) {
      assert.ok(typeof citation === "string", `${name} cites nothing`)
      assert.match(citation, /^(?:contexts\/[a-z]+\/[a-z-]+\.md|packages\/(?:grammar\/contract|hfs\/catalog)\/[A-Za-z0-9/._-]+\.yaml|knowledge\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.yaml(?:#[a-zA-Z0-9-]+)?|packages\/eslint-grammar\/docs\/[a-z0-9-]+\.md)$/, `${name}: ${citation}`)
      const [file = "", anchor] = citation.split("#")
      const text = readFileSync(citedFile(file), "utf8")
      if (file.endsWith(".md")) assert.ok(text.startsWith("# "), `${name}: ${citation} has no title`)
      else if (file.startsWith("contexts/") || file.startsWith("packages/")) assert.match(text, /^ask: /m, `${name}: ${citation} answers no question`)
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

test("each rule stands in one part, and a family runs the common rules and its own", () => {
  const namesOf = (laws: readonly { readonly rules: Readonly<Record<string, unknown>> }[]): string[] => laws.flatMap((law) => Object.keys(law.rules))
  const all = ruleDeclarations.map(({ name }) => name)
  assert.equal(new Set(all).size, all.length)
  for (const family of ["core", "offset-pop"] as const) {
    const own = namesOf(familyParts[family])
    const others = Object.entries(familyParts).filter(([id]) => id !== family).flatMap(([, laws]) => namesOf(laws))
    assert.deepEqual(namesOf(lawsOf(family)), all.filter((name) => !others.includes(name)), `${family} runs common and its own`)
    assert.deepEqual(own.filter((name) => others.includes(name)), [])
    const block = only(grammarConfig({ hfs: fixtureHfs({ ...FE_DECLARATION, grammar: family }) }))
    assert.deepEqual(Object.keys(block.rules ?? {}).sort(), namesOf(lawsOf(family)).map((name) => `starci-grammar/${name}`).sort())
  }
})
