import { createHash } from "node:crypto"
import { isRecord } from "@starci/common"
import type { FailureClass } from "@starci/nest-kit"
import type { DomainEventEnvelope } from "../types.ts"

/** One text of the ledger and the revision a write that replaces it has to name. */
export interface LedgerText {
    readonly text: string
    readonly revision: number
}

/**
 * Where the transport keeps what it has to remember of the events a consumer failed on. Every write names the revision it read (0: there is none), and a write that names another one is
 * refused, so two processes never both set the same event aside.
 */
export interface DeliveryLedger {
    read(key: string): Promise<LedgerText | null>
    /** Writes the text and answers its revision. */
    write(key: string, text: string, revision: number): Promise<number>
    remove(key: string): Promise<void>
    keys(): Promise<readonly string[]>
}

/** Why an event was set aside, since when and under which build, and when its alert was raised: until then the alert is still due. */
export interface EventPark {
    readonly failureClass: FailureClass
    readonly reason: string
    readonly build: string
    readonly parkedAt: string
    readonly alertedAt: string | null
    readonly envelope: DomainEventEnvelope<Record<string, unknown>>
}

/** What is remembered of one event for one consumer. */
export interface DeliveryRecord {
    readonly consumer: string
    readonly topic: string
    /** The tries that began since the event was last handed back. */
    readonly tries: number
    /** The failures in a row that pass by themselves; they are no tries. */
    readonly outages: number
    /** How many times the event was handed back. */
    readonly resumeCount: number
    /** Where the consumer reports how it left the event; none for one of a relay that follows nothing. */
    readonly reportTo?: string | undefined
    readonly parked: EventPark | null
}

/** The bucket of a stream; NATS takes letters, digits, `-` and `_` in its name. */
export const ledgerName = (stream: string): string => `${stream.replaceAll(/[^\w-]/gu, "_")}_deliveries`

const PLAIN = /^[\w-]{1,200}$/u

/** A part of a key as it is when the bucket takes it, else its SHA-256. */
const keyPart = (value: string): string => (PLAIN.test(value) ? value : createHash("sha256").update(value).digest("hex"))

/** The key of one event for one consumer. */
export const ledgerKey = (durable: string, eventId: string): string => `${keyPart(durable)}.${keyPart(eventId)}`

/** True when the key is one of the consumer's. */
export const isKeyOf = (durable: string, key: string): boolean => key.startsWith(`${keyPart(durable)}.`)

/** Reads a record back; one that is none is refused, never guessed at. */
export const parseRecord = (text: string): DeliveryRecord => {
    const value: unknown = JSON.parse(text)
    if (!isRecord(value) || typeof value.consumer !== "string" || typeof value.tries !== "number" || typeof value.resumeCount !== "number") {
        throw new TypeError("the ledger holds a text that is no delivery record")
    }
    return value as unknown as DeliveryRecord
}

/** A ledger in the memory of the process: for a connector that brings none, as in a spec. */
export class MemoryDeliveryLedger implements DeliveryLedger {
    readonly #texts = new Map<string, LedgerText>()
    #revision = 0

    read(key: string): Promise<LedgerText | null> {
        return Promise.resolve(this.#texts.get(key) ?? null)
    }

    write(key: string, text: string, revision: number): Promise<number> {
        if ((this.#texts.get(key)?.revision ?? 0) !== revision) return Promise.reject(new Error(`the ledger holds another revision of ${key}`))
        this.#revision += 1
        this.#texts.set(key, { text, revision: this.#revision })
        return Promise.resolve(this.#revision)
    }

    remove(key: string): Promise<void> {
        this.#texts.delete(key)
        return Promise.resolve()
    }

    keys(): Promise<readonly string[]> {
        return Promise.resolve([...this.#texts.keys()])
    }
}
