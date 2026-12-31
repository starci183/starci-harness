/**
 * `explicit-export-surface`: an exported declaration states its type. The other right way, an inferred one, is not ours. A component that returns only
 * JSX is not reported, nor a class that extends the result of a call: the call types its members.
 *
 * It asks the isolated declaration emit of TypeScript, on this file alone (`declarationSurface` of @starci/hfs).
 */
import ts from "typescript"
import { explicitSurfaceRule } from "@starci/hfs/runtime/scripts/hfs/check/explicit-surface-rule.mjs"
import type { Recommended, Rules } from "../lib/rule.ts"
import { exemptFragmentRules } from "../lib/fragment.ts"

/** The rules this law contributes to the plugin. */
export const rules = exemptFragmentRules({
  "explicit-export-surface": explicitSurfaceRule({ ts }),
} satisfies Rules)

/** Every exported type is written out, at error. */
export const recommended: Recommended = {
  "starci-fe/explicit-export-surface": "error",
}
