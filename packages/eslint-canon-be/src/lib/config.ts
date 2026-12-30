/**
 * The one flat config of a StarCi back end.
 *
 * A repository's `eslint.config.mjs` is a managed file (`managed-file-drift`/`tool-config-local`), rendered from the managed templates as exactly:
 *
 *     import { loadHfs, starciBeConfig } from "@starci/eslint-canon-be"
 *     export default starciBeConfig({ hfs: loadHfs(import.meta.url) })
 *
 * The factory owns everything else: typed linting on every tracked TypeScript and JavaScript file
 * (`parserOptions.projectService`), the ignores (`dist/` of the back end and of each of its apps, `coverage/`, `node_modules/` and nothing more), the
 * linter options that make a disable comment impossible, the borrowed typescript-eslint rules, every canon rule at
 * `error`, the Sonar way rules over the files the scan judges (scripts/lib/sonar-way.mjs: eslint-plugin-sonarjs and unicorn), and
 * `settings.starci.hfs` - the slot view each path-scoped rule asks instead of a path pattern.
 *
 * NO RULE IS OFF. A rule that catches a real bug or holds the architecture (un-awaited promises, unsafe any, layer imports, feature-thin `be-feature-thin`,
 * unused code) ships `error` and blocks a land; a pure style rule (`STYLE`, contexts/lane/lint/rule-level.yaml) ships `warn`: reported and counted
 * by `starci app check --gate lint`, never failing it. The factory refuses a recommendation in which any rule is at another level than that, so a
 * rule cannot be published weakened and still look adopted. The factory takes no rule overrides, globs or ignores: there is no parameter through
 * which a repository could weaken the canon.
 */
import tsParser from "@typescript-eslint/parser"
import { OUTSIDE_THE_SCAN_FILES } from "../../runtime/scripts/lib/sonar-syntax-rules.mjs"
import { sonarWayRules, sonarWayTestRules } from "../../runtime/scripts/lib/sonar-way.mjs"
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
 * Root-level JavaScript (the managed `eslint.config.mjs`, `jest.config.js`) is outside `tsconfig.json`
 * (`allowJs: false`); the project service types it with a default project instead of skipping it.
 */
const ROOT_SCRIPTS = Object.freeze(["*.js", "*.mjs", "*.cjs"])

/**
 * The style rules of the canon (contexts/lane/lint/rule-level.yaml), each with why it is form and not a bug: they ship at `warn`. Every other rule
 * of the canon and every borrowed rule ships at `error`. A rule joins this list only when breaking it changes no behaviour and no boundary.
 */
export const STYLE: Readonly<Record<string, string>> = Object.freeze({
    "@typescript-eslint/array-type": "Array<T> and T[] are one type to the compiler; the spelling is form",
    "starci-be/async-needs-await": "a returned promise already satisfies the async contract, so forwarding style is advisory",
    "starci-be/require-export-jsdoc": "a missing JSDoc on an export changes no behaviour; it is documentation form",
    "starci-be/require-enum-member-jsdoc": "a missing JSDoc on an enum member changes no behaviour; it is documentation form",
    "starci-be/require-public-member-jsdoc": "a missing JSDoc on a public member changes no behaviour; it is documentation form",
    "starci-be/no-restated-name-jsdoc": "a JSDoc that restates the name is weak prose, not a defect",
    "starci-be/no-version-in-name": "a version in a name is naming form; the import graph and behaviour are the same",
    "starci-be/no-default-export": "a default export is import form; module-layering and explicit-surface hold what the module exposes",
})

/** The level the canon asks for a rule: `warn` for a style rule (`STYLE`), `error` for every other. */
export const canonLevel = (name: string): "error" | "warn" => (Object.hasOwn(STYLE, name) ? "warn" : "error")

