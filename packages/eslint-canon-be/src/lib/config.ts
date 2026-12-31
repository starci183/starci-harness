/**
 * The one flat config of a StarCi back end.
 *
 * A repository's `eslint.config.mjs` is a managed file (`managed-file-drift`/`tool-config-local`), rendered from the managed templates as exactly:
 *
 *     import { loadHfs, starciBeConfig } from "@starci/eslint-canon-be"
 *     export default starciBeConfig({ hfs: loadHfs(import.meta.url) })
 *
 * The factory owns everything else: every tracked TypeScript and JavaScript file parsed on its own, the ignores (`dist/` of the back end and of
 * each of its apps, `coverage/`, `node_modules/` and nothing more), the linter options that make a disable comment impossible, every canon rule at
 * its level, and `settings.starci.hfs` - the slot view each path-scoped rule asks instead of a path pattern.
 *
 * ONE FILE AT A TIME. No TypeScript program is built and no rule opens a second file: a rule tells what it judges from the text of the file and from
 * its path (lib/names.ts), and says in its head what that lets through. What needs types is oxlint's and the compiler's, what needs the
 * tree (folders, names, injections, imports) is hfs's.
 *
 * NO RULE IS OFF. A rule that catches a real bug or holds the architecture ships `error` and blocks a land; a pure style rule (`STYLE`,
 * contexts/work/lane.md) ships `warn`: reported and counted by `starci app check --gate lint`, never failing it. The factory refuses a
 * recommendation in which any rule is at another level than that, so a rule cannot be published weakened and still look adopted. The factory takes
 * no rule overrides, globs or ignores: there is no parameter through which a repository could weaken the canon.
 */
import tsParser from "@typescript-eslint/parser"
import type { TSESLint } from "@typescript-eslint/utils"
import type { HfsView } from "./hfs.ts"
import { NIVOOS_FIXTURE_SLOT, NIVOOS_PROFILE, withoutRelaxed } from "./nivoos-profile.ts"
import type { Recommended, RuleEntry, Rules } from "./rule.ts"

/** The plugin object the factory registers as `starci-be`. */
export interface CanonPlugin {
    readonly meta?: { readonly name?: string; readonly version?: string }
    readonly rules: Rules
}

/** A disable directive is a weakening of lint, and one that suppresses nothing is dead weight. */
export const linterOptions = Object.freeze({ noInlineConfig: true, reportUnusedDisableDirectives: "error" })

/** Every tracked source a back end holds; the factory lints them all. */
export const SOURCE_FILES = Object.freeze(["**/*.ts", "**/*.mts", "**/*.cts", "**/*.js", "**/*.mjs", "**/*.cjs"])

/** The only paths a back end never lints: build output (its own and that of each app, never a `dist` folder inside `src/`), coverage output and installed packages. */
export const IGNORED = Object.freeze(["dist/**", "apps/*/dist/**", "coverage/**", "**/node_modules/**"])

/**
 * The style rules of the canon (contexts/work/lane.md), each with why it is form and not a bug: they ship at `warn`. Every other rule
 * of the canon ships at `error`. A rule joins this list only when breaking it changes no behaviour and no boundary.
 */
export const STYLE: Readonly<Record<string, string>> = Object.freeze({
    "starci-be/require-export-jsdoc": "a missing JSDoc on an export changes no behaviour; it is documentation form",
    "starci-be/require-enum-member-jsdoc": "a missing JSDoc on an enum member changes no behaviour; it is documentation form",
    "starci-be/require-public-member-jsdoc": "a missing JSDoc on a public member changes no behaviour; it is documentation form",
    "starci-be/no-restated-name-jsdoc": "a JSDoc that restates the name is weak prose, not a defect",
    "starci-be/no-default-export": "a default export is import form; module-layering and explicit-surface hold what the module exposes",
})

/** The level the canon asks for a rule: `warn` for a style rule (`STYLE`), `error` for every other. */
export const canonLevel = (name: string): "error" | "warn" => (Object.hasOwn(STYLE, name) ? "warn" : "error")

const levelOf = (setting: RuleEntry): TSESLint.SharedConfig.RuleLevel => (Array.isArray(setting) ? setting[0] : setting)

/**
 * The flat config of one back-end repository.
 *
 * @param {object} input - Attachment options.
 * @param {object} input.hfs - The HFS view of the repository (`loadHfs(import.meta.url)`).
 * @param {object} input.plugin - The canon plugin.
 * @param {Record<string, unknown>} input.recommended - The canon levels.
 * @returns {Array<object>} The flat config: one ignore block and the rule block.
 */
