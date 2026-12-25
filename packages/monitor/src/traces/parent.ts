import { createHash } from "node:crypto"

const HEX = /^[0-9a-f]{32}$/u

const traceIdOf = (correlationId: string): string => {
    const plain = correlationId.toLowerCase().replaceAll("-", "")
    const id = HEX.test(plain) ? plain : createHash("sha256").update(correlationId).digest("hex").slice(0, 32)
    return /^0+$/u.test(id) ? `${id.slice(1)}1` : id
}

/** The `traceparent` of the work a correlation id belongs to. A request and the job it wrote know the same id and nothing else of each other, so the trace is made of it. */
export const parentOf = (correlationId: string): string => {
    const traceId = traceIdOf(correlationId)
    const spanId = traceId.slice(0, 16)
    return `00-${traceId}-${/^0+$/u.test(spanId) ? "0000000000000001" : spanId}-01`
}
