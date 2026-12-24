import js from "@eslint/js"
import { defineConfig } from "eslint/config"
import tseslint from "typescript-eslint"
import { structureLint } from "./src/command/check/structure-lint.js"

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
        // The structure of the CLI: contexts/harness/cli/.
        files: ["src/**/*.ts"],
        plugins: { structure: structureLint },
        rules: {
            "structure/imports": "error",
            "structure/orchestrator": "error",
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
