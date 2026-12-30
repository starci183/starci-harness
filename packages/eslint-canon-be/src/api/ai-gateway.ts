/**
 * The rules that hold model calls behind the ai-router gateway (catalog `be-ai-key-custody` `BE_AI_KEY_CUSTODY`, `be-ai-gateway-client`
 * `BE_AI_GATEWAY_CLIENT`; contexts/code/be/ai/gateway.yaml and contexts/code/be/ai/client.yaml).
 *
 *   - `ai-client-through-gateway` judges every `new` of an export of `@langchain/openai`, the one LangChain provider package:
 *     only `ChatOpenAI` and `OpenAIEmbeddings` are built, each from an inline options object with no spread, whose
 *     `configuration.baseURL` is a member read off an options type declared in a `<c>.options.ts` (the gateway URL the
 *     integration's config parsed), and whose `apiKey` is the `reveal()` of a `Secret` of `platform/config` (the gateway's
 *     virtual key). A literal provider URL, a missing base URL (the library falls back to the provider's own) and a
 *     missing key (the library falls back to `OPENAI_API_KEY`) are refused. The constructor is found by its import, never
 *     by its spelling.
 *
 * Which owner may import LangChain, `openai` or another provider SDK at all is the infrastructure table of the slot
 * manifest (`ruleParams.be.infraOwners`, judged by `infra-import-owner`, `be-infra-owner`).
 */
import { keyName } from "../lib/ast.ts"
import { originsOf } from "../lib/declared.ts"
import { hfsOf } from "../lib/hfs.ts"
import { importOf } from "../lib/import-source.ts"
import { isOwnedType } from "../lib/ports.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

/** The LangChain provider package whose clients are judged, and the clients code may build from it. */
const LANGCHAIN_OPENAI = "@langchain/openai"
const GATEWAY_CLIENTS = new Set(["ChatOpenAI", "OpenAIEmbeddings"])

/** The `@langchain/openai` export a constructor callee names, or null when it names none. */
const langchainExportOf = (context: Context, callee: Node): string | null => {
    const fromPackage = (source: string) => source === LANGCHAIN_OPENAI || source.startsWith(`${LANGCHAIN_OPENAI}/`)
    if (callee.type === "Identifier") {
        const binding = importOf(context, callee)
        return binding !== null && fromPackage(binding.source) ? (binding.imported ?? "default") : null
    }
    if (callee.type === "MemberExpression" && !callee.computed && callee.object.type === "Identifier") {
        const binding = importOf(context, callee.object)
        return binding?.imported === "*" && fromPackage(binding.source) ? keyName(callee.property) : null
    }
    return null
}

/** The value of a plain (non-computed, non-spread) property of an object literal, or null. */
const propertyOf = (object: TSESTree.ObjectExpression, name: string): Node | null => {
    for (const property of object.properties) {
        if (property.type === "Property" && !property.computed && keyName(property.key) === name) return property.value
    }
    return null
}

/** True when the object literal, or any object literal nested in it, spreads another value in. */
const spreads = (object: TSESTree.ObjectExpression): boolean =>
    object.properties.some((property) => property.type === "SpreadElement" || (property.value.type === "ObjectExpression" && spreads(property.value)))

/** A member read off a value whose type a `<c>.options.ts` of the repository declares: the URL the integration's config parsed. */
const isOptionsMember = (context: Context, node: Node): boolean => {
    if (node.type !== "MemberExpression" || node.computed) return false
    const hfs = hfsOf(context)
    return originsOf(context, node.object).some((origin) => origin.file.endsWith(".options.ts") && hfs.slotOf(origin.file) !== null)
}

/** `secret.reveal()` on a `Secret` of `platform/config`: the virtual key handed to the library that needs it. */
const isRevealedSecret = (context: Context, node: Node): boolean =>
    node.type === "CallExpression" &&
    node.arguments.length === 0 &&
    node.callee.type === "MemberExpression" &&
    !node.callee.computed &&
    keyName(node.callee.property) === "reveal" &&
    isOwnedType(context, node.callee.object, { name: "Secret", capability: "config", tier: "platform" })

/** The LangChain clients point at the gateway: base URL from options, virtual key from a `Secret`. */
export const aiClientThroughGateway: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Only `ChatOpenAI` and `OpenAIEmbeddings` of `@langchain/openai` are built, each with `configuration.baseURL` read from the integration's options and `apiKey` revealed from a `Secret`." },
        schema: [],
        messages: {
            inline: "`{{name}}` takes an inline options object with no spread, so its base URL and key are visible here: `new {{name}}({ model, apiKey: this.options.virtualKey.reveal(), configuration: { baseURL: this.options.gatewayUrl } })`.",
            baseUrl: "`{{name}}` needs `configuration.baseURL` read from the integration's options (`this.options.gatewayUrl`, parsed by its `<c>.config.ts`). A missing base URL calls the provider directly and a literal URL hard-codes one: every model call goes through the ai-router gateway.",
            apiKey: "`{{name}}` needs `apiKey` set to the gateway's virtual key as `<secret>.reveal()` of a `Secret` from `platform/config` (`this.options.virtualKey.reveal()`). Without it the library reads `OPENAI_API_KEY` from the environment.",
        },
    },
    create(context) {
        return {
            NewExpression(node) {
                const name = langchainExportOf(context, node.callee)
                if (name === null || !GATEWAY_CLIENTS.has(name)) return
                const options = node.arguments[0]
                if (node.arguments.length !== 1 || options?.type !== "ObjectExpression" || spreads(options)) {
                    context.report({ node, messageId: "inline", data: { name } })
                    return
                }
                const configuration = propertyOf(options, "configuration")
                const baseUrl = configuration?.type === "ObjectExpression" ? propertyOf(configuration, "baseURL") : null
                if (baseUrl === null || !isOptionsMember(context, baseUrl)) context.report({ node: baseUrl ?? node, messageId: "baseUrl", data: { name } })
                const apiKey = propertyOf(options, "apiKey")
                if (apiKey === null || !isRevealedSecret(context, apiKey)) context.report({ node: apiKey ?? node, messageId: "apiKey", data: { name } })
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "ai-client-through-gateway": aiClientThroughGateway,
} satisfies Rules

/** Every rule of this law at `error`. */
export const recommended: Recommended = {
    "starci-be/ai-client-through-gateway": "error",
}
