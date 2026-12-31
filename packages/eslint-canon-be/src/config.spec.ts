/**
 * Twin tests for the back-end config factory.
 *
 *   node --test src/config.spec.ts
 *
 * The failures worth catching: a rule published at anything but `error`, a config that a repository could weaken
 * (globs, ignores, overrides), a config without typed linting or without the HFS settings the path-scoped rules read,
 * and a view that is not the be side of an app.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { TSESLint } from "@typescript-eslint/utils"
import { ESLint } from "eslint"
import type { RuleEntry } from "./lib/rule.ts"
import plugin, { linterOptions, loadHfs, recommended, starciBeConfig } from "./index.ts"
import { IGNORED, SOURCE_FILES, STYLE, buildBeConfig, canonLevel } from "./lib/config.ts"
import { BE_DECLARATION, fixtureHfs } from "../fixtures/typed/tester.ts"
import { appDeclaration } from "../fixtures/app.ts"

const levelOf = (setting: RuleEntry | undefined): RuleEntry | undefined => (Array.isArray(setting) ? setting[0] : setting)

/** The rule block of a factory config (its second block), proven present. */
const ruleBlockOf = (config: TSESLint.FlatConfig.ConfigArray): TSESLint.FlatConfig.Config => {
    const block = config[1]
    assert.ok(block, "the config has a rule block")
    return block
}

/** The rules of a rule block, proven present. */
const rulesOf = (block: TSESLint.FlatConfig.Config): TSESLint.SharedConfig.RulesRecord => {
    assert.ok(block.rules, "the rule block has rules")
    return block.rules
}

/** The HFS view the rule block hands the rules under `settings.starci.hfs`. */
const settingsHfsOf = (block: TSESLint.FlatConfig.Config): unknown => {
    const starci = block.settings?.["starci"]
    assert.ok(typeof starci === "object" && starci !== null && "hfs" in starci, "the rule block carries settings.starci.hfs")
    return starci.hfs
}

test("every published rule ships at its canon level: error, warn for a style rule", () => {
    const weak = Object.entries(recommended).filter(([name, setting]) => levelOf(setting) !== canonLevel(name))
    assert.deepEqual(weak, [])
    assert.deepEqual(Object.keys(recommended).sort(), Object.keys(plugin.rules).map((name) => `starci-be/${name}`).sort())
})

test("the build output of the back end and of each app is never linted, a dist folder inside src is", async () => {
    const eslint = new ESLint({ cwd: tmpdir(), overrideConfigFile: true, overrideConfig: [{ ignores: [...IGNORED] }, { files: [...SOURCE_FILES] }] })
    for (const built of ["dist/apps/api/src/main.js", "apps/api/dist/main.js", "apps/worker/dist/src/main.d.ts"]) {
        assert.equal(await eslint.isPathIgnored(join(tmpdir(), built)), true, built)
    }
    for (const source of ["apps/api/src/main.ts", "apps/api/src/dist/main.ts", "src/modules/dist/main.ts"]) {
        assert.equal(await eslint.isPathIgnored(join(tmpdir(), source)), false, source)
    }
})

