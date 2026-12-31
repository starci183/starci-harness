/**
 * `explicit-export-surface`: an exported declaration states its type, a method's return type included. The other right way, an inferred one, is not ours:
 * a change of a body then changes what every importer sees, and says so nowhere. A component that returns only JSX is not reported.
 *
 * It asks the isolated declaration emit of TypeScript, on this file alone (`declarationSurface` of @starci/hfs).
 */
import ts from "typescript"
import { explicitSurfaceRule } from "@starci/hfs/runtime/scripts/hfs/explicit-surface-rule.mjs"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

/** The rules this law contributes to the plugin. */
export const rules = {
    "explicit-export-surface": explicitSurfaceRule({ ts }) as RuleModule,
} satisfies Rules

/** Every exported type is written out, at error. */
export const recommended: Recommended = {
    "starci-be/explicit-export-surface": "error",
}