/** The typescript-eslint rules the canon borrows (BE-CONVENTION 1.17, `be-type-escape`/`be-async-no-await`; Sonar S1874, S6551 and S7503 through `scan-smell`), each at its canon level. */
export const BORROWED: Recommended = Object.freeze<Recommended>({
    "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
    "@typescript-eslint/no-explicit-any": "error",
    "@typescript-eslint/no-non-null-assertion": "error",
    "@typescript-eslint/no-floating-promises": "error",
    "@typescript-eslint/no-misused-promises": "error",
    "@typescript-eslint/switch-exhaustiveness-check": "error",
    "@typescript-eslint/array-type": ["warn", { default: "generic", readonly: "generic" }],
    "@typescript-eslint/no-deprecated": "error",
    "@typescript-eslint/no-base-to-string": "error",
    "@typescript-eslint/require-await": "error",
    "@typescript-eslint/no-unsafe-assignment": "error",
    "@typescript-eslint/no-unsafe-member-access": "error",
    "@typescript-eslint/no-unsafe-call": "error",
    "@typescript-eslint/no-unsafe-return": "error",
    "@typescript-eslint/no-unsafe-argument": "error",
    "no-console": "error",
})

/** The specs of the source, as the positive `files` of the block that judges the specs alone (no negated selector: the lint scope of the harness proves a scope from plain globs only). */
export const SPEC_FILES: readonly string[] = Object.freeze(["**/*.{spec,e2e-spec}.{ts,mts,cts,js,mjs,cjs}"])
/** The name of the test-scope Sonar way block, which the package config narrows to the specs of the package subpaths. */
export const TEST_SCOPE_BLOCK = "starci-be/sonar-way-tests"

const levelOf = (setting: RuleEntry): TSESLint.SharedConfig.RuleLevel => (Array.isArray(setting) ? setting[0] : setting)

/**
 * The flat config of one back-end repository.
 *
 * @param {object} input - Attachment options.
 * @param {object} input.hfs - The HFS view of the repository (`loadHfs(import.meta.url)`).
 * @param {object} input.plugin - The canon plugin.
 * @param {Record<string, unknown>} input.recommended - The canon levels.
 * @returns {Promise<Array<object>>} The flat config (ESLint awaits an exported promise): one ignore block, one rule block and the Sonar way block.
 */
export const buildBeConfig = async ({ hfs, plugin, recommended }: {
    hfs: HfsView | null | undefined
    plugin: CanonPlugin | null | undefined
    recommended?: Recommended | undefined
}): Promise<TSESLint.FlatConfig.ConfigArray> => {
    if (!hfs || typeof hfs.slotOf !== "function" || typeof hfs.repoRoot !== "string") {
        throw new Error("starciBeConfig needs { hfs: loadHfs(import.meta.url) } - the rules read the repository's slots through it")
    }
    if (hfs.profile !== "be") throw new Error(`starciBeConfig lints the be side of an app (its eslint.config.mjs lives in be/); this view is ${hfs.side ? `the ${hfs.side} side` : "the app root"}`)
    const rules = recommended ?? {}
    if (!plugin?.rules) throw new Error("starciBeConfig needs the canon plugin")
    if (Object.keys(rules).length === 0) throw new Error("starciBeConfig received an empty recommendation - a config with no rules is not adoption")
    const weak = Object.entries(rules).filter(([name, setting]) => levelOf(setting) !== canonLevel(name)).map(([name]) => name)
    if (weak.length > 0) throw new Error(`starciBeConfig refuses a recommendation with rules not at their canon level (error; warn for a STYLE rule): ${weak.join(", ")}`)
    // Loaded here, not at import: the rule catalog check imports this package to list its rules and needs no linter plugin.
    const { default: tsPlugin } = await import("@typescript-eslint/eslint-plugin")
    const [{ default: sonarjs }, { default: unicorn }] = await Promise.all([import("eslint-plugin-sonarjs"), import("eslint-plugin-unicorn")])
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
            parserOptions: { projectService: { allowDefaultProject: [...ROOT_SCRIPTS] }, tsconfigRootDir: hfs.repoRoot },
        },
        linterOptions: { ...linterOptions },
        plugins: { "starci-be": plugin, "@typescript-eslint": tsPlugin },
        settings: { starci: { hfs } },
        rules: { ...rules, ...BORROWED },
    }
    const fixtureProfiledBlocks: TSESLint.FlatConfig.ConfigArray = fixtureGlob === null
        ? []
        : [{
            ...baseRuleBlock,
            files: [[fixtureGlob, SCRIPT]],
            ignores: [],
            rules: { ...withoutRelaxed(rules), ...BORROWED },
        }]
    return [
        { ignores: [...IGNORED] },
        baseRuleBlock,
        // Sonar way: what the scan raises is refused while the code is written; a spec is outside the scan, so outside this block.
        { files: [...SOURCE_FILES], ignores: [...OUTSIDE_THE_SCAN_FILES], plugins: { sonarjs, unicorn }, rules: sonarWayRules(sonarjs, "be").rules },
        // Sonar way, test scope: the scan reads the specs with the rules of the tests (sonar.tests), so the specs of the source are judged by those and by no other.
        { name: TEST_SCOPE_BLOCK, files: [...SPEC_FILES], plugins: { sonarjs }, rules: sonarWayTestRules(sonarjs) },
        ...fixtureProfiledBlocks,
    ]
}

