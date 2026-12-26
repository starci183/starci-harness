import type { EntityManager } from "typeorm"
import { functionName } from "../database.ts"
import type { JobsHost, JobsQueueState, JobsScheduleState, JobsState } from "../host.ts"
import type { QueueSchedulerDefinition } from "./queue.contracts.ts"
import { isQueueName, UNWORKED_QUEUES, WORKED_WITHIN_MS } from "./queue.policy.ts"
import type { QueueTransport } from "./queue.transport.ts"

/** How many of the newest finished jobs are looked through for the last tick of a schedule. A schedule older than those is not known, which is what an alarm has to hear. */
const NEWEST_DONE = 20_000

interface OpenRow {
    readonly queue: string
    readonly pending: string
    readonly pending_since: Date | null
    readonly waiting_since: Date | null
}

interface ParkedRow {
    readonly queue: string
    readonly parked: string
}

interface DoneRow {
    readonly queue: string
    readonly job: string
    readonly done_at: Date
}

/** What the rows of one queue add up to. */
interface Standing {
    readonly parked: number
    readonly pending: number
    readonly pendingSince: Date | null
    readonly waitingSince: Date | null
}

const NOTHING: Standing = { parked: 0, pending: 0, pendingSince: null, waitingSince: null }

const earlier = (one: Date | null, other: Date | null): Date | null => (one === null || (other !== null && other < one) ? other : one)

const together = (one: Standing, other: Standing): Standing => ({
    parked: one.parked + other.parked,
    pending: one.pending + other.pending,
    pendingSince: earlier(one.pendingSince, other.pendingSince),
    waitingSince: earlier(one.waitingSince, other.waitingSince),
})

const standings = (open: readonly OpenRow[], parked: readonly ParkedRow[]): ReadonlyMap<string, Standing> => {
    const byQueue = new Map(open.map((row): [string, Standing] => [row.queue, { parked: 0, pending: Number(row.pending), pendingSince: row.pending_since, waitingSince: row.waiting_since }]))
    for (const row of parked) byQueue.set(row.queue, { ...(byQueue.get(row.queue) ?? NOTHING), parked: Number(row.parked) })
    return byQueue
}

const keyOf = (queue: string, job: string): string => JSON.stringify([queue, job])

/** Reads how the jobs stand, for whoever watches them. It changes nothing, and each read goes by an index of the open, the parked or the finished rows. */
export class QueueStateReader {
    readonly #manager: EntityManager
    readonly #schema: string
    readonly #host: Pick<JobsHost, "clock" | "timer">
    readonly #broker: Pick<QueueTransport, "isWorked">

    constructor(manager: EntityManager, schema: string, host: Pick<JobsHost, "clock" | "timer">, broker: Pick<QueueTransport, "isWorked">) {
        this.#manager = manager
        this.#schema = schema
        this.#host = host
        this.#broker = broker
    }

