import type { EntityManager } from "typeorm"
import { functionName } from "../database.ts"
import type { JobsClock, JobsQueueState, JobsScheduleState, JobsState } from "../host.ts"
import type { QueueSchedulerDefinition } from "./queue.contracts.ts"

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

const keyOf = (queue: string, job: string): string => JSON.stringify([queue, job])

/** Reads how the jobs stand, for whoever watches them. It changes nothing, and each read goes by an index of the open, the parked or the finished rows. */
export class QueueStateReader {
    readonly #manager: EntityManager
    readonly #schema: string
    readonly #clock: JobsClock

    constructor(manager: EntityManager, schema: string, clock: JobsClock) {
        this.#manager = manager
        this.#schema = schema
        this.#clock = clock
    }

    /** Reads the queues and the schedules named. A queue without open jobs answers zeros: a number that is not there would look like a read that failed. */
    async read(queues: readonly string[], schedulers: readonly QueueSchedulerDefinition[]): Promise<JobsState> {
        const now = this.#clock.now()
        const [open, parked, done] = await Promise.all([this.#open(queues, now), this.#parked(queues), schedulers.length === 0 ? [] : this.#done(queues)])
        const secondsSince = (since: Date | null | undefined): number | undefined => (since === null || since === undefined ? undefined : Math.max(0, now.getTime() - since.getTime()) / 1000)
        const openOf = new Map(open.map((row) => [row.queue, row]))
        const parkedOf = new Map(parked.map((row) => [row.queue, Number(row.parked)]))
        const doneOf = new Map(done.map((row) => [keyOf(row.queue, row.job), row.done_at]))
        return {
            queues: queues.map((queue): JobsQueueState => {
                const row = openOf.get(queue)
                const outboxOldestSeconds = secondsSince(row?.pending_since)
                const oldestWaitingSeconds = secondsSince(row?.waiting_since)
                return {
                    queue,
                    parked: parkedOf.get(queue) ?? 0,
                    outboxPending: Number(row?.pending ?? 0),
                    ...(outboxOldestSeconds === undefined ? {} : { outboxOldestSeconds }),
                    ...(oldestWaitingSeconds === undefined ? {} : { oldestWaitingSeconds }),
                }
            }),
            schedules: schedulers.map((scheduler): JobsScheduleState => {
                const lastSuccessAt = doneOf.get(keyOf(scheduler.queue, scheduler.job ?? scheduler.queue))
                return { schedule: scheduler.id, ...(lastSuccessAt === undefined ? {} : { lastSuccessAt }), ...("everyMs" in scheduler ? { everySeconds: scheduler.everyMs / 1000 } : {}) }
            }),
        }
    }

    /**
     * A row is open until its job is over. One without a job was never started, wherever it is on its way. The oldest that was not handed over counts only while it could be: one that
     * waits for its serial key is no fault of the relay. The jobs of a workspace that is switched off wait on purpose and are left out.
     */
    async #open(queues: readonly string[], now: Date): Promise<readonly OpenRow[]> {
        const queue = functionName(this.#schema, "queue")
        return this.#manager.query<OpenRow[]>(
            `with off as (
                select w.workspace_id from (select distinct workspace_id from ${queue} where ended_at is null and workspace_id is not null) w
                where ${functionName(this.#schema, "job_workspace_inert")}(w.workspace_id)
            ), out_now as (
                select distinct queue, serial_key from ${queue} where ended_at is null and sent_at is not null and serial_key is not null
            )
            select q.queue,
                count(*) filter (where q.sent_at is null) as pending,
                min(greatest(q.created_at, q.not_before)) filter (where q.sent_at is null and o.serial_key is null) as pending_since,
                min(greatest(q.created_at, q.not_before)) filter (where j.id is null) as waiting_since
            from ${queue} q
            left join ${functionName(this.#schema, "jobs")} j on j.job_key = q.id::text
            left join out_now o on q.sent_at is null and o.queue = q.queue and o.serial_key = q.serial_key
            where q.ended_at is null and q.not_before <= $2 and q.queue = any($1) and not exists (select 1 from off where off.workspace_id = q.workspace_id)
            group by q.queue`,
            [queues, now],
        )
    }

    async #parked(queues: readonly string[]): Promise<readonly ParkedRow[]> {
        return this.#manager.query<ParkedRow[]>(`select kind as queue, count(*) as parked from ${functionName(this.#schema, "jobs")} where status = 'failed_awaiting_fix' and kind = any($1) group by kind`, [queues])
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