/** The back-end files of a root workspace package: every script file under `src/` no slot of the project hands to the front-end canon (`lint: fe`, ext/manifest.json packages). */
export const PACKAGE_SOURCE_FILES = Object.freeze(["packages/*/src/**/*.{ts,mts,cts,js,mjs,cjs}"])
const PACKAGE_SPEC_FILES = Object.freeze(["packages/*/src/**/*.{spec,e2e-spec}.{ts,mts,cts,js,mjs,cjs}"])
const SCRIPT = "**/*.{ts,mts,cts,js,mjs,cjs}"
const SCRIPT_SPEC = "**/*.{spec,e2e-spec}.{ts,mts,cts,js,mjs,cjs}"
/** What a package folder never lints: build output, coverage output and installed packages. */
export const PACKAGE_IGNORED = Object.freeze(["**/dist/**", "**/coverage/**", "**/node_modules/**"])

/**
 * The flat config of the back-end files of the root workspace packages of an app: the config of a back end, with the files narrowed to
 * `packages/<pkg>/src/**`. Which files are the front end's is the project's declaration, never a folder name this canon knows: a slot of
 * `ext/manifest.json` `packages` with `lint: "fe"` is left to the front-end canon, and the first slot that holds a file decides
 * (`hfs.packageLint`, contexts/lane/lint/package-slots.yaml), so a back-end slot declared before a front-end slot it lies in stays back end. A package the project
 * does not declare is back end whole. It is the very rule set of the be side, over the package view of the app root (`loadPackagesHfs`). A nivoos package the project
 * declares (`hfs.packageLint.nivoos`) is judged by the SDK authoring profile, which keeps the rule set but the rules lib/nivoos-profile.ts relaxes, each with its reason.
 *
 * @param {object} input - The attachment options of `buildBeConfig`.
 * @returns {Promise<Array<object>>} The flat config: one ignore block and the rule and Sonar way blocks over the package files.
 */
export const buildBePackagesConfig = async (input: Parameters<typeof buildBeConfig>[0]): Promise<TSESLint.FlatConfig.ConfigArray> => {
    const [, ...blocks] = await buildBeConfig(input)
    const lint = input.hfs?.packageLint ?? { frontEnd: [], fe: [], be: [], nivoos: [] }
    const nivoos = lint.nivoos ?? []
    // The nivoos packages the project declares (slot app.nivoos-package, `lintProfile: nivoos`) are judged by the SDK authoring profile instead: the same blocks over their source with the
    // recommendation less the rules the profile relaxes (lib/nivoos-profile.ts). Every other package file keeps the back end's canon, and the nivoos source is left out of it.
    const profiled = nivoos.length === 0 ? [] : (await buildBeConfig({ ...input, recommended: withoutRelaxed(input.recommended ?? {}) })).slice(1)
    return [
        { ignores: [...PACKAGE_IGNORED] },
        ...blocks.flatMap((block) => {
            const tests = block.name === TEST_SCOPE_BLOCK
            return [
                { ...block, files: [...(tests ? PACKAGE_SPEC_FILES : PACKAGE_SOURCE_FILES)], ignores: [...(block.ignores ?? []), ...lint.frontEnd, ...nivoos] },
                // A back-end slot declared before a front-end slot that reaches it: its files, less the front-end slots declared before it.
                ...lint.be.map((scope) => ({ ...block, files: [[scope.files, tests ? SCRIPT_SPEC : SCRIPT]], ignores: [...(block.ignores ?? []), ...scope.ignores] })),
            ]
        }),
        ...profiled.flatMap((block) => {
            const tests = block.name === TEST_SCOPE_BLOCK
            return nivoos.map((glob) => ({ ...block, files: [[glob, tests ? SCRIPT_SPEC : SCRIPT]] }))
        }),
    ]
}
