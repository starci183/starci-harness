
import { defineRule, type Node, type Recommended, type Rules, } from "../lib/rule.ts"

/** `process.env`, or `import.meta.env`. */
const isEnvObject = (node: Node | null | undefined): boolean => {
  if (!node || node.type !== "MemberExpression" || node.computed) return false
  const name = node.property && node.property.name
  if (name !== "env") return false
  const object = node.object
  if (object.type === "Identifier" && object.name === "process") return true
  return (
    object.type === "MetaProperty" && object.meta.name === "import" && object.property.name === "meta"
  )
}

/** The variable name of `process.env.NAME` / `process.env["NAME"]`, or null. */
const envVariableName = (node: Node | null | undefined): string | null => {
  if (!node || node.type !== "MemberExpression" || !isEnvObject(node.object)) return null
  if (!node.computed && node.property.type === "Identifier") return node.property.name
  if (node.computed && node.property.type === "Literal" && typeof node.property.value === "string") {
    return node.property.value
  }
  return null
}

/** Static text of a literal or an expression-free template, else null. */
const staticText = (node: Node | null | undefined): string | null => {
  if (!node) return null
  if (node.type === "Literal" && typeof node.value === "string") return node.value
  if (node.type === "TemplateLiteral") {
    return node.quasis.map((quasi) => quasi.value.cooked ?? "").join("")
  }
  return null
}

/** An absolute or protocol-relative URL: what a fallback must never carry. */
const URL_TEXT = /^(?:https?:)?\/\/\S+/i

/** Variable names whose value is a secret or an address: a default for one is a hole in a deployment. */
const SENSITIVE_NAME = /(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|URL|URI|HOST|ENDPOINT|ORIGIN)$/i

// -- contexts/code/fe/error/hard-stop.yaml ---------------------------------------------------------

/** A fallback never stands in for a deployment address or secret. */
export const noHardcodedEndpointFallback = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No URL literal as a fallback, and no literal default for an address or secret variable." },
    schema: [],
    messages: {
      url:
        "A URL literal used as a fallback (`?? \"http://...\"`, `|| \"http://...\"` or a parameter default). A missing variable then silently points production at a developer's machine. Read the address from `modules/config`, which throws when it is absent.",
      variable:
        "`{{name}}` is an address or secret variable with a literal default. A default here makes a misconfigured deployment look healthy. Remove the default and let `modules/config` fail loudly when it is missing.",
    },
  },
  create(context) {
    return {
      LogicalExpression(node) {
        if (node.operator !== "??" && node.operator !== "||") return
        const text = staticText(node.right)
        if (text === null) return
        if (URL_TEXT.test(text)) {
          context.report({ node: node.right, messageId: "url" })
          return
        }
        const name = envVariableName(node.left)
        if (name && text !== "" && SENSITIVE_NAME.test(name)) {
          context.report({ node: node.right, messageId: "variable", data: { name } })
        }
      },
      AssignmentPattern(node) {
        const text = staticText(node.right)
        if (text !== null && URL_TEXT.test(text)) context.report({ node: node.right, messageId: "url" })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Rules = {
  "no-hardcoded-endpoint-fallback": noHardcodedEndpointFallback,
}

/** Both are exact syntactic shapes, and both are errors. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error"]))
