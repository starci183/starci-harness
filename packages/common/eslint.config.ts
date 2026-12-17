import js from "@eslint/js"
import { defineConfig } from "eslint/config"
import tseslint from "typescript-eslint"

/** The package source and specs are linted at the strictest typed level; nothing is disabled inline. */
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
            "@typescript-eslint/no-floating-promises": [
                "error",
                { allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["test", "describe", "suite", "it"] }] },
            ],
        },
    },
    {
        // EmptyOptions is the one declaration of the type that resolves to `{}` on purpose: a module that takes no options.
        files: ["src/record.ts"],
        rules: { "@typescript-eslint/no-generated-empty-object-type": "off" },
    },
    {
        // ErrorParams is a named interface with an index signature (the contract the apps' skeletons declared, which the back-end canon reads as a named type, never an inline object).
        files: ["src/error.ts"],
        rules: { "@typescript-eslint/consistent-indexed-object-style": ["error", "index-signature"] },
    },
)
