import { createHash } from "node:crypto"

/** The longest durable name a NATS server takes, in bytes. */
const MAX_BYTES = 255
/** What NATS refuses in a durable name: white space, control characters, the subject tokens `.`, `*`, `>` and the path separators. */
const REFUSED = /[\s\p{Cc}.*>/\\]/u
const READABLE = 180

/**
 * The JetStream durable name of a bus consumer. A name NATS accepts is used as it is, so a durable that already exists keeps its name and its position.
 * Any other name (`reactor.orders.paid`) becomes a readable form of it plus 128 bits of its SHA-256: the same name always gives the same durable, and two names
 * that read alike (`a.b`, `a_b`, `a b`) give different ones.
 */
export const natsDurableName = (consumerName: string): string => {
    if (!REFUSED.test(consumerName) && Buffer.byteLength(consumerName) <= MAX_BYTES) return consumerName
    const readable = consumerName.replaceAll(/[^\w-]+/gu, "_").slice(0, READABLE)
    return `${readable}-${createHash("sha256").update(consumerName).digest("hex").slice(0, 32)}`
}
