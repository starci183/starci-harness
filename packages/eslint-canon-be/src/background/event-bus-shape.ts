/**
 * The event-bus law (catalog `be-event-bus-shape` `BE_EVENT_BUS_SHAPE`; contexts/code/be/event-bus/loop.yaml): delivery on pgmq is at
 * least once and unordered, so every event carries a business dedupe key and every consumer is a static subscription.
 *
 *   - `event-subscription-static` refuses a `subscribe(queue, consumer, options?)` call of a file that imports platform/event-bus whose
 *     queue is not a `*_TOPIC_QUEUE` constant imported from `@modules/platform/event-bus` (the literal constants `db-pgmq-declared` holds to the
 *     migrations), or whose options are not an object literal of literal values.
 *
 * The rule judges every app: the bus is pgmq.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import type { RuleModule, Recommended, Rules } from "../lib/rule.ts"

/** The public entry of the event bus capability. */
const EVENT_BUS_MODULE = "@modules/platform/event-bus"
/** The name every consumer queue constant ends with. */
const TOPIC_QUEUE = /_TOPIC_QUEUE$/

/** A subscription names a literal topic-queue constant of platform/event-bus and literal options. */
export const eventSubscriptionStatic: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A reactor subscribes with a *_TOPIC_QUEUE constant imported from platform/event-bus and literal options." },
        schema: [],
        messages: {
            queue: "`subscribe` must name its queue with a `*_TOPIC_QUEUE` constant imported from `@modules/platform/event-bus`, the literal constant whose pgmq queue, dead-letter queue and topic binding a migration declares (`db-pgmq-declared`); a computed or local queue name is a subscription nobody can see.",
            options: "`subscribe` options are an object literal of literal values (`{ maxDeliveries: 5 }`), so the subscription is static data.",
        },
    },
    create(context) {
        const topicQueues = new Set<string>()
        let importsBus = false
        const literalOptions = (node: TSESTree.Node): boolean => node.type === "ObjectExpression" && node.properties.every((property) =>
            property.type === "Property" && !property.computed && property.value.type === "Literal")
        return {
            ImportDeclaration(node) {
                if (node.source.value !== EVENT_BUS_MODULE) return
                importsBus = true
                for (const specifier of node.specifiers) {
                    if (specifier.type === "ImportSpecifier" && TOPIC_QUEUE.test(specifier.local.name)) topicQueues.add(specifier.local.name)
                }
            },
            CallExpression(node) {
                const callee = node.callee
                if (!importsBus || callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier" || callee.property.name !== "subscribe" || node.arguments.length < 2) return
                const queue = node.arguments[0]
                const options = node.arguments[2]
                if (queue === undefined) return
                if (queue.type !== "Identifier" || !topicQueues.has(queue.name)) context.report({ node: queue, messageId: "queue" })
                if (options !== undefined && !literalOptions(options)) context.report({ node: options, messageId: "options" })
            },
        }
    },
}

/** The rules of the event-bus law, by name. */
export const rules = { "event-subscription-static": eventSubscriptionStatic } satisfies Rules
/** On at error. */
export const recommended: Recommended = { "starci-be/event-subscription-static": "error" }
