import type { FailureClass } from "@starci/nest-kit"
import { isRecord } from "@starci/common"
import { BUS_ERROR_CODES, BusError } from "./errors.ts"
import type { BusConsumerState, DomainEventEnvelope, ParkedEvent } from "./types.ts"

/** The schema version this package needs: the number of its newest file in `migrations/`. */
export const BUS_SCHEMA_VERSION = 1

/** The migrations of the package, by the version each brings the database to. */
export const BUS_MIGRATIONS: readonly string[] = ["0001_owed_events.sql"]

/** An event and the consumers that are owed it. */
export interface OwedOpening {
    readonly envelope: DomainEventEnvelope
    readonly consumers: readonly string[]
}

/** One event one consumer is owed. */
export interface OwedEvent {
    readonly envelope: DomainEventEnvelope
    readonly consumer: string
    /** How often it was sent since the consumer was last heard. */
    readonly sends: number
    /** The tries and the failures that pass by themselves an in-process consumer reported. */
    readonly tries: number
    readonly outages: number
    readonly resumeCount: number
}

/** How a row was set aside. */
export interface OwedPark {
    readonly by: "consumer" | "relay"
    /** Null when the consumer was never heard. */
    readonly failureClass: FailureClass | null
    readonly reason: string
    readonly build: string
    readonly tries: number
    readonly resumeCount: number
}

/** A row that was set aside and whose alert is still due. */
export interface UntoldEvent {
    readonly envelope: DomainEventEnvelope
    readonly consumer: string
    readonly tries: number
    readonly resumeCount: number
    readonly build: string
    readonly failureClass: FailureClass | null
    readonly reason: string
    readonly openedAt: Date
    /** The silence of its consumer was told of before and lasts. */
    readonly known: boolean
}

/** Which events that were set aside to hand back: all of another build, or what a person names. */
export type OwedHandBack = { readonly build: string } | { readonly eventId: string; readonly consumer?: string | undefined } | { readonly consumer: string }

/** A row that was closed, without its payload. */
export interface ClosedEvent {
    readonly eventId: string
    readonly consumer: string
    readonly topic: string
    readonly correlationId: string
    readonly occurredAt: string
}

/** Which consumer is owed which event, in the database of the outbox. */
export interface OwedEvents {
    /** Refuses a database that lacks a migration of the package, or is too new for it. */
    verify(): Promise<void>
    open(events: readonly OwedOpening[], dueAt: Date): Promise<void>
    /** The rows to look at now, held until `heldUntil`. */
    take(heldUntil: Date, limit: number): Promise<readonly OwedEvent[]>
    read(eventId: string, consumer: string): Promise<OwedEvent | null>
    /** Writes the counts of an open row and when to look at it next. */
    wait(event: OwedEvent, dueAt: Date): Promise<void>
    end(eventId: string, consumer: string): Promise<void>
    /** Sets a row aside; when the relay does it, the same write says that nobody was told yet. */
    park(eventId: string, consumer: string, park: OwedPark): Promise<void>
    untold(heldUntil: Date, limit: number): Promise<readonly UntoldEvent[]>
    told(eventId: string, consumer: string): Promise<void>
    parked(): Promise<readonly ParkedEvent[]>
    /** How many events each consumer is owed, and how many of its events are set aside; a consumer that is owed none is not named. */
    state(): Promise<readonly BusConsumerState[]>
    /** Answers how many rows were handed back. */
    handBack(which: OwedHandBack): Promise<number>
    /** Closes every row, or those of one consumer, and lists them: after a restore from a backup, or when a consumer was given up. */
    close(consumer?: string): Promise<readonly ClosedEvent[]>
}

/** Calls a function of the schema that holds the package's migrations and answers its rows: `select * from <schema>.<name>($1, ...)`. */
export type OwedEventsCall = (name: string, parameters: readonly unknown[]) => Promise<readonly unknown[]>

/** Options of `databaseOwedEvents`. */
export interface DatabaseOwedEventsOptions {
    readonly call: OwedEventsCall
    readonly now?: (() => Date) | undefined
}

/** A row as the functions of the package answer it. */
interface OwedRow {
    readonly event_id: string
    readonly consumer: string
    readonly envelope: DomainEventEnvelope
    readonly opened_at: string | Date
    readonly sends: number
    readonly tries: number
    readonly outages: number
    readonly resume_count: number
    readonly parked_at: string | Date | null
    readonly parked_build: string | null
    readonly failure_class: FailureClass | null
    readonly reason: string | null
    readonly known?: boolean
}

interface StateRow {
    readonly consumer: string
    readonly pending: number
    readonly parked: number
}

interface ClosedRow {
    readonly event_id: string
    readonly consumer: string
    readonly topic: string
    readonly correlation_id: string
    readonly occurred_at: string
}

const owedOf = (row: OwedRow): OwedEvent =>
    ({ envelope: row.envelope, consumer: row.consumer, sends: row.sends, tries: row.tries, outages: row.outages, resumeCount: row.resume_count })

