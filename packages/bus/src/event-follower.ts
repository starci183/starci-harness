import { assertValidConsumers } from "./events.ts"
import { randomUUID } from "node:crypto"
import { eachInOrder } from "@starci/common"
import type { FailureClass } from "@starci/nest-kit"
import { LoggedEventAlerts } from "./adapters/event-alerts.ts"
import { EVENT_LADDER, outagePauseMs, pauseAfter } from "./adapters/redelivery.policy.ts"
import type { EventLadder } from "./adapters/redelivery.policy.ts"
import type { OwedEvent, OwedEvents, UntoldEvent } from "./owed-events.ts"
import type { BusOutboxRow, DeliveryReport, DomainEventEnvelope, EventAlerts, MessageTransportAdapter } from "./types.ts"

/**
 * How long the relay waits for word of a consumer after it sent it an event the first time, the second, and so on, in milliseconds. The first wait is longer than a consumer needs for all
 * its tries, so an event that is merely tried again is not sent twice. After the last wait it is set aside: a consumer that is away gets most of a working day.
 */
export const FOLLOW_WAITS_MS: readonly number[] = [15 * 60_000, 30 * 60_000, 60 * 60_000, 120 * 60_000, 240 * 60_000]

/** How long a relay holds the rows it took, in milliseconds; one that dies leaves them to the next look after it. */
const HOLD_MS = 60_000

/** Options of `EventFollower`. */
export interface EventFollowerOptions {
    readonly alerts?: EventAlerts | undefined
    readonly build?: string | undefined
    /** For a spec; an app keeps `FOLLOW_WAITS_MS`. */
    readonly waitsMs?: readonly number[] | undefined
    /** For a spec; an app keeps `EVENT_LADDER`. */
    readonly ladder?: EventLadder | undefined
    readonly onError?: ((error: unknown) => void) | undefined
    /** For a spec. */
    readonly now?: (() => number) | undefined
}

/** The envelope of an outbox row, as it goes over the transport. */
export const envelopeOf = ({ id, topic, version, payload, dedupeKey, correlationId, occurredAt }: BusOutboxRow): DomainEventEnvelope =>
    ({ id, topic, version, payload, dedupeKey, correlationId, occurredAt })

/**
 * Follows each event until every consumer its contract names has said that it handled it. What stays without a word is sent again to that consumer alone, and set aside in the end. The
 * reports themselves are not followed: one that is lost makes the event come a second time, which the inbox skips, and is made again.
 */
export class EventFollower {
    readonly #owed: OwedEvents
    readonly #transport: MessageTransportAdapter
    readonly #alerts: EventAlerts
    readonly #build: string
    readonly #waitsMs: readonly number[]
    readonly #ladder: EventLadder
    readonly #onError: ((error: unknown) => void) | undefined
    readonly #now: () => number

    constructor(owed: OwedEvents, transport: MessageTransportAdapter, options: EventFollowerOptions = {}) {
        this.#owed = owed
        this.#transport = transport
        this.#alerts = options.alerts ?? new LoggedEventAlerts()
        this.#build = options.build ?? randomUUID()
        this.#waitsMs = options.waitsMs ?? FOLLOW_WAITS_MS
        this.#ladder = options.ladder ?? EVENT_LADDER
        this.#onError = options.onError
        this.#now = options.now ?? Date.now
    }

    /** Listens for the reports and hands back what another build set aside. */
    async start(sender: string): Promise<void> {
        await this.#transport.hearReports(sender, (report) => this.hear(report))
        await this.#owed.handBack({ build: this.#build })
    }

    /** Writes down who is owed what, before it is sent: whatever breaks after this, the event is looked at again. */
    async open(rows: readonly BusOutboxRow[]): Promise<void> {
        const events = rows.map((row) => ({ envelope: envelopeOf(row), consumers: assertValidConsumers(row.topic, row.consumers) }))
        if (events.length > 0) await this.#owed.open(events, this.#in(this.#waitMs(1)))
    }

    /** Takes the word of a consumer. */
    async hear({ eventId, consumer, outcome, failureClass, reason, resumeCount }: DeliveryReport): Promise<void> {
        switch (outcome) {
            case "handled":
            case "dropped":
                await this.#owed.end(eventId, consumer)
                return
            case "parked":
                await this.#owed.park(eventId, consumer, { by: "consumer", failureClass: failureClass ?? "code", reason: reason ?? "", build: this.#build, tries: 0, resumeCount: resumeCount ?? 0 })
                return
            case "failed": {
                const event = await this.#owed.read(eventId, consumer)
                if (event !== null) await this.#fail(event, failureClass ?? "code", reason ?? "")
            }
        }
    }

