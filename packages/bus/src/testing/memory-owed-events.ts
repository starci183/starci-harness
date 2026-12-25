import type { ClosedEvent, OwedEvent, OwedEvents, OwedHandBack, OwedPark, UntoldEvent } from "../owed-events.ts"
import type { BusConsumerState, DomainEventEnvelope, ParkedEvent } from "../types.ts"

interface MemoryRow {
    readonly envelope: DomainEventEnvelope
    readonly consumer: string
    readonly openedAt: Date
    dueAt: Date
    sends: number
    tries: number
    outages: number
    resumeCount: number
    parked: { readonly by: OwedPark["by"]; readonly failureClass: OwedPark["failureClass"]; readonly reason: string; readonly build: string; readonly at: Date; told: boolean } | null
}

const owedOf = ({ envelope, consumer, sends, tries, outages, resumeCount }: MemoryRow): OwedEvent => ({ envelope, consumer, sends, tries, outages, resumeCount })

/** `OwedEvents` in memory, for unit specs. `verifyOwedEventsContract` holds it to what the functions of the package do in a database. */
export class MemoryOwedEvents implements OwedEvents {
    readonly #rows = new Map<string, MemoryRow>()
    readonly #now: () => Date

    constructor(now: () => Date = () => new Date()) {
        this.#now = now
    }

    verify(): Promise<void> {
        return Promise.resolve()
    }

    open(events: readonly { readonly envelope: DomainEventEnvelope; readonly consumers: readonly string[] }[], dueAt: Date): Promise<void> {
        for (const { envelope, consumers } of events) {
            for (const consumer of consumers) {
                const key = this.#key(envelope.id, consumer)
                if (!this.#rows.has(key)) this.#rows.set(key, { envelope, consumer, openedAt: this.#now(), dueAt, sends: 1, tries: 0, outages: 0, resumeCount: 0, parked: null })
            }
        }
        return Promise.resolve()
    }

    take(heldUntil: Date, limit: number): Promise<readonly OwedEvent[]> {
        return Promise.resolve(this.#due(({ parked }) => parked === null, heldUntil, limit).map(owedOf))
    }

    read(eventId: string, consumer: string): Promise<OwedEvent | null> {
        const row = this.#rows.get(this.#key(eventId, consumer))
        return Promise.resolve(row?.parked === null ? owedOf(row) : null)
    }

    wait({ envelope, consumer, sends, tries, outages }: OwedEvent, dueAt: Date): Promise<void> {
        const row = this.#rows.get(this.#key(envelope.id, consumer))
        if (row?.parked === null) Object.assign(row, { sends, tries, outages, dueAt })
        return Promise.resolve()
    }

    end(eventId: string, consumer: string): Promise<void> {
        this.#rows.delete(this.#key(eventId, consumer))
        return Promise.resolve()
    }

    park(eventId: string, consumer: string, { by, failureClass, reason, build, tries, resumeCount }: OwedPark): Promise<void> {
        const row = this.#rows.get(this.#key(eventId, consumer))
        const unheard = row?.parked?.by === "relay" && row.parked.failureClass === null
        if (row !== undefined && (row.parked === null || (by === "consumer" && unheard))) {
            const now = this.#now()
            Object.assign(row, { tries, resumeCount: Math.max(row.resumeCount, resumeCount), dueAt: now, parked: { by, failureClass, reason, build, at: now, told: by === "consumer" } })
        }
        return Promise.resolve()
    }

    untold(heldUntil: Date, limit: number): Promise<readonly UntoldEvent[]> {
        const known = new Set([...this.#rows.values()].filter(({ parked }) => parked?.by === "relay" && parked.failureClass === null && parked.told).map(({ consumer }) => consumer))
        return Promise.resolve(this.#due(({ parked }) => parked?.told === false, heldUntil, limit).flatMap(({ envelope, consumer, tries, resumeCount, openedAt, parked }) =>
            (parked === null ? [] : [{ envelope, consumer, tries, resumeCount, build: parked.build, failureClass: parked.failureClass, reason: parked.reason, openedAt, known: known.has(consumer) }])))
    }

    told(eventId: string, consumer: string): Promise<void> {
        const parked = this.#rows.get(this.#key(eventId, consumer))?.parked
        if (parked !== null && parked !== undefined) parked.told = true
        return Promise.resolve()
    }

    parked(): Promise<readonly ParkedEvent[]> {
        return Promise.resolve([...this.#rows.values()].flatMap(({ envelope, consumer, resumeCount, parked }) =>
            (parked === null ? [] : [{ eventId: envelope.id, topic: envelope.topic, consumer, failureClass: parked.failureClass, reason: parked.reason, parkedAt: parked.at, parkedBuild: parked.build, resumeCount }])))
    }

    state(): Promise<readonly BusConsumerState[]> {
        const rows = [...this.#rows.values()]
        return Promise.resolve([...new Set(rows.map(({ consumer }) => consumer))].sort().map((consumer) => {
            const own = rows.filter((row) => row.consumer === consumer)
            const parked = own.filter((row) => row.parked !== null).length
            return { consumer, pending: own.length - parked, parked }
        }))
    }

    handBack(which: OwedHandBack): Promise<number> {
        const wanted = ({ envelope, consumer, parked }: MemoryRow): boolean => {
            if (parked === null) return false
            if ("build" in which) return parked.build !== which.build
            return (!("eventId" in which) || envelope.id === which.eventId) && (which.consumer === undefined || consumer === which.consumer)
        }
        const rows = [...this.#rows.values()].filter(wanted)
        for (const row of rows) {
            const asked = "build" in which && row.parked?.by === "consumer"
            Object.assign(row, { parked: null, sends: 0, tries: 0, outages: 0, dueAt: this.#now(), resumeCount: row.resumeCount + (asked ? 0 : 1) })
        }
        return Promise.resolve(rows.length)
    }

    close(consumer?: string): Promise<readonly ClosedEvent[]> {
        const rows = [...this.#rows].filter(([, row]) => consumer === undefined || row.consumer === consumer)
        for (const [key] of rows) this.#rows.delete(key)
        return Promise.resolve(rows.map(([, { envelope: { id, topic, correlationId, occurredAt }, consumer: name }]) => ({ eventId: id, consumer: name, topic, correlationId, occurredAt })))
    }

    #due(wanted: (row: MemoryRow) => boolean, heldUntil: Date, limit: number): readonly MemoryRow[] {
        const now = this.#now().getTime()
        const rows = [...this.#rows.values()].filter((row) => wanted(row) && row.dueAt.getTime() <= now).slice(0, limit)
        for (const row of rows) row.dueAt = heldUntil
        return rows
    }

    #key(eventId: string, consumer: string): string {
        return JSON.stringify([eventId, consumer])
    }
}
