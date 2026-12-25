import { Logger } from "@nestjs/common"
import type { EventAlerts, ParkedEventAlert } from "../types.ts"

/** The event name of the log line that tells of an event that was set aside. */
export const PARKED_LOG_EVENT = "bus.parked"

/** Whom to tell of an event that was set aside until the app says: the log. The payload stays out of it. */
export class LoggedEventAlerts implements EventAlerts {
    readonly #logger = new Logger("NatsJetStreamTransportAdapter")

    raise({ eventId, topic, consumer, failureClass, reason, correlationId, attempt, resumeCount }: ParkedEventAlert): Promise<void> {
        this.#logger.error(`${PARKED_LOG_EVENT} ${JSON.stringify({ eventId, topic, consumer, failureClass, reason, correlationId, attempt, resumeCount })}`)
        return Promise.resolve()
    }
}
