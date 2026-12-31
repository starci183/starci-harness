/**
 * The rules that hold `client-boundary.md` (HFS `fe-client-boundary`, `FE_CLIENT_BOUNDARY`): what a client file never imports, what the server
 * never declares, how raw HTML and response cookies are written.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import type { FunctionNode } from "../lib/bindings.ts"
import { defineRule, type Node, type Recommended, type Rules } from "../lib/rule.ts"

// -- contexts/code/fe.md (`fe-server-action-forbidden` FE_SERVER_ACTION_FORBIDDEN) -------------------

/**
 * The front end serves no API: no `"use server"` directive, at the top of a module or as the first statement of a function.
 * Reads and writes reach the back end through the operations of `modules/api` and the SWR hooks; a write that must run on a
 * server is a GraphQL mutation of the back end.
 */
export const noServerAction = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No `\"use server\"` directive (module or function level): the front end holds no Server Action." },
    schema: [],
    messages: {
      action:
        "`\"use server\"` makes this a Server Action: an HTTP endpoint the front end serves, with its own input parsing, credential and error mapping beside the back end's. The front end serves no API. Write it as a GraphQL mutation of the back end, call it through its operation in `modules/api/graphql/mutations/` and its SWR hook (`hooks/swr/`), and report the outcome through `modules/toast`.",
    },
  },
  create(context) {
    const check = (statements: readonly Node[] | undefined): void => {
      for (const statement of statements ?? []) {
        if (statement.type !== "ExpressionStatement" || typeof statement.directive !== "string") return
        if (statement.directive === "use server") context.report({ node: statement, messageId: "action" })
      }
    }
    const body = (node: FunctionNode): void => {
      if (node.body?.type === "BlockStatement") check(node.body.body)
    }
    return {
      Program: (program: TSESTree.Program) => check(program.body),
      FunctionDeclaration: body,
      FunctionExpression: body,
      ArrowFunctionExpression: body,
    }
  },
})

// -- packages/hfs/catalog/rule/fe/fe-client-boundary.yaml -----------------------------------------------------------------

/** Raw HTML is set only on a `<script>`, where the framework has no other way to inline JSON-LD or the theme bootstrap. */
export const noDangerousHtml = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`dangerouslySetInnerHTML` only on `<script>`; never on a visible element." },
    schema: [],
    messages: {
      html:
        "`dangerouslySetInnerHTML` on `<{{tag}}>` writes a string into the page as markup, so any text from a user, a provider or a message catalogue becomes script. Render the content as elements. The one legitimate use is a `<script>` carrying JSON-LD or the theme bootstrap, from a constant this app wrote.",
    },
  },
  create(context) {
    return {
      JSXAttribute(node: TSESTree.JSXAttribute) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "dangerouslySetInnerHTML") return
        const opening = node.parent
        const tag = opening.name.type === "JSXIdentifier" ? opening.name.name : "element"
        if (tag !== "script") context.report({ node, messageId: "html", data: { tag } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Rules = {
  "no-server-action": noServerAction,
  "no-dangerous-html": noDangerousHtml,
}

/** Every rule is an error. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-fe/${name}`, "error"]))
