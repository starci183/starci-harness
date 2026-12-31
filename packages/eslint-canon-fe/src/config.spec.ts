/**
 * Twin tests for the `starciFeConfig` factory and the why map.
 *
 *   node --test src/config.spec.ts
 *
 * The failure this file exists to catch is the silent one: a factory that returns a block with a
 * rule missing, or at `warn`, or `off`, lints clean and is indistinguishable from adoption.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { ESLint, type Linter } from "eslint"
import { join } from "node:path"
import plugin, {
  linterOptions,
  reactHooksRules,
  recommended,
  ruleOwners,
  rules,
  starciFeConfig,
  why,
} from "./index.ts"
import { OWED } from "./lib/owed.ts"
import { hfsFromDeclaration } from "./lib/hfs.ts"
import { PACKAGE_ROOT, RUNTIME_ROOT } from "./lib/package-root.ts"
import { declaredHfsView } from "@starci/hfs/runtime/scripts/hfs/view.mjs"
import { hasSecondLanguage } from "@starci/hfs/runtime/scripts/lib/language.mjs"
import { appDeclaration } from "../../eslint-canon-be/fixtures/app.ts"

const ROOT = join(PACKAGE_ROOT, "fixtures", "typed")

/** A value the config must carry; a missing one fails the test that reads it. */
const present = <T>(value: T | null | undefined, what: string): T => {
  if (value === undefined || value === null) throw new assert.AssertionError({ message: `${what} is missing` })
  return value
}

/** Block `index` of a flat config. */
const blockOf = (blocks: readonly Linter.Config[], index: number): Linter.Config => present(blocks[index], `config block ${index}`)

/** The rules of a block. */
const rulesOf = (block: Linter.Config | undefined): NonNullable<Linter.Config["rules"]> => present(present(block, "config block").rules, "the rules of the block")

/** The plugins of a block. */
const pluginsOf = (block: Linter.Config): Record<string, ESLint.Plugin> => present(block.plugins, "the plugins of the block")

/** The file globs of a block. */
const filesOf = (block: Linter.Config | undefined): Linter.Config["files"] => present(block, "config block").files

/** The globs of a block, flat. */
const globsOf = (block: Linter.Config | undefined): string[] => (present(filesOf(block), "the files of the block")).flat()

/** The parser options of a block. */
const parserOptionsOf = (block: Linter.Config | undefined): Readonly<Record<string, unknown>> => {
  const options: unknown = present(present(block, "config block").languageOptions, "the languageOptions of the block")["parserOptions"]
  if (typeof options !== "object" || options === null) throw new assert.AssertionError({ message: "the block has no parserOptions" })
  return { ...options }
}

/** `setting?.[0]`: the first element of a rule setting, as indexing it reads. */

/** The level of a rule setting. */
const levelOf = (setting: Linter.RuleEntry | undefined): unknown => (Array.isArray(setting) ? setting[0] : setting)

/** The slot view the settings of a block carry. */
const settingsHfsOf = (block: Linter.Config | undefined): unknown => {
  const starci: unknown = present(present(block, "config block").settings, "the settings of the block")["starci"]
  return typeof starci === "object" && starci !== null && "hfs" in starci ? starci.hfs : undefined
}

/** The why of each rule, read by any name. */
const whyOf: Readonly<Record<string, { readonly code: string; readonly en?: string; readonly fix?: string } | undefined>> = why
const FE = appDeclaration("fe", { apps: [{ name: "web", kind: "next" }], optionalSlots: ["repo.packages", "fe.package.ui"] })
const hfs = hfsFromDeclaration(FE, ROOT)
const config = starciFeConfig({ hfs })
const [ignores, ...single] = config
/** The source block. */
const source = blockOf(single, 0)

