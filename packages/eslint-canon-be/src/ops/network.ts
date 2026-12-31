/**
 * `network-through-http-client`: a request to another system goes through the `HttpClient` port of `platform/http`, which asks each request for its deadline,
 * retries by one policy and is replaced in a test. The other right way, the runtime's own `fetch` where it is needed, is not ours.
 *
 * Domain, integration, feature and platform code is judged but `platform/http` itself; specs and the test world are not.
 *
 * WHAT IT LETS THROUGH: the global under another name taken from a computed member.
 */
import { hfsOf } from "../lib/hfs.ts"
import { isGlobalName } from "../lib/names.ts"
import { isSpecFile } from "../lib/path.ts"
import { isOwnedBy } from "../lib/ports.ts"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

const JUDGED_TIERS: ReadonlySet<string | null> = new Set(["domain", "integrations", "feature", "platform"])

/** One port to the network. */
export const networkThroughHttpClient: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "The global `fetch` is called in platform/http alone; everything else takes the HttpClient port." },
        schema: [],
        messages: {
            fetch: "This request has no deadline, no retry policy and no double in a test. Take the port of `@modules/platform/http`: `@InjectHttpClient() private readonly http: HttpClient`.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const { filename } = context
        if (isSpecFile(filename) || !JUDGED_TIERS.has(hfs.tierOf(filename) ?? null) || isOwnedBy(hfs, filename, "platform", "http")) return {}
        return {
            CallExpression(node) {
                if (isGlobalName(context, node.callee, "fetch")) context.report({ node, messageId: "fetch" })
            },
        }
    },
}

/** The rules of this file, by name. */
export const rules = { "network-through-http-client": networkThroughHttpClient } satisfies Rules
/** On at error. */
export const recommended: Recommended = { "starci-be/network-through-http-client": "error" }
