import { DomainError } from "@starci/common"
import type { ErrorKind, ErrorParams } from "@starci/common"

/** Machine error codes emitted by `@starci/bus`. */
export const BUS_ERROR_CODES = {
    /** Event topic is empty or contains whitespace. */
    InvalidTopic: "BUS_INVALID_TOPIC",
    /** Event schema version is not a positive safe integer. */
    InvalidVersion: "BUS_INVALID_VERSION",
    /** Event deduplication key is empty or blank. */
    InvalidDedupeKey: "BUS_INVALID_DEDUPE_KEY",
    /** Correlation identifier is empty or blank. */
    InvalidCorrelationId: "BUS_INVALID_CORRELATION_ID",
    /** Event contract names no consumer, or a blank one. */
    NoConsumer: "BUS_NO_CONSUMER",
    /** Event payload failed schema parsing. */
    PayloadInvalid: "BUS_PAYLOAD_INVALID",
    /** Module or relay configuration is invalid. */
    ConfigInvalid: "BUS_CONFIG_INVALID",
    /** Transport operation requires an active connection. */
    TransportNotConnected: "BUS_TRANSPORT_NOT_CONNECTED",
    /** Transport failed to publish one or more envelopes. */
    TransportPublishFailed: "BUS_TRANSPORT_PUBLISH_FAILED",
    /** Transport failed to subscribe a consumer. */
    TransportSubscribeFailed: "BUS_TRANSPORT_SUBSCRIBE_FAILED",
    /** Transport lost its connection or a consumer for good; nothing more is delivered in this process. */
    TransportClosed: "BUS_TRANSPORT_CLOSED",
    /** Store operation failed. */
    StoreFailed: "BUS_STORE_FAILED",
    /** The database lacks a migration of this package. */
    SchemaOutdated: "BUS_CONFIG_SCHEMA_OUTDATED",
    /** The database is at a version this package can no longer run on. */
    SchemaTooNew: "BUS_CONFIG_SCHEMA_TOO_NEW",
    /** Operation requires an active database transaction. */
    TransactionRequired: "BUS_TRANSACTION_REQUIRED",
} as const

/** Union of all `@starci/bus` error codes. */
export type BusErrorCode = (typeof BUS_ERROR_CODES)[keyof typeof BUS_ERROR_CODES]

/** Transport error kinds mapped from `BusErrorCode`. */
export type BusErrorKind = Extract<ErrorKind, "invalid" | "unavailable">

/** Mapping from each `BusErrorCode` to its `BusErrorKind`. */
export const BUS_ERROR_KINDS: Readonly<Record<BusErrorCode, BusErrorKind>> = {
    BUS_INVALID_TOPIC: "invalid",
    BUS_INVALID_VERSION: "invalid",
    BUS_INVALID_DEDUPE_KEY: "invalid",
    BUS_INVALID_CORRELATION_ID: "invalid",
    BUS_NO_CONSUMER: "invalid",
    BUS_PAYLOAD_INVALID: "invalid",
    BUS_CONFIG_INVALID: "invalid",
    BUS_TRANSPORT_NOT_CONNECTED: "unavailable",
    BUS_TRANSPORT_PUBLISH_FAILED: "unavailable",
    BUS_TRANSPORT_SUBSCRIBE_FAILED: "unavailable",
    BUS_TRANSPORT_CLOSED: "unavailable",
    BUS_STORE_FAILED: "unavailable",
    BUS_CONFIG_SCHEMA_OUTDATED: "invalid",
    BUS_CONFIG_SCHEMA_TOO_NEW: "invalid",
    BUS_TRANSACTION_REQUIRED: "invalid",
}

/** Options accepted by the `BusError` constructor. */
export interface BusErrorOptions {
    readonly params?: ErrorParams | undefined
    readonly cause?: unknown
    readonly publishedIds?: readonly string[] | undefined
}

/** Coded error raised by `@starci/bus` operations. */
export class BusError extends DomainError<BusErrorCode> {
    /** Error classification used by transport layers. */
    readonly kind: BusErrorKind
    /** Envelope ids confirmed durable by the transport before a batch failure occurred. */
    readonly publishedIds: readonly string[]

    constructor(code: BusErrorCode, options: BusErrorOptions = {}) {
        super({
            code,
            ...(options.params === undefined ? {} : { params: options.params }),
            ...(options.cause === undefined ? {} : { cause: options.cause }),
        })
        this.kind = BUS_ERROR_KINDS[code]
        this.publishedIds = options.publishedIds === undefined ? [] : [...options.publishedIds]
    }
}