test("the factory returns an ignore block and one source block, both from the HFS profile", () => {
  assert.equal(config.length, 2)
  assert.ok(present(present(ignores, "the ignore block").ignores, "the ignores").includes("**/__generated__/**"))
  assert.deepEqual(filesOf(source), ["apps/*/src/**/*.{ts,tsx}", "packages/*/src/**/*.{ts,tsx}"])
  assert.ok(!globsOf(source).some((glob) => glob.startsWith("packages/ui/")), "no package is named literally")
  assert.deepEqual(parserOptionsOf(source), { ecmaFeatures: { jsx: true } }, "no TypeScript program is asked for")
  assert.deepEqual(Object.keys(pluginsOf(source)).sort(), ["react-hooks", "starci-fe"])
  assert.equal(settingsHfsOf(source), hfs, "every rule reads the slot view")
  assert.throws(() => starciFeConfig({}), /loadHfs/)
  assert.throws(() => starciFeConfig(), /loadHfs/)
  const be = declaredHfsView({ runtimeRoot: RUNTIME_ROOT, declaration: FE, repoRoot: ROOT, side: "be" })
  assert.throws(() => starciFeConfig({ hfs: be }), /this view is the be side/)
})

test("every published rule is enabled at error - no rule is off or warn", () => {
  const enabled = rulesOf(source)
  for (const name of Object.keys(rules).filter((rule) => !OWED.has(rule))) {
    assert.equal(enabled[`starci-fe/${name}`], "error", `starci-fe/${name} is not at error in the factory's blocks`)
  }
})

test("no rule in either block is off, warn or a numeric level below error", () => {
  for (const block of single) {
    for (const [name, setting] of Object.entries(rulesOf(block))) {
      const level = levelOf(setting)
      assert.equal(level, "error", `${name} is ${JSON.stringify(setting)}`)
    }
  }
})

test("the source block carries every published rule and the hooks rules", () => {
  const app = Object.keys(recommended).filter((name) => !OWED.has(name.replace("starci-fe/", "")))
  for (const name of app) assert.equal(rulesOf(source)[name], "error")
  assert.deepEqual(app.sort(), Object.keys(rulesOf(source)).filter((name) => name.startsWith("starci-fe/")).sort(), "the block holds the canon rules and nothing else of the plugin")
})

test("the React Hooks rules are on, including the effect and ref rules, all at error", () => {
  for (const name of [
    "react-hooks/set-state-in-effect",
    "react-hooks/refs",
    "react-hooks/purity",
    "react-hooks/immutability",
  ]) {
    assert.equal(rulesOf(source)[name], "error", `${name} is not an error`)
  }
  const hooks = Object.entries(rulesOf(source)).filter(([name]) => name.startsWith("react-hooks/"))
  for (const name of ["react-hooks/rules-of-hooks", "react-hooks/exhaustive-deps"]) assert.equal(name in rulesOf(source), false, `${name} is oxlint's`)
  assert.ok(hooks.length >= 10, "the recommended hooks set was not carried over")
  assert.deepEqual(hooks.filter(([, level]) => level !== "error"), [])
  assert.ok(pluginsOf(source)["react-hooks"], "the block does not register the react-hooks plugin")
})

test("a hooks plugin too old to carry the effect and ref rules is refused, not adopted", () => {
  const old = { configs: { flat: { recommended: { rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "warn" } } } } }
  assert.throws(() => reactHooksRules(old), /set-state-in-effect/)
  assert.throws(() => reactHooksRules({}), /set-state-in-effect/)
})

test("the source block refuses inline directives and registers the canon plugin", () => {
  for (const block of single.slice(0, 1)) {
    assert.deepEqual(block.linterOptions, { noInlineConfig: true, reportUnusedDisableDirectives: "error" })
    assert.equal(pluginsOf(block)["starci-fe"], plugin)
  }
  assert.notEqual(source.linterOptions, linterOptions, "the block copies the frozen options rather than sharing them")
})

