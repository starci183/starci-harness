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
import { inComponentParameter } from "../ui/props-and-slots.ts"

/** A position in a file, as the rule of @starci/hfs reports it. */
interface Position {
  readonly line: number
  readonly column: number
}

/** The same rule, silent on the parameter of an exported component: its type is `public-component-signature`'s one finding. */
const leavingComponentParameters = (rule: ReturnType<typeof explicitSurfaceRule>): ReturnType<typeof explicitSurfaceRule> => ({
  ...rule,
  create: (context) => {
    const judged = context as unknown as Parameters<typeof inComponentParameter>[0]
    const offset = (position: Position): number => judged.sourceCode.getIndexFromLoc(position)
    // the rule reads no hfs view itself: without one there is no component layer to leave
    if ((context as unknown as { readonly settings?: { readonly starci?: { readonly hfs?: unknown } } }).settings?.starci?.hfs === undefined) return rule.create(context)
    return rule.create(Object.create(context, {
      report: {
        value: (descriptor: Parameters<typeof context.report>[0]) => {
          if (!inComponentParameter(judged, [offset(descriptor.loc.start), offset(descriptor.loc.end)])) context.report(descriptor)
        },
      },
    }) as typeof context)
  },
})

/** The rules this law contributes to the plugin. */
export const rules = exemptFragmentRules({
  "explicit-export-surface": leavingComponentParameters(explicitSurfaceRule({ ts })),
} satisfies Rules)

/** Every exported type is written out, at error. */
export const recommended: Recommended = {
  "starci-fe/explicit-export-surface": "error",
}