export const buildBeConfig = ({ hfs, plugin, recommended }: {
    hfs: HfsView | null | undefined
    plugin: CanonPlugin | null | undefined
    recommended?: Recommended | undefined
}): TSESLint.FlatConfig.ConfigArray => {
    if (!hfs || typeof hfs.slotOf !== "function" || typeof hfs.repoRoot !== "string") {
        throw new Error("starciBeConfig needs { hfs: loadHfs(import.meta.url) } - the rules read the repository's slots through it")
    }
    if (hfs.profile !== "be") throw new Error(`starciBeConfig lints the be side of an app (its eslint.config.mjs lives in be/); this view is ${hfs.side ? `the ${hfs.side} side` : "the app root"}`)
    const rules = recommended ?? {}
    if (!plugin?.rules) throw new Error("starciBeConfig needs the canon plugin")
    if (Object.keys(rules).length === 0) throw new Error("starciBeConfig received an empty recommendation - a config with no rules is not adoption")
    const weak = Object.entries(rules).filter(([name, setting]) => levelOf(setting) !== canonLevel(name)).map(([name]) => name)
    if (weak.length > 0) throw new Error(`starciBeConfig refuses a recommendation with rules not at their canon level (error; warn for a STYLE rule): ${weak.join(", ")}`)
    const fixtureSlot = hfs.packageLint === undefined && typeof hfs.slot === "function" ? hfs.slot(NIVOOS_FIXTURE_SLOT) : undefined
    const fixtureGlob = fixtureSlot?.lintProfile === NIVOOS_PROFILE && typeof fixtureSlot.path === "string"
        ? `${fixtureSlot.path.replace(/\/+$/, "")}/**`
        : null
    const baseRuleBlock: TSESLint.FlatConfig.Config = {
        files: [...SOURCE_FILES],
        ...(fixtureGlob === null ? {} : { ignores: [fixtureGlob] }),
        languageOptions: {
            parser: tsParser,
            ecmaVersion: "latest",
            sourceType: "module",
        },
        linterOptions: { ...linterOptions },
        plugins: { "starci-be": plugin },
        settings: { starci: { hfs } },
        rules,
    }
    const fixtureProfiledBlocks: TSESLint.FlatConfig.ConfigArray = fixtureGlob === null
        ? []
        : [{
            ...baseRuleBlock,
            files: [[fixtureGlob, SCRIPT]],
            ignores: [],
            rules: withoutRelaxed(rules),
        }]
    return [
        { ignores: [...IGNORED] },
        baseRuleBlock,
        ...fixtureProfiledBlocks,
    ]
}

/** The back-end files of a root workspace package: every script file under `src/` no slot of the project hands to the front-end canon (`lint: fe`, ext/manifest.json packages). */
export const PACKAGE_SOURCE_FILES = Object.freeze(["packages/*/src/**/*.{ts,mts,cts,js,mjs,cjs}"])
const SCRIPT = "**/*.{ts,mts,cts,js,mjs,cjs}"
/** What a package folder never lints: build output, coverage output and installed packages. */
export const PACKAGE_IGNORED = Object.freeze(["**/dist/**", "**/coverage/**", "**/node_modules/**"])

/**
 * The flat config of the back-end files of the root workspace packages of an app: the config of a back end, with the files narrowed to
 * `packages/<pkg>/src/**`. Which files are the front end's is the project's declaration, never a folder name this canon knows: a slot of
 * `ext/manifest.json` `packages` with `lint: "fe"` is left to the front-end canon, and the first slot that holds a file decides
 * (`hfs.packageLint`, contexts/work/lane.md), so a back-end slot declared before a front-end slot it lies in stays back end. A package the project
 * does not declare is back end whole. It is the very rule set of the be side, over the package view of the app root (`loadPackagesHfs`). A nivoos package the project
 * declares (`hfs.packageLint.nivoos`) is judged by the SDK authoring profile, which keeps the rule set but the rules lib/nivoos-profile.ts relaxes, each with its reason.
 *
 * @param {object} input - The attachment options of `buildBeConfig`.
 * @returns {Array<object>} The flat config: one ignore block and the rule blocks over the package files.
 */
export const buildBePackagesConfig = (input: Parameters<typeof buildBeConfig>[0]): TSESLint.FlatConfig.ConfigArray => {
    const [, ...blocks] = buildBeConfig(input)
    const lint = input.hfs?.packageLint ?? { frontEnd: [], fe: [], be: [], nivoos: [] }
    const nivoos = lint.nivoos ?? []
    // The nivoos packages the project declares (slot app.nivoos-package, `lintProfile: nivoos`) are judged by the SDK authoring profile instead: the same blocks over their source with the
    // recommendation less the rules the profile relaxes (lib/nivoos-profile.ts). Every other package file keeps the back end's canon, and the nivoos source is left out of it.
    const profiled = nivoos.length === 0 ? [] : buildBeConfig({ ...input, recommended: withoutRelaxed(input.recommended ?? {}) }).slice(1)
    return [
        { ignores: [...PACKAGE_IGNORED] },
        ...blocks.flatMap((block) => [
            { ...block, files: [...PACKAGE_SOURCE_FILES], ignores: [...(block.ignores ?? []), ...lint.frontEnd, ...nivoos] },
            // A back-end slot declared before a front-end slot that reaches it: its files, less the front-end slots declared before it.
            ...lint.be.map((scope) => ({ ...block, files: [[scope.files, SCRIPT]], ignores: [...(block.ignores ?? []), ...scope.ignores] })),
        ]),
        ...profiled.flatMap((block) => nivoos.map((glob) => ({ ...block, files: [[glob, SCRIPT]] }))),
    ]
}
