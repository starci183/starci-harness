import js from "@eslint/js"
import { defineConfig } from "eslint/config"
import sonarjs from "eslint-plugin-sonarjs"
import unicorn from "eslint-plugin-unicorn"
import tseslint from "typescript-eslint"
import { structureLint } from "./src/command/check/structure-lint.js"

/**
 * Sonar judges cli/src on main alone, so a bug it finds there costs a whole release. These are the rules of its default profile typed BUG that neither the
 * compiler nor the typed level above holds, less those for React, Vue and HTML; the plugins are the ones the app canons run (eslint-canon-be, sonar-way.mjs).
 * S7727 is `structure/array-callback`: Sonar raises it only for a function that takes the index as well, unicorn/no-array-callback-reference for each one
 * passed by name.
 */
const SONAR_BUGS = [
    "anchor-precedence", "bitwise-operators", "comma-or-logical-or-case", "constructor-for-side-effects", "empty-string-repetition",
    "existing-groups", "for-loop-increment-sign", "generator-without-yield", "new-operator-misuse", "no-all-duplicated-branches",
    "no-collection-size-mischeck", "no-control-regex", "no-delete-var", "no-element-overwrite", "no-empty-alternatives", "no-empty-character-class",
    "no-empty-collection", "no-floating-point-equality", "no-globals-shadowing", "no-identical-conditions", "no-identical-expressions",
    "no-ignored-return", "no-invalid-regexp", "no-literal-call", "no-misleading-character-class", "no-parameter-reassignment", "no-try-promise",
    "no-unthrown-error", "no-use-of-empty-return-value", "no-useless-increment", "no-useless-intersection", "non-existent-operator",
    "reduce-initial-value", "stateful-regex",
]

/** The CLI source is linted at the strictest typed level; nothing is disabled inline. */
export default defineConfig(
    { ignores: ["dist/**", "node_modules/**"] },
    js.configs.recommended,
    tseslint.configs.strictTypeChecked,
    tseslint.configs.stylisticTypeChecked,
    {
        languageOptions: {
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname,
            },
        },
        linterOptions: {
            noInlineConfig: true,
            reportUnusedDisableDirectives: "error",
        },
        rules: {
            "@typescript-eslint/explicit-module-boundary-types": "error",
            "@typescript-eslint/consistent-type-imports": "error",
            "@typescript-eslint/switch-exhaustiveness-check": "error",
            "no-console": "error",
            // Sonar's reliability gate (S2871) refuses a sort without a compare function; catch it here, before CI.
            "@typescript-eslint/require-array-sort-compare": ["error", { ignoreStringArrays: false }],
            // Sonar's security gate (S2245) refuses Math.random in new code; node:crypto randomInt or randomBytes take its place.
            "no-restricted-properties": ["error", { object: "Math", property: "random", message: "use randomInt or randomBytes of node:crypto (Sonar S2245)" }],
        },
    },
    {
        plugins: { sonarjs, unicorn },
        rules: {
            ...Object.fromEntries(SONAR_BUGS.map((name) => [`sonarjs/${name}`, "error"])),
            "no-unreachable": "error", // S1763
            "no-unreachable-loop": "error", // S1751
            "unicorn/no-accessor-recursion": "error", // S7725
            "unicorn/no-invalid-fetch-options": "error", // S7733
            "unicorn/no-negation-in-equality-check": "error", // S7736
            "unicorn/no-thenable": "error", // S7739
        },
    },
    {
        // The structure of the CLI: contexts/harness/cli/.
        files: ["src/**/*.ts"],
        plugins: { structure: structureLint },
        rules: {
            "structure/imports": "error",
            "structure/orchestrator": "error",
            "structure/array-callback": "error", // S7727
        },
    },
    {
        files: ["src/main.ts"],
        rules: {
            "no-restricted-syntax": ["error", { selector: "CallExpression[callee.property.name=/^alias(?:es)?$/]", message: "contexts/harness/cli/one-name.yaml: a command has one name. Rename it everywhere in the same change; the old name is gone" }],
        },
    },
    {
        // A spec's random input judges nothing a user relies on.
        files: ["**/*.test.ts"],
        rules: { "no-restricted-properties": "off" },
    },
)
