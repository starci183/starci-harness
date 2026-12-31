import { isPlainRecord } from "@starci/common"
import type { DisabledReason, MaybePromise } from "./types.ts"
import { AiRouterError } from "./errors.ts"

/**
 * The shared health of one key, one provider or one key and model ("lane"). Every field is a JSON number, string or
 * null, so an adapter can store it anywhere. Times are epoch milliseconds; 0 means "not set".
 */
export interface HealthRecord {
    /** `open` past `openUntil` is reported as half-open and admits one probe. */
    readonly breaker: "closed" | "open"
    /** Consecutive transient failures since the last success. */
    readonly failures: number
    readonly openUntil: number
    /** The cooldown the breaker last opened with; the next failed probe doubles it. */
    readonly cooldownMs: number
    /** A blacklisted key is no candidate until then; `Number.MAX_SAFE_INTEGER` means until its secret changes or `reset()`. */
    readonly disabledUntil: number
    readonly disabledReason: DisabledReason | null
    /** The provider's error code that blacklisted the key, for health and telemetry. */
    readonly disabledCode: string | null
    /**
     * A 64-bit fingerprint (SHA-256, truncated) of the secret the key held when it was blacklisted, `""` when it had
     * none: a different secret lifts the blacklist. Never the secret.
     */
    readonly fingerprint: string | null
    /** The lane's last reported remaining requests, or null when the provider never said. */
    readonly remainingRequests: number | null
    readonly requestsResetAt: number
    readonly remainingTokens: number | null
    readonly tokensResetAt: number
    /** A 429 keeps the lane out until then. */
    readonly cooldownUntil: number
    /** A provider's spend this UTC day (`YYYY-MM-DD`) and month (`YYYY-MM`), against its `budget`. */
    readonly spendDay: string
    readonly spendDayCost: number
    readonly spendMonth: string
    readonly spendMonthCost: number
}

/**
 * Where breaker, blacklist, headroom and budget state lives. The in-memory store is the default; `openSqliteStateStore`
 * and `redisStateStore` keep it across restarts and share it between processes. Methods may be synchronous or async.
 */
export interface StateStore {
    get(key: string): MaybePromise<HealthRecord | undefined>
    set(key: string, record: HealthRecord): MaybePromise<void>
    delete(key: string): MaybePromise<void>
    /** Every key that starts with the prefix; `reset()` uses it. */
    keys(prefix: string): MaybePromise<readonly string[]>
    /** Takes the lease if it is free or expired and returns true; returns false while another holder has it. Must be atomic. */
    lease(key: string, ttlMs: number): MaybePromise<boolean>
    release(key: string): MaybePromise<void>
}

/** A record with nothing known: a closed breaker, an enabled key, unknown headroom, nothing spent. */
export const EMPTY_RECORD: HealthRecord = Object.freeze({
    breaker: "closed",
    failures: 0,
    openUntil: 0,
    cooldownMs: 0,
    disabledUntil: 0,
    disabledReason: null,
    disabledCode: null,
    fingerprint: null,
    remainingRequests: null,
    requestsResetAt: 0,
    remainingTokens: null,
    tokensResetAt: 0,
    cooldownUntil: 0,
    spendDay: "",
    spendDayCost: 0,
    spendMonth: "",
    spendMonthCost: 0,
})

const isNumber = (value: unknown): boolean => typeof value === "number" && Number.isFinite(value)
const isNumberOrNull = (value: unknown): boolean => value === null || isNumber(value)
const isString = (value: unknown): boolean => typeof value === "string"
const isStringOrNull = (value: unknown): boolean => value === null || isString(value)

/** What each field of a stored record must be. */
const FIELDS: Readonly<Record<keyof HealthRecord, (value: unknown) => boolean>> = {
    breaker: (value) => value === "open" || value === "closed",
    failures: isNumber,
    openUntil: isNumber,
    cooldownMs: isNumber,
    disabledUntil: isNumber,
    disabledReason: (value) => value === null || value === "auth" || value === "missing" || value === "quota",
    disabledCode: isStringOrNull,
    fingerprint: isStringOrNull,
    remainingRequests: isNumberOrNull,
    requestsResetAt: isNumber,
    remainingTokens: isNumberOrNull,
    tokensResetAt: isNumber,
    cooldownUntil: isNumber,
    spendDay: isString,
    spendDayCost: isNumber,
    spendMonth: isString,
    spendMonthCost: isNumber,
}

function refused(where: string, what: string): AiRouterError {
    return new AiRouterError({ errorClass: "config", message: `the stored health record${where} ${what}; delete it from the state store` })
}

/**
 * Reads a stored record. It holds every field of `HealthRecord`; anything else is refused, for a guessed field would forget a
 * blacklisted key or money already spent. `key` names the record in the refusal. Durable adapters parse their JSON through it.
 */
export function toHealthRecord(value: unknown, key?: string): HealthRecord {
    const where = key === undefined ? "" : ` at ${key}`
    if (!isPlainRecord(value)) throw refused(where, "is not an object")
    const wrong = Object.entries(FIELDS).filter(([name, holds]) => !holds(value[name]))
    if (wrong.length > 0) throw refused(where, `has no valid ${wrong.map(([name]) => name).join(", ")}`)
    return Object.fromEntries(Object.keys(FIELDS).map((name) => [name, value[name]])) as unknown as HealthRecord
}

/** Parses a record a durable adapter stored as JSON; no text reads as undefined, text that is no record is refused. */
export function parseHealthRecord(text: string | null | undefined, key?: string): HealthRecord | undefined {
    if (text === null || text === undefined) return undefined
    let value: unknown
    try {
        value = JSON.parse(text)
    } catch {
        throw refused(key === undefined ? "" : ` at ${key}`, "is not JSON")
    }
    return toHealthRecord(value, key)
}

/** The default store: one process's memory. A restart forgets every blacklist; use a durable store in production. */
export class MemoryStateStore implements StateStore {
    readonly #records = new Map<string, HealthRecord>()
    readonly #leases = new Map<string, number>()

    /** Reads a record. */
    get(key: string): HealthRecord | undefined {
        return this.#records.get(key)
    }

    /** Writes a record. */
    set(key: string, record: HealthRecord): void {
        this.#records.set(key, record)
    }

    /** Removes a record. */
    delete(key: string): void {
        this.#records.delete(key)
    }

    /** Lists the record keys under a prefix. */
    keys(prefix: string): readonly string[] {
        return [...this.#records.keys()].filter((key) => key.startsWith(prefix))
    }

    /** Takes a lease when free or expired. */
    lease(key: string, ttlMs: number): boolean {
        const now = Date.now()
        const held = this.#leases.get(key)
        if (held !== undefined && held > now) return false
        this.#leases.set(key, now + ttlMs)
        return true
    }

    /** Frees a lease. */
    release(key: string): void {
        this.#leases.delete(key)
    }
}
