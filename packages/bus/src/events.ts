import { BUS_ERROR_CODES, BusError } from "./errors.ts"
import type { TypedDomainEvent } from "./types.ts"

const WHITESPACE = /\s/u

/** Specification passed to `defineEvent`. */
export interface EventSpec<TPayload extends object> {
    readonly topic: string
    readonly version: number
    /** The names of the consumers that are owed this event, as they subscribe: each has to handle it, and the relay follows it until it has. */
    readonly consumers: readonly string[]
    readonly parse: (raw: unknown) => TPayload
}

/** Typed event factory and validator returned by `defineEvent`. */
export interface EventDefinition<TPayload extends object> {
    readonly topic: string
    readonly version: number
    readonly consumers: readonly string[]
    create(payload: TPayload, dedupeKey: string): TypedDomainEvent<TPayload>
    parse(raw: unknown): TPayload
}

/** Validates that a topic is non-empty and contains no whitespace. */
export const assertValidTopic = (topic: string): string => {
    const trimmed = topic.trim()
    if (trimmed.length === 0 || WHITESPACE.test(trimmed) || trimmed !== topic) {
        throw new BusError(BUS_ERROR_CODES.InvalidTopic, { params: { topic } })
    }
    return trimmed
}

/** Validates that an event schema version is a positive safe integer. */
export const assertValidVersion = (version: number): number => {
    if (!Number.isSafeInteger(version) || version < 1) {
        throw new BusError(BUS_ERROR_CODES.InvalidVersion, { params: { version } })
    }
    return version
}

/** Validates that an event names at least one consumer and no blank or repeated one. */
export const assertValidConsumers = (topic: string, consumers: readonly string[]): readonly string[] => {
    if (consumers.length === 0 || consumers.some((consumer) => consumer.trim().length === 0) || new Set(consumers).size !== consumers.length) {
        throw new BusError(BUS_ERROR_CODES.NoConsumer, { params: { topic } })
    }
    return consumers
}

/** Validates that a deduplication key is non-empty after trimming. */
export const assertValidDedupeKey = (dedupeKey: string): string => {
    if (dedupeKey.trim().length === 0) {
        throw new BusError(BUS_ERROR_CODES.InvalidDedupeKey)
    }
    return dedupeKey
}

/** Validates that a correlation identifier is non-empty after trimming. */
export const assertValidCorrelationId = (correlationId: string): string => {
    if (correlationId.trim().length === 0) {
        throw new BusError(BUS_ERROR_CODES.InvalidCorrelationId)
    }
    return correlationId
}

/** Defines a versioned, schema-validated domain event contract. */
export const defineEvent = <TPayload extends object>(spec: EventSpec<TPayload>): EventDefinition<TPayload> => {
    const topic = assertValidTopic(spec.topic)
    const version = assertValidVersion(spec.version)
    const consumers = assertValidConsumers(topic, spec.consumers)

    const parse = (raw: unknown): TPayload => {
        try {
            return spec.parse(raw)
        } catch (cause) {
            if (cause instanceof BusError) throw cause
            throw new BusError(BUS_ERROR_CODES.PayloadInvalid, { params: { topic, version }, cause })
        }
    }

    return {
        topic,
        version,
        consumers,
        parse,
        create(payload: TPayload, dedupeKey: string): TypedDomainEvent<TPayload> {
            const validDedupeKey = assertValidDedupeKey(dedupeKey)
            const parsed = parse(payload)
            return {
                topic,
                version,
                consumers,
                payload: parsed,
                dedupeKey: validDedupeKey,
            }
        },
    }
}
