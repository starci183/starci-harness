/**
 * The pure helpers of the bundled runtime's `scripts/lib/` and `engine/` (untyped JavaScript) this package imports, typed by the
 * contract each one documents.
 */
declare module "*/runtime/scripts/lib/language.mjs" {
    /** Whether `text` holds a Vietnamese letter, in NFC or NFD spelling. */
    export function hasSecondLanguage(text: unknown): boolean
}

declare module "*/runtime/scripts/hfs/check/explicit-surface-rule.mjs" {
    import type { TSESLint } from "@typescript-eslint/utils"
    import type ts from "typescript"
    /** The rule reporting each export of a TypeScript source whose type the isolated declaration emit cannot write explicitly. */
    export function explicitSurfaceRule(input: { readonly ts: typeof ts }): TSESLint.RuleModule<"inferred", unknown[]>
}
