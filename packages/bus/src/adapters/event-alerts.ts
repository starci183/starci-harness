import { Logger } from "@nestjs/common"
import type { EventAlert, EventAlerts } from "../types.ts"

/** The event name of the log line that tells of an event that was set aside. */
export const PARKED_LOG_EVENT = "bus.parked"

/** The event name of the log line that tells of a consumer that was never heard. */
export const SILENT_LOG_EVENT = "bus.silent"

/** Whom to tell of an event that was set aside until the app says: the log. The payload stays out of it. */
export class LoggedEventAlerts implements EventAlerts {
    readonly #logger = new Logger("EventBus")

    raise(alert: EventAlert): Promise<void> {
        if (alert.kind === "consumer-silent") {
            const { consumer, events, eventId, topic, correlationId, since } = alert
            this.#logger.error(`${SILENT_LOG_EVENT} ${JSON.stringify({ consumer, events, eventId, topic, correlationId, since })}`)
        } else {
            const { eventId, topic, consumer, failureClass, reason, correlationId, attempt, resumeCount } = alert
            this.#logger.error(`${PARKED_LOG_EVENT} ${JSON.stringify({ eventId, topic, consumer, failureClass, reason, correlationId, attempt, resumeCount })}`)
        }
        return Promise.resolve()
    }
}
