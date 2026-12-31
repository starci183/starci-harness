/**
 * The rules that hold the composition files of a back-end app (catalog `be-app-composition-budget`
 * `BE_APP_COMPOSITION_BUDGET` and `be-app-env-required` `BE_APP_ENV_REQUIRED`). An app's `src/` holds five roles, named by the entries of its `be.app.*` slot (`lib/app-roles.mjs`):
 * `main.ts`, `app.module.ts`, `<app>.env.ts`, `<app>.options.ts` and the composition groups `compose/<area>.ts`.
 *
 *   - `app-file-budget` (`BE_APP_COMPOSITION_BUDGET`) holds each composition file to the line budget its app slot names
 *     (`budget` of the slot, keyed by the same entry: `app.module.ts` 250, `<app>.env.ts` 150, `<app>.options.ts` 200, `compose/<area>.ts` 120,
 *     `main.ts` 80), counted in lines EXCLUDING import declarations (a multi-line import counts none of its lines): an import
 *     is the cost of naming a capability, not composition. The budget is absolute, not a ratchet: an app root that outgrows it moves
 *     an area into a new group.
 */
import { APP_ENV_ROLE, APP_OPTIONS_ROLE, appRoleOf } from "../lib/app-roles.ts"
import { hfsOf } from "../lib/hfs.ts"
import { isDeclarationFile, normalizePath } from "../lib/path.ts"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

/** The lines of a source text that no import declaration (`import ...` or `import x = require(...)`) covers, one or many lines each. */
const linesExcludingImports = (text: string, body: ReadonlyArray<{ readonly type: string, readonly loc?: { readonly start: { readonly line: number }, readonly end: { readonly line: number } } | null }>): number => {
    const covered = new Set<number>()
    for (const statement of body) {
        if ((statement.type !== "ImportDeclaration" && statement.type !== "TSImportEqualsDeclaration") || !statement.loc) continue
        for (let line = statement.loc.start.line; line <= statement.loc.end.line; line += 1) covered.add(line)
    }
    // a trailing newline opens no line
    return text.split(/\r?\n/).length - (text.endsWith("\n") ? 1 : 0) - covered.size
}

/** Each composition file of an app stays within the line budget its app slot names, counted without its import lines. */
export const appFileBudget: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "`main.ts`, `app.module.ts`, `<app>.env.ts`, `<app>.options.ts` and `compose/<area>.ts` stay within the line budget of their app slot, counted without import lines." },
        schema: [],
        messages: {
            over: "This {{role}} has {{lines}} lines excluding imports, over its budget of {{max}} (the `budget` of slot {{slot}}). {{fix}}",
        },
    },
    create(context) {
        const filename = normalizePath(context.filename)
        if (isDeclarationFile(filename)) return {}
        const hfs = hfsOf(context)
        const role = appRoleOf(hfs, filename)
        const max = role ? hfs.slot(role.slot)?.budget?.[role.entry] : undefined
        if (!role || max === undefined || !Number.isInteger(max)) return {}
        const fix = role.entry === APP_ENV_ROLE
            ? "Keep typed, fail-fast environment parsing only here; move module composition into `compose/<area>.ts` and business code into its owning module."
            : role.entry === APP_OPTIONS_ROLE
            ? "Keep options types and port bindings here; move environment parsing into `<app>.env.ts` and module, queue or scheduler lists into `compose/<area>.ts`."
            : role.entry === "main.ts"
            ? "Move environment parsing into `<app>.env.ts` and module composition into `compose/<area>.ts`; keep the bootstrap here."
            : "Move one area of the composition into its own group `apps/<app>/src/compose/<area>.ts` and spread it in `app.module.ts`."
        return {
            "Program:exit"(node) {
                const lines = linesExcludingImports(context.sourceCode.text, node.body)
                if (lines > max) context.report({ node, loc: { line: 1, column: 0 }, messageId: "over", data: { role: role.entry, lines, max, slot: role.slot, fix } })
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "app-file-budget": appFileBudget,
} satisfies Rules

/** Every rule starts at error; an app already over a budget migrates its lists into compose/. */
export const recommended: Recommended = {
    "starci-be/app-file-budget": "error",
}
