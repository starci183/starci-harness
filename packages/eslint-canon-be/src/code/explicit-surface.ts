/**
 * `explicit-export-surface`: an exported declaration states its type, a method's return type included. The other right way, an inferred one, is not ours.
 * A class that extends the result of a call is not reported: the call types its members, and nobody can write those types.
 *
 * It asks the isolated declaration emit of TypeScript, on this file alone (`declarationSurface` of @starci/hfs).
 */
import ts from "typescript"
import { explicitSurfaceRule } from "@starci/hfs/runtime/scripts/hfs/check/explicit-surface-rule.mjs"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

/** The rules this law contributes to the plugin. */
export const rules = {
    "explicit-export-surface": explicitSurfaceRule({ ts }) as RuleModule,
} satisfies Rules

/** Every exported type is written out, at error. */
export const recommended: Recommended = {
    "starci-be/explicit-export-surface": "error",
}