/** Postgres says so of a function or a schema that is not there. */
const MISSING: readonly unknown[] = ["42883", "3F000"]

const isMissing = (error: unknown): boolean => isRecord(error) && (MISSING.includes(error.code) || isMissing(error.cause) || isMissing(error.driverError))

const migrationsAfter = (version: number): string => BUS_MIGRATIONS.slice(version).map((file) => `node_modules/@starci/bus/migrations/${file}`).join(", ")

/** `OwedEvents` over the functions of the package's migrations. */
export const databaseOwedEvents = ({ call, now = () => new Date() }: DatabaseOwedEventsOptions): OwedEvents => {
    const versionIn = async (): Promise<{ readonly version: number; readonly runs_from: number }> => {
        try {
            const [row] = await call("owed_events_schema_version", [])
            return row as { version: number; runs_from: number }
        } catch (error) {
            if (isMissing(error)) return { version: 0, runs_from: 0 }
            throw error
        }
    }
    const count = (rows: readonly unknown[]): number => {
        const [row] = rows
        return isRecord(row) ? Number(Object.values(row)[0]) : Number(row)
    }
    return {
        verify: async () => {
            const { version, runs_from: runsFrom } = await versionIn()
            const params = { found: version, needed: BUS_SCHEMA_VERSION, migration: migrationsAfter(version) }
            if (version < BUS_SCHEMA_VERSION) {
                throw new BusError(BUS_ERROR_CODES.SchemaOutdated, { params, cause: new Error(
                    `@starci/bus needs version ${String(BUS_SCHEMA_VERSION)} of its tables and functions, and the database of the outbox has ${version === 0 ? "none" : `version ${String(version)}`}. ` +
                    `Copy into the migrations of this database, in this order: ${migrationsAfter(version)}. Replace @@schema@@ by its schema and @@appRole@@ by the role the app connects as, migrate, and start again.`) })
            }
            if (BUS_SCHEMA_VERSION < runsFrom) {
                throw new BusError(BUS_ERROR_CODES.SchemaTooNew, { params, cause: new Error(
                    `The database of the outbox is at version ${String(version)} of @starci/bus, which only a package that needs version ${String(runsFrom)} or later runs on. Raise @starci/bus.`) })
            }
        },
        open: async (events, dueAt) => { await call("owed_events_open", [JSON.stringify(events), now(), dueAt]) },
        take: async (heldUntil, limit) => (await call("owed_events_take", [now(), heldUntil, limit])).map((row) => owedOf(row as OwedRow)),
        read: async (eventId, consumer) => {
            const [row] = await call("owed_events_read", [eventId, consumer])
            return row === undefined || (row as OwedRow).parked_at !== null ? null : owedOf(row as OwedRow)
        },
        wait: async ({ envelope, consumer, sends, tries, outages }, dueAt) => { await call("owed_events_wait", [envelope.id, consumer, sends, tries, outages, dueAt]) },
        end: async (eventId, consumer) => { await call("owed_events_end", [eventId, consumer]) },
        park: async (eventId, consumer, { by, failureClass, reason, build, tries, resumeCount }) => {
            await call("owed_events_park", [eventId, consumer, by, failureClass, reason, build, tries, resumeCount, now()])
        },
        untold: async (heldUntil, limit) => (await call("owed_events_untold", [now(), heldUntil, limit])).map((raw) => {
            const row = raw as OwedRow
            return {
                envelope: row.envelope, consumer: row.consumer, tries: row.tries, resumeCount: row.resume_count, build: row.parked_build ?? "", failureClass: row.failure_class,
                reason: row.reason ?? "", openedAt: new Date(row.opened_at), known: row.known === true,
            }
        }),
        told: async (eventId, consumer) => { await call("owed_events_told", [eventId, consumer, now()]) },
        parked: async () => (await call("owed_events_parked", [])).map((raw) => {
            const row = raw as OwedRow
            return {
                eventId: row.event_id, topic: row.envelope.topic, consumer: row.consumer, failureClass: row.failure_class, reason: row.reason ?? "", parkedAt: new Date(row.parked_at ?? 0),
                parkedBuild: row.parked_build ?? "", resumeCount: row.resume_count,
            }
        }),
        state: async () => (await call("owed_events_state", [])).map((raw) => {
            const { consumer, pending, parked } = raw as StateRow
            return { consumer, pending, parked }
        }),
        handBack: async (which) => count(await call("owed_events_hand_back", [
            "build" in which ? which.build : null, "eventId" in which ? which.eventId : null, "consumer" in which ? (which.consumer ?? null) : null, now(),
        ])),
        close: async (consumer) => (await call("owed_events_close", [consumer ?? null])).map((raw) => {
            const row = raw as ClosedRow
            return { eventId: row.event_id, consumer: row.consumer, topic: row.topic, correlationId: row.correlation_id, occurredAt: row.occurred_at }
        }),
    }
}
