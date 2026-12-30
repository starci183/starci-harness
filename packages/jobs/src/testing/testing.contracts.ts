/** The broker of a test world: where its Redis is and under which keys the queues stand. */
export interface TestBroker {
    /** `redis://host:port[/database]`, with a user and a password before the host where the broker asks for them; `rediss:` for TLS. No path means database 0. */
    readonly redisUrl: string
    /** The key prefix of the queues: every key of them starts with `<prefix>:`. */
    readonly prefix: string
}

/** What a loss names: the prefix of the broker, or the database number of its address. Exactly one of the two. */
export type BrokerLoss = { readonly prefix: string; readonly database?: never } | { readonly database: number; readonly prefix?: never }

/** Which delayed deliveries are due. */
export interface DueDeliveries {
    /** The moment up to which a scheduled tick is due, by its score. */
    readonly upTo: Date
    /** The ids of the other deliveries the caller calls due. */
    readonly due: Iterable<string>
}

/** A delivery put on a queue by hand. */
export interface TestDelivery {
    /** Its id. A queue that already holds the id ignores the delivery. */
    readonly id: string
    /** The name of its job. */
    readonly job: string
    /** How long after `at` it is due; without it the delivery waits at once. */
    readonly delayMs?: number
    /** From when the delay counts; now without it. */
    readonly at?: Date
    /** What it carries; nothing without it. */
    readonly data?: Readonly<Record<string, unknown>>
}

/** A schedule put on a queue by hand, as the package itself writes one. */
export interface TestSchedule {
    /** The id of the schedule. */
    readonly id: string
    /** The name of the job its ticks carry. */
    readonly job: string
    /** The interval between two ticks. */
    readonly everyMs: number
    /** What every tick carries; nothing without it. */
    readonly payload?: Readonly<Record<string, unknown>>
}

/** Where a delivery stands at the broker; `unknown` when it holds none of the id. */
export type DeliveryState = "waiting" | "active" | "completed" | "failed" | "delayed" | "prioritized" | "waiting-children" | "unknown"

/** A delivery the broker holds. */
export interface HeldDelivery {
    /** Its id. */
    readonly id: string
    /** The name of its job. */
    readonly job: string
    /** What it carries, as the broker holds it: what `addDelivery` was given, or the envelope the package itself wrote. */
    readonly data: unknown
}

/** How many deliveries of a queue stand in each state. */
export interface DeliveryCounts {
    readonly waiting: number
    readonly delayed: number
    readonly active: number
    readonly completed: number
    readonly failed: number
}

/** A schedule the broker holds. */
export interface HeldSchedule {
    /** The id of the schedule. */
    readonly id: string
    /** The name of the job its ticks carry. */
    readonly job: string
}

/** A worker the broker sees on a queue. */
export interface ConnectedWorker {
    /** The number of its connection: a new one after a restart. */
    readonly id: string
}