test("the factory's config lints a real file: a hardcoded copy string is an error", async () => {
  // The factory's own block and the rule's own entry in it, linted from the fixture side. The file need not exist: a rule reads its text and its path.
  const block = source
  const RULE = "starci-fe/no-hardcoded-copy"
  const eslint = new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: [{ ...block, rules: { [RULE]: present(rulesOf(block)[RULE], RULE) } }],
  })
  const [linted] = await eslint.lintText("export const E = () => <p>Nothing to show yet</p>\n", {
    filePath: join(ROOT, "apps", "web", "src", "components", "blocks", "Feed", "index.tsx"),
  })
  const result = present(linted, "the lint result")
  assert.deepEqual(result.messages.filter((message) => message.fatal), [], "the file parses")
  const rule = result.messages.find((message) => message.ruleId === RULE)
  assert.ok(rule, `no-hardcoded-copy did not report: ${JSON.stringify(result.messages.map((m) => m.ruleId))}`)
  assert.equal(rule.severity, 2)
})

// -- the why map -----------------------------------------------------------------------------------

/** Laws whose every rule carries a catalogue code, and so a why. */
const CATALOGUED_LAWS = [
  "button-intent",
  "env-owner",
  "transport",
  "client-boundary",
  "next-conventions",
  "brand-values",
  "native-controls",
  "size-and-state-budget",
  "lint-escape-hatch",
  "lists",
  "hygiene",
  "formatting",
]
/** The rules of laws that mix catalogued and older rules. */
const CATALOGUED_RULES = [
  "no-hardcoded-copy",
  "page-exports-metadata",
  "no-null-suspense-fallback",
  "navigation-from-intl",
  "no-native-anchor",
  "no-hardcoded-route",
  "image-has-size",
  "outcome-kinds-exhaustive",
]

test("every catalogued rule has a why with a code, an English headline and an English next step", () => {
  const needed = Object.entries(ruleOwners)
    .filter(([name, law]) => CATALOGUED_LAWS.includes(law) || CATALOGUED_RULES.includes(name))
    .map(([name]) => name)
  assert.ok(needed.length >= 30, `only ${needed.length} catalogued rules found`)
  for (const name of needed) {
    const entry = whyOf[name]
    assert.ok(entry, `${name} has no why`)
    assert.match(entry.code, /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/, `${name}: code is not UPPER_SNAKE`)
    assert.ok((entry.en?.length ?? 0) > 0, `${name}: en is empty`)
    assert.ok(!hasSecondLanguage(entry.en), `${name}: en is not English`)
    assert.ok((entry.fix?.length ?? 0) > 0, `${name}: fix is empty`)
    assert.ok(!hasSecondLanguage(entry.fix), `${name}: fix is not English`)
  }
})

test("no why names a rule that does not exist", () => {
  const orphans = Object.keys(why).filter((name) => !(name in rules))
  assert.deepEqual(orphans, [])
})

test("the codes are the catalogue's codes", () => {
  const codes = new Set(Object.values(why).map((entry) => entry.code))
  for (const code of [
    "FE_ENV_OWNER",
    "FE_TRANSPORT_OWNER",
    "FE_HTTP_STATUS_COLLAPSE",
    "FE_WIRE_GENERATED",
    "FE_I18N_LITERAL",
    "FE_STYLE_TOKEN_ONLY",
    "FE_NATIVE_FORM_CONTROL",
    "FE_SIZE_AND_STATE_BUDGET",
    "HFS_INLINE_SUPPRESSION",
    "FE_TYPE_ESCAPE",
    "FE_LIST_KEY",
    "FE_EFFECT_CLEANUP",
    "FE_EFFECT_FETCH",
    "FE_SUSPENSE_NULL_FALLBACK",
    "FE_I18N_NAVIGATION",
    "FE_I18N_FORMATTER",
    "FE_ROUTE_HARDCODED",
    "FE_DANGEROUS_HTML",
    "FE_NATIVE_IMAGE",
    "FE_OUTCOME_KIND_UNHANDLED",
    "FE_SERVER_ACTION_FORBIDDEN",
  ]) {
    assert.ok(codes.has(code), `no rule reports under ${code}`)
  }
})

test("every workspace package is linted, whatever its name", () => {
  const eslintFiles = globsOf(source)
  for (const pkg of ["app-ui", "ui", "design-system"]) {
    assert.ok(eslintFiles.some((glob) => glob.startsWith("packages/*/")), `packages/${pkg} is not reached by the source block`)
  }
})
