/**
 * `no-wiring-in-flow-spec`: an e2e spec boots the app through the test world, `useTestWorld({ apps })`, and builds no testing module of its own. The other
 * right way, a module put together in the spec, is not ours: two flows then stand the app up in two ways.
 */
import { basename } from "node:path"
import type { TSESLint } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

/** Files this law governs. A flow is a named lane, not every file that happens to touch a database. */
const isE2eSpec = (filename: string) => /\.e2e-spec\.ts$/.test(basename(String(filename || "").replace(/\\/g, "/")))

/** What a name in scope is bound to (see `bindingOf`). */
interface Binding {
    readonly global?: boolean
    readonly source?: string
    readonly imported?: string
}

/**
 * What a name in scope is: `{ global: true }` when nothing in the file declares it, `{ source, imported }` when it is an
 * import binding, else null (a local declaration).
 */
const bindingOf = (context: Context, node: Node, name: string): Binding | null => {
    let scope: TSESLint.Scope.Scope | null = context.sourceCode.getScope(node)
    while (scope) {
        const variable = scope.set.get(name)
        if (variable) {
            if (variable.defs.length === 0) return { global: true }
            const definition = variable.defs[0]
            if (!definition || definition.type !== "ImportBinding" || definition.node.type !== "ImportSpecifier" || definition.parent?.type !== "ImportDeclaration") return null
            const imported = definition.node.imported
            return { source: definition.parent.source.value, imported: imported.type === "Identifier" ? imported.name : imported.value }
        }
        scope = scope.upper
    }
    return { global: true }
}

/** A flow boots through the shared setup; it does not build its own copy of the app. */
export const noWiringInFlowSpec: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "An e2e spec boots through the shared setup and builds no testing module of its own (contexts/code/test.md)." },
        schema: [],
        messages: {
            wiring:
                "`Test.createTestingModule(...)` builds this flow's own copy of the app. The world is stood up in one place, `src/tests/world/` through `useTestWorld({ apps })`, which boots the real app; a spec file carries no wiring of its own. When the wiring changes, every flow that inlined its own module has to change with it, and two flows standing the world up slightly differently is how nobody learns where they differ. Boot through the world; nothing is overridden, an external service is the world's network fake (`world.fake.<provider>`).",
        },
    },
    create(context) {
        if (!isE2eSpec(context.filename)) return {}
        return {
            CallExpression(node) {
                const callee = node.callee
                if (callee.type !== "MemberExpression" || callee.computed || callee.property.name !== "createTestingModule") return
                if (callee.object.type !== "Identifier") return
                const binding = bindingOf(context, node, callee.object.name)
                if (binding?.source === "@nestjs/testing" && binding.imported === "Test") context.report({ node: callee, messageId: "wiring" })
            },
        }
    },
}

export const rules = {
    "no-wiring-in-flow-spec": noWiringInFlowSpec,
} satisfies Rules

/** Every rule of this law ships at `error`. */
export const recommended: Recommended = {
    "starci-be/no-wiring-in-flow-spec": "error",
}
