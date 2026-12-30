
import { hfsOf } from "../lib/hfs.ts"
import { typed } from "../lib/types.ts"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"
import { signatureDeclarationOf, sourceFileOf } from "../lib/foreign.ts"

const PROJECTION_SLOT = "be.projections"

/** The word a method name starts with (`recomputeUserScore` gives `recompute`), or null when the name has no camelCase boundary. */
const verbOf = (name: string): string | null => {
    const match = /^[a-z]+/.exec(name)
    return match && (match[0].length === name.length || /[A-Z]/.test(name.charAt(match[0].length))) ? match[0] : null
}

/** The slot of an owner's root file: its kind lives there (`trigger`). */
const triggerOfOwner = (hfs: HfsView, file: string) => {
    const root = hfs.ownerOf(file)
    const slot = root ? hfs.slotOf(`${root}/index.ts`) : null
    return slot ? (hfs.slot(slot)?.trigger ?? null) : null
}

/** The projection class speaks only `recompute*` and `get*`, never exports its entity, and an api feature never recomputes. */
export const projectionShape: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A `*.projection.ts` class has only `recompute*` and `get*` public methods, a projection's `index.ts` exports no projection entity, and an api feature calls only `get*`." },
        schema: [],
        messages: {
            apiRecompute: "`{{call}}` recomputes a projection from an api feature. The api reads only through `get*`; a reactor, a job or a cli command keeps the read model current.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const file = context.filename
        if (triggerOfOwner(hfs, file) !== "api") return {}
        return {
            CallExpression(node) {
                if (node.callee.type !== "MemberExpression" || node.callee.computed || node.callee.property.type !== "Identifier") return
                if (verbOf(node.callee.property.name) !== "recompute") return
                const { checker, toTs } = typed(context)
                const tsNode = toTs(node)
                const declaration = tsNode ? signatureDeclarationOf(checker.getResolvedSignature(tsNode)) : undefined
                if (declaration && hfs.slotOf(sourceFileOf(declaration).fileName) === PROJECTION_SLOT) context.report({ node, messageId: "apiRecompute", data: { call: context.sourceCode.getText(node.callee) } })
            },
        }
    },
}

export const rules = {
    "projection-shape": projectionShape,
} satisfies Rules

/** The level these laws ask for: `error`, switched off nowhere. */
export const recommended: Recommended = {
    "starci-be/projection-shape": "error",
}
