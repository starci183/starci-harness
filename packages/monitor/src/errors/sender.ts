import { createEventEnvelope, createTransport, getEnvelopeEndpointWithUrlEncodedAuth, makeDsn, serializeEnvelope } from "@sentry/core"
import type { DsnComponents, Event, EventEnvelope, SdkMetadata } from "@sentry/core"
import type { PartOutcome } from "../ports.ts"

/** The form of a DSN. It is judged here first: the SDK prints a wrong one to the console, key and all. */
const DSN = /^https?:\/\/[^\s:@/]+(?::[^\s:@/]*)?@[^\s:@/]+(?::\d{1,5})?(?:\/[^\s?#]*)?\/\d+$/u

/** True when the text is the address of a project of the tracker. */
export const isDsn = (text: string): boolean => DSN.test(text)

/** `infer_ip: never` asks the tracker not to write down the address the event came from. */
const METADATA: SdkMetadata = { sdk: { name: "starci.monitor", version: "1", settings: { infer_ip: "never" } } }

/** Not a request may hang longer than this on a tracker that takes the connection and says nothing. */
const SEND_TIMEOUT_MS = 5_000

/** So many events may be under way; one more is dropped. */
const UNDER_WAY = 30

/** One request to the tracker, ready to go. */
export interface TrackerRequest {
    readonly url: string
    readonly body: string | Uint8Array<ArrayBuffer>
}

/** What a sender works with. */
export interface SenderOptions {
    readonly dsn: string
    /** How the request is made. */
    readonly fetch: typeof fetch
    /** Settings of the request that only one side knows, as `keepalive` in a browser. */
    readonly request?: RequestInit
    readonly settled: (outcome: PartOutcome, count: number) => void
}

/** Sends events to the tracker. */
export interface Sender {
    /** Hands the event over; never throws, never waits. */
    send(event: Event): void
    /** The request an event would go out with. */
    requestOf(event: Event): TrackerRequest
    flush(timeoutMs: number): Promise<void>
}

const plainBody = (body: string | Uint8Array): string | Uint8Array<ArrayBuffer> => (typeof body === "string" ? body : new Uint8Array(body))

const envelopeOf = (event: Event, dsn: DsnComponents): EventEnvelope => createEventEnvelope(event, dsn, METADATA)

const isTaken = (status: number): boolean => status >= 200 && status < 300

/** The sender for a DSN, or nothing when the text is none. */
export const createSender = ({ dsn, fetch: request, request: extra = {}, settled }: SenderOptions): Sender | undefined => {
    const target = isDsn(dsn) ? makeDsn(dsn) : undefined
    if (target === undefined) return undefined
    const url = getEnvelopeEndpointWithUrlEncodedAuth(target)
    const transport = createTransport({ bufferSize: UNDER_WAY, recordDroppedEvent: () => undefined }, async ({ body }) => {
        const answer = await request(url, {
            method: "POST",
            body: plainBody(body),
            redirect: "error",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
            ...extra,
        })
        await answer.body?.cancel()
        return { statusCode: answer.status, headers: { "x-sentry-rate-limits": answer.headers.get("x-sentry-rate-limits"), "retry-after": answer.headers.get("retry-after") } }
    })
    return {
        send: (event) => {
            // Without a status the event never went out: too many were under way, or the tracker asked for a pause.
            transport.send(envelopeOf(event, target)).then(
                ({ statusCode }) => { settled(statusCode === undefined ? "dropped" : isTaken(statusCode) ? "sent" : "failed", 1) },
                () => { settled("failed", 1) },
            )
        },
        requestOf: (event) => ({ url, body: plainBody(serializeEnvelope(envelopeOf(event, target))) }),
        flush: async (timeoutMs) => { await transport.flush(timeoutMs) },
    }
}