    /**
     * Reads the queues and the schedules named. A queue without open jobs answers zeros: a number that is not there would look like a read that failed. After them stands `UNWORKED_QUEUES`, the rows of
     * every queue no process works: a job nobody will run is in no other number. A queue another process works is left to that process.
     */
    async read(queues: readonly string[], schedulers: readonly QueueSchedulerDefinition[]): Promise<JobsState> {
        const now = this.#host.clock.now()
        const [open, parked, done] = await Promise.all([this.#open(now), this.#parked(), schedulers.length === 0 ? [] : this.#done(queues)])
        const byQueue = standings(open, parked)
        const nobodys = await this.#unworked([...byQueue.keys()].filter((queue) => !queues.includes(queue)))
        const secondsSince = (since: Date | null): number | undefined => (since === null ? undefined : Math.max(0, now.getTime() - since.getTime()) / 1000)
        const stateOf = (queue: string, standing: Standing): JobsQueueState => {
            const outboxOldestSeconds = secondsSince(standing.pendingSince)
            const oldestWaitingSeconds = secondsSince(standing.waitingSince)
            return {
                queue,
                parked: standing.parked,
                outboxPending: standing.pending,
                ...(outboxOldestSeconds === undefined ? {} : { outboxOldestSeconds }),
                ...(oldestWaitingSeconds === undefined ? {} : { oldestWaitingSeconds }),
            }
        }
        const of = (queue: string): Standing => byQueue.get(queue) ?? NOTHING
        const doneOf = new Map(done.map((row) => [keyOf(row.queue, row.job), row.done_at]))
        return {
            queues: [...queues.map((queue) => stateOf(queue, of(queue))), ...(nobodys === undefined ? [] : [stateOf(UNWORKED_QUEUES, nobodys.map(of).reduce(together, NOTHING))])],
            schedules: schedulers.map((scheduler): JobsScheduleState => {
                const lastSuccessAt = doneOf.get(keyOf(scheduler.queue, scheduler.job ?? scheduler.queue))
                return { schedule: scheduler.id, ...(lastSuccessAt === undefined ? {} : { lastSuccessAt }), ...("everyMs" in scheduler ? { everySeconds: scheduler.everyMs / 1000 } : {}) }
            }),
        }
    }

    /** Those of the queues that no process works, as the broker says; undefined when it does not say so, or not in time, for the numbers of the own queues do not wait for it. */
    async #unworked(queues: readonly string[]): Promise<readonly string[] | undefined> {
        if (queues.length === 0) return []
        const asked = Promise.all(queues.map(async (queue) => ({ queue, worked: isQueueName(queue) ? await this.#broker.isWorked(queue) : false })))
        let cancel = (): void => undefined
        const late = new Promise<undefined>((resolve) => { cancel = this.#host.timer.schedule(() => { resolve(undefined) }, WORKED_WITHIN_MS) })
        try {
            const answers = await Promise.race([asked, late])
            // one that is not told would make the sum too low, and a zero would say that all is well
            if (answers === undefined || answers.some(({ worked }) => worked === undefined)) return undefined
            return answers.filter(({ worked }) => worked === false).map(({ queue }) => queue)
        } catch {
            return undefined
        } finally {
            cancel()
        }
    }

    /**
     * A row is open until its job is over. One without a job was never started, wherever it is on its way. The oldest that was not handed over counts only while it could be: one that
     * waits for its serial key is no fault of the relay. The jobs of a workspace that is switched off wait on purpose and are left out. The open rows are read in two halves, for each has an index.
     */
    async #open(now: Date): Promise<readonly OpenRow[]> {
        const queue = functionName(this.#schema, "queue")
        return this.#manager.query<OpenRow[]>(
            `with open as (
                select id, queue, serial_key, workspace_id, created_at, not_before, sent_at from ${queue} where sent_at is null and ended_at is null
                union all
                select id, queue, serial_key, workspace_id, created_at, not_before, sent_at from ${queue} where sent_at is not null and ended_at is null
            ), off as (
                select w.workspace_id from (select distinct workspace_id from open where workspace_id is not null) w
                where ${functionName(this.#schema, "job_workspace_inert")}(w.workspace_id)
            ), out_now as (
                select distinct queue, serial_key from open where sent_at is not null and serial_key is not null
            )
            select q.queue,
                count(*) filter (where q.sent_at is null) as pending,
                min(greatest(q.created_at, q.not_before)) filter (where q.sent_at is null and o.serial_key is null) as pending_since,
                min(greatest(q.created_at, q.not_before)) filter (where j.id is null) as waiting_since
            from open q
            left join ${functionName(this.#schema, "jobs")} j on j.job_key = q.id::text
            left join out_now o on q.sent_at is null and o.queue = q.queue and o.serial_key = q.serial_key
            where q.not_before <= $1 and not exists (select 1 from off where off.workspace_id = q.workspace_id)
            group by q.queue`,
            [now],
        )
    }

    async #parked(): Promise<readonly ParkedRow[]> {
        return this.#manager.query<ParkedRow[]>(`select kind as queue, count(*) as parked from ${functionName(this.#schema, "jobs")} where status = 'failed_awaiting_fix' group by kind`)
    }

    async #done(queues: readonly string[]): Promise<readonly DoneRow[]> {
        return this.#manager.query<DoneRow[]>(
            `select kind as queue, job, max(finished_at) as done_at
            from (select kind, job, finished_at from ${functionName(this.#schema, "jobs")} where status = 'done' order by finished_at desc limit ${String(NEWEST_DONE)}) newest
            where kind = any($1)
            group by kind, job`,
            [queues],
        )
    }
}
