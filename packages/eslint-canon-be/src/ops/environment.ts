/**
 * `app-env-required`: the environment is read once. `process.env` stands in `platform/config` alone; an app's `main.ts` hands an `EnvSource` to the reader of
 * its `<app>.env.ts`, and every other file receives typed options. The other right way, a variable read where it is needed, is not ours: a missing key then
 * shows when that line runs and not when the app starts.
 *
 * Specs and the test world are left out. `env` imported from `node:process` is the same read: an app's `main.ts` and `<app>.env.ts` may take it.
 *
 * WHAT IT LETS THROUGH: `env` read from `process` under another name.
 */
import { hfsOf } from "../lib/hfs.ts"
import { isGlobalName, memberName } from "../lib/names.ts"
import { isSpecFile } from "../lib/path.ts"
import { isOwnedBy } from "../lib/ports.ts"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

const JUDGED_TIERS: ReadonlySet<string | null> = new Set(["app", "domain", "integrations", "feature", "platform"])

/** The environment is read in one place. */
export const appEnvRequired: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "`process.env` is read in platform/config alone; an app parses it once, in main.ts." },
        schema: [],
        messages: {
            env: "A key read here is missed when this line runs, not when the app starts. Read it in `<app>.env.ts` from the `EnvSource` that `main.ts` makes, and take the typed value as an option.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const { filename } = context
        if (isSpecFile(filename) || !JUDGED_TIERS.has(hfs.tierOf(filename) ?? null) || isOwnedBy(hfs, filename, "platform", "config")) return {}
        const isEntry = hfs.tierOf(filename) === "app" && /(?:^|\/)(?:main|[^/]+\.env)\.ts$/.test(hfs.relative(filename))
        return {
            ImportDeclaration(node) {
                if (isEntry || (node.source.value !== "process" && node.source.value !== "node:process")) return
                for (const item of node.specifiers) {
                    if (item.type === "ImportSpecifier" && item.imported.type === "Identifier" && item.imported.name === "env") context.report({ node: item, messageId: "env" })
                }
            },
            MemberExpression(node) {
                if (memberName(node) === "env" && isGlobalName(context, node.object, "process")) context.report({ node, messageId: "env" })
            },
        }
    },
}

/** The rules of this file, by name. */
export const rules = { "app-env-required": appEnvRequired } satisfies Rules
/** On at error. */
export const recommended: Recommended = { "starci-be/app-env-required": "error" }