    /** One look: sends again what is due, and tells of what was set aside. Nothing while the transport is away, which it reports itself. */
    async look(limit: number): Promise<void> {
        if (await this.#isAway()) return
        await this.#repeatDue(limit)
        const untold = await this.#owed.untold(this.#in(HOLD_MS), limit)
        await eachInOrder(untold.filter(({ failureClass }) => failureClass !== null), (event) => this.#tell([event], () => this.#raiseParked(event)))
        const silent = untold.filter(({ failureClass }) => failureClass === null)
        await eachInOrder(new Set(silent.map(({ consumer }) => consumer)), (name) => {
            const events = silent.filter(({ consumer }) => consumer === name)
            return this.#tell(events, () => this.#raiseSilent(events))
        })
    }

    async #isAway(): Promise<boolean> {
        try {
            await this.#transport.probe?.()
            return false
        } catch {
            return true
        }
    }

    /** An event that cannot be sent goes behind the others for a while, and those taken with it are given back for the next look. */
    async #repeatDue(limit: number): Promise<void> {
        const due = await this.#owed.take(this.#in(HOLD_MS), limit)
        const state = { taken: 0 }
        try {
            await eachInOrder(due, async (event) => {
                state.taken += 1
                await this.#repeat(event)
            })
        } catch (error) {
            await eachInOrder(due.slice(state.taken), (event) => this.#owed.wait(event, this.#in(0)))
            throw error
        }
    }

    async #repeat(event: OwedEvent): Promise<void> {
        const { envelope, consumer, resumeCount } = event
        if (event.sends >= this.#waitsMs.length) {
            const reason = `no word of the consumer after the event was sent ${String(event.sends)} times`
            await this.#owed.park(envelope.id, consumer, { by: "relay", failureClass: null, reason, build: this.#build, tries: event.tries, resumeCount })
            return
        }
        const send = event.sends + 1
        // Written before the send, since an in-process consumer has reported when it returns.
        await this.#owed.wait({ ...event, sends: send }, this.#in(this.#waitMs(send)))
        try {
            await this.#transport.sendAgain({ envelope, consumer, send, resumeCount })
        } catch (error) {
            // It was not sent, so it does not count.
            await this.#owed.wait(event, this.#in(HOLD_MS))
            throw error
        }
    }

    /** The failure of a consumer that leaves the pause and the limit to the relay. */
    async #fail(event: OwedEvent, failureClass: FailureClass, reason: string): Promise<void> {
        const heard = { ...event, sends: 0 }
        if (failureClass === "transient") {
            const outages = event.outages + 1
            await this.#owed.wait({ ...heard, outages }, this.#in(outagePauseMs(this.#ladder, outages)))
            return
        }
        const tries = event.tries + 1
        const pause = pauseAfter(this.#ladder, tries)
        if (pause === null) await this.#owed.park(event.envelope.id, event.consumer, { by: "relay", failureClass, reason, build: this.#build, tries, resumeCount: event.resumeCount })
        else await this.#owed.wait({ ...heard, tries, outages: 0 }, this.#in(pause))
    }

    /** Raises an alert and writes that it was raised; until then it stays due and is raised again after a while. */
    async #tell(events: readonly UntoldEvent[], raise: () => Promise<void>): Promise<void> {
        try {
            await raise()
            await eachInOrder(events, ({ envelope, consumer }) => this.#owed.told(envelope.id, consumer))
        } catch (error) {
            this.#onError?.(error)
        }
    }

    async #raiseParked({ envelope, consumer, failureClass, reason, tries, resumeCount, build }: UntoldEvent): Promise<void> {
        await this.#alerts.raise({
            kind: "event-parked",
            eventId: envelope.id,
            topic: envelope.topic,
            consumer,
            failureClass: failureClass ?? "code",
            reason,
            correlationId: envelope.correlationId,
            payload: typeof envelope.payload === "object" && envelope.payload !== null ? envelope.payload : { value: envelope.payload },
            attempt: tries,
            resumeCount,
            build,
            action: "resume",
        })
    }

    async #raiseSilent(events: readonly UntoldEvent[]): Promise<void> {
        const [oldest] = [...events].sort((one, other) => one.openedAt.getTime() - other.openedAt.getTime())
        if (oldest === undefined || events.some(({ known }) => known)) return
        const { envelope, consumer, openedAt } = oldest
        await this.#alerts.raise({
            kind: "consumer-silent",
            consumer,
            events: events.length,
            eventId: envelope.id,
            topic: envelope.topic,
            correlationId: envelope.correlationId,
            since: openedAt,
            action: "resume",
        })
    }

    #waitMs(send: number): number {
        return this.#waitsMs[send - 1] ?? this.#waitsMs.at(-1) ?? HOLD_MS
    }

    #in(ms: number): Date {
        return new Date(this.#now() + ms)
    }
}
