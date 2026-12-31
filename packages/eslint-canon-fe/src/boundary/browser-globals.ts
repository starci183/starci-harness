/**
 * `browser-global-owner`: what the browser and the process keep is reached through one module each: `localStorage`, `sessionStorage` and
 * `document.cookie` in `modules/storage`, `process.env` in `modules/config`, `fetch` in the API layer. The other right way, using the global where it is
 * needed, is not ours: a missing store, a wrong key, an absent variable and a failed request are then handled in as many ways as there are callers.
 *
 * WHAT IT LETS THROUGH: `process.env.NODE_ENV`, which the bundler writes; a global through an alias; specs, and files that are no product source
 * (`next.config.ts`).
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { memberName } from "@starci/eslint-grammar/lib/names.mjs"
import { hfsOf } from "../lib/hfs.ts"
import { defineRule, type AnyContext, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { fileOf, globalReferences, isApiLayer, isProductSource } from "../lib/scope.ts"

const STORES: ReadonlySet<string> = new Set(["localStorage", "sessionStorage"])
const ROOTS: ReadonlySet<string> = new Set(["window", "globalThis", "self"])
const NAMES: ReadonlySet<string> = new Set([...STORES, ...ROOTS, "document", "process", "fetch"])
const SPEC = /\.spec\.[cm]?tsx?$/

/** What a reference to a global reaches, and the node that says it: `window.fetch` reaches `fetch`. */
const reached = (reference: TSESTree.Identifier | TSESTree.JSXIdentifier): { readonly name: string; readonly node: Node } => {
  const { parent } = reference
  if (!ROOTS.has(reference.name) || parent?.type !== "MemberExpression" || parent.object !== reference) return { name: reference.name, node: reference }
  return { name: memberName(parent) ?? "", node: parent }
}

/** The member read on a node (`document` in `document.cookie`), or null. */
const memberOn = (node: Node): TSESTree.MemberExpression | null => (node.parent?.type === "MemberExpression" && node.parent.object === node ? node.parent : null)

const inModule = (context: AnyContext, name: string): boolean => hfsOf(context).relative(fileOf(context)).includes(`/modules/${name}/`)

/** One module reaches each global. */
export const browserGlobalOwner = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`localStorage`, `sessionStorage` and `document.cookie` are read in `modules/storage`, `process.env` in `modules/config`, `fetch` in `modules/api`." },
    schema: [],
    messages: {
      storage: "`{{what}}` is reached here. A store that is full, blocked or absent on the server is handled once, in `modules/storage`: read and write it through a function of that module.",
      config: "`process.env` is read here. The environment is read once, in `modules/config`, which throws when a variable is absent: import the value from there.",
      api: "`fetch` is called here. A request leaves through `modules/api`, which holds the address, the sign-in, the time limit and the errors: write the call there.",
    },
  },
  create(context) {
    if (!isProductSource(context) || SPEC.test(context.filename)) return {}
    const isStorage = inModule(context, "storage"), isConfig = inModule(context, "config"), isApi = isApiLayer(context)
    return {
      "Program:exit"() {
        for (const reference of globalReferences(context, NAMES)) {
          if (reference.parent?.type === "TSTypeQuery") continue
          const { name, node } = reached(reference)
          const member = memberOn(node)
          if (STORES.has(name) && !isStorage) context.report({ node, messageId: "storage", data: { what: name } })
          else if (name === "document" && member !== null && memberName(member) === "cookie" && !isStorage) context.report({ node: member, messageId: "storage", data: { what: "document.cookie" } })
          else if (name === "fetch" && !isApi) context.report({ node, messageId: "api" })
          else if (name === "process" && member !== null && memberName(member) === "env" && !isConfig) {
            const variable = memberOn(member)
            if (variable === null || memberName(variable) !== "NODE_ENV") context.report({ node: member, messageId: "config" })
          }
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules = { "browser-global-owner": browserGlobalOwner } satisfies Rules

/** Every rule is an error. */
export const recommended: Recommended = { "starci-fe/browser-global-owner": "error" }