test("the config is one ignore block and one rule block over every source, with the HFS settings", () => {
    const hfs = fixtureHfs()
    const config = starciBeConfig({ hfs })
    const block = ruleBlockOf(config)
    const rules = rulesOf(block)
    assert.deepEqual(config[0], { ignores: [...IGNORED] })
    assert.deepEqual(IGNORED, ["dist/**", "apps/*/dist/**", "coverage/**", "**/node_modules/**"])
    assert.deepEqual(block.files, [...SOURCE_FILES])
    assert.equal(block.languageOptions?.parserOptions, undefined, "no TypeScript program is asked for")
    assert.equal(settingsHfsOf(block), hfs)
    assert.deepEqual(block.linterOptions, linterOptions)
    assert.deepEqual(linterOptions, { noInlineConfig: true, reportUnusedDisableDirectives: "error" })
    const published = block.plugins?.["starci-be"]
    assert.equal(published?.meta, plugin.meta)
    assert.deepEqual(Object.keys(published?.rules ?? {}).sort(), Object.keys(plugin.rules).sort(), "the view keeps every rule name")
    assert.deepEqual(Object.keys(block.plugins ?? {}), ["starci-be"], "the canon runs its own rules alone")
    for (const [name, setting] of Object.entries(rules)) assert.equal(levelOf(setting), canonLevel(name), `${name} is not at its canon level`)
    for (const name of Object.keys(STYLE)) assert.equal(levelOf(rules[name] ?? "off"), "warn", `${name} is a style rule, at warn`)
    for (const name of ["starci-be/schema-bounded", "starci-be/no-non-ascii-source"]) {
        assert.equal(levelOf(rules[name] ?? "off"), "error", `${name} catches a bug or holds the architecture, at error`)
    }
})

test("the factory takes only the HFS view: no globs, ignores or rule overrides", () => {
    // a JavaScript caller can pass anything; the extra keys reach the factory through a variable, as they would from a config file
    const input = { hfs: fixtureHfs(), files: ["src/**"], rules: { "starci-be/json-parse-needs-guard": "off" }, ignores: ["src/**"] }
    const block = ruleBlockOf(starciBeConfig(input))
    assert.deepEqual(block.files, [...SOURCE_FILES])
    assert.equal(rulesOf(block)["starci-be/json-parse-needs-guard"], "error")
})

test("a missing HFS view, the view of the fe side or a weakened recommendation is refused", () => {
    assert.throws(() => starciBeConfig({}), /loadHfs\(import\.meta\.url\)/)
    assert.throws(() => starciBeConfig({ hfs: { ...fixtureHfs(), profile: "fe", side: "fe" } }), /this view is the fe side/)
    assert.throws(() => buildBeConfig({ hfs: fixtureHfs(), plugin, recommended: { ...recommended, "starci-be/throw-domain-error": "warn" } }), /not at their canon level.*starci-be\/throw-domain-error/)
    assert.throws(() => buildBeConfig({ hfs: fixtureHfs(), plugin, recommended: { ...recommended, "starci-be/throw-domain-error": ["off"] } }), /not at their canon level/)
    assert.throws(() => buildBeConfig({ hfs: fixtureHfs(), plugin, recommended: { ...recommended, "starci-be/require-export-jsdoc": "error" } }), /not at their canon level.*require-export-jsdoc/)
    assert.throws(() => buildBeConfig({ hfs: fixtureHfs(), plugin, recommended: {} }), /empty recommendation/)
})

test("loadHfs finds the app-root hfs.json above be/ and gives every file under be/ the view of the be side", () => {
    assert.equal(typeof loadHfs, "function")
    assert.throws(() => loadHfs(new URL("./no-such-dir/eslint.config.mjs", import.meta.url).href), /hfs\.json/)
    const app = mkdtempSync(join(tmpdir(), "starci-loadhfs-"))
    try {
        writeFileSync(join(app, "hfs.json"), JSON.stringify(appDeclaration("be", BE_DECLARATION)))
        mkdirSync(join(app, "be"))
        const view = loadHfs(pathToFileURL(join(app, "be", "eslint.config.mjs")).href)
        assert.equal(view.side, "be")
        assert.equal(view.profile, "be")
        assert.equal(view.repoRoot, join(app, "be"))
        assert.equal(view.slotOf(join(app, "be", "src", "modules", "domain", "order", "order.service.ts")), "be.domain")
        assert.equal(view.slotOf(join(app, "fe", "apps", "web", "src", "app", "page.tsx")), null, "a file of the other side is no be slot")
        // an eslint.config.mjs at the app root would see the app root, which no canon lints
        assert.throws(() => starciBeConfig({ hfs: loadHfs(pathToFileURL(join(app, "eslint.config.mjs")).href) }), /this view is the app root/)
    } finally {
        rmSync(app, { recursive: true, force: true })
    }
})

