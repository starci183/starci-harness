import type { Job } from "bullmq"
import { QUEUE_ENVELOPE } from "../queue/queue.contracts.ts"
import { onQueue } from "./testing.connection.ts"
import type { ConnectedWorker, DeliveryCounts, DeliveryState, HeldDelivery, HeldSchedule, TestBroker, TestDelivery, TestSchedule } from "./testing.contracts.ts"

/** No worker takes a delivery of the queue until it is resumed. The pause stands in Redis and outlives this call. */
export const pauseQueue = (broker: TestBroker, queue: string): Promise<void> => onQueue(broker, queue, (held) => held.pause())

/** The workers of the queue take deliveries again. */
export const resumeQueue = (broker: TestBroker, queue: string): Promise<void> => onQueue(broker, queue, (held) => held.resume())

/** Puts a delivery on the queue by hand. */
export const addDelivery = (broker: TestBroker, queue: string, { id, job, delayMs, at, data = {} }: TestDelivery): Promise<void> =>
    onQueue(broker, queue, async (held) => {
        await held.add(job, data, { jobId: id, ...(delayMs === undefined ? {} : { delay: delayMs }), ...(at === undefined ? {} : { timestamp: at.getTime() }) })
    })

/** Where the delivery of the id stands. */
export const deliveryState = (broker: TestBroker, queue: string, id: string): Promise<DeliveryState> => onQueue(broker, queue, (held) => held.getJobState(id))

/** The delivery of the id, or null when the queue holds none. */
export const findDelivery = (broker: TestBroker, queue: string, id: string): Promise<HeldDelivery | null> =>
    onQueue(broker, queue, async (held) => {
        const job = (await held.getJob(id)) as Job | undefined
        return job === undefined ? null : { id, job: job.name, data: job.data as unknown }
    })

/** Takes the delivery of the id off the queue; false when it holds none. A delivery a worker holds locked is refused by the broker. */
export const removeDelivery = (broker: TestBroker, queue: string, id: string): Promise<boolean> =>
    onQueue(broker, queue, async (held) => {
        const job = (await held.getJob(id)) as Job | undefined
        await job?.remove()
        return job !== undefined
    })

/** How many deliveries of the queue stand in each state. */
export const deliveryCounts = (broker: TestBroker, queue: string): Promise<DeliveryCounts> =>
    onQueue(broker, queue, async (held) => {
        const { waiting = 0, delayed = 0, active = 0, completed = 0, failed = 0 } = await held.getJobCounts("waiting", "delayed", "active", "completed", "failed")
        return { waiting, delayed, active, completed, failed }
    })

/** The schedules of the queue. */
export const schedulesOf = (broker: TestBroker, queue: string): Promise<readonly HeldSchedule[]> =>
    onQueue(broker, queue, async (held) => (await held.getJobSchedulers()).map(({ key, name }) => ({ id: key, job: name })))

/** Writes a schedule, or writes it anew, with ticks as the package reads them. */
export const setSchedule = (broker: TestBroker, queue: string, { id, job, everyMs, payload = {} }: TestSchedule): Promise<void> =>
    onQueue(broker, queue, async (held) => {
        await held.upsertJobScheduler(id, { every: everyMs }, { name: job, data: { schema: QUEUE_ENVELOPE, kind: "scheduled", job, payload } })
    })

/** Drops the schedule of the id and the tick it has waiting; false when the queue has none. */
export const removeSchedule = (broker: TestBroker, queue: string, id: string): Promise<boolean> => onQueue(broker, queue, (held) => held.removeJobScheduler(id))

/** The workers the broker sees on the queue. */
export const workersOf = (broker: TestBroker, queue: string): Promise<readonly ConnectedWorker[]> =>
    onQueue(broker, queue, async (held) => (await held.getWorkers()).flatMap(({ id }) => (id === undefined ? [] : [{ id }])))

/**
 * Lets the time the broker gives a silent worker pass at once: the lock of every running delivery of the queue ends and the queue is due for its next look for stalled ones, which looks at them.
 * What it then does with a delivery is the broker's own work, with the limit the worker names. Answers how many locks were ended.
 */
export const endDeliveryLocks = (broker: TestBroker, queue: string): Promise<number> =>
    onQueue(broker, queue, async (held, client) => {
        const ids = (await held.getActive()).flatMap(({ id }) => (id === undefined ? [] : [id]))
        if (ids.length === 0) return 0
        const key = `${broker.prefix}:${queue}`
        await client.del(`${key}:stalled-check`, ...ids.map((id) => `${key}:${id}:lock`))
        await client.sadd(`${key}:stalled`, ...ids)
        return ids.length
    })

/** Takes the queue off the broker with everything it holds, its running deliveries and schedules included. Other queues keep theirs. */
export const removeQueue = (broker: TestBroker, queue: string): Promise<void> => onQueue(broker, queue, (held) => held.obliterate({ force: true }))
