# @starci/jobs

Background jobs of a StarCi NestJS back end, on the app's own Postgres and BullMQ. A job is written in the transaction of the change that needs it, held by one worker at a time, tried again on a ladder, set aside when it cannot go on, and followed until its work is done.

| the package has | the app has |
|---|---|
| the outbox and the relay that follows a job until it is **done**, not only handed over | its jobs: a declaration (`defineJob`) and a processor each |
| the claim, the renewed lease and the fence: a worker that lost its job can no longer write | its tables and functions, as copies of the files in `migrations/` |
| the retries, setting a job aside, handing it back after a new build, by the sweep or by a person | whom to tell when a job is set aside (`FlowAlerts`) |
| the ledger of outside acts, so that a mail is not sent twice because a worker died after sending it | its logger, clock, timer, correlation and metrics, each with a default |
| the order inside a serial key, the limit and the fair turn of a workspace, the prune, the closing after a restore | how long finished jobs are kept |

## Registering

```ts
// the process that runs jobs
JobsModule.register({
    isGlobal: true,
    connection: entityManagerToken("core"), // the token of an EntityManager
    schema: "public",
    redis: { host: "redis", port: 6379, db: 0, password, prefix: "queue" },
    relay: { intervalMs: 200, batch: 50 },
    queues: { concurrency: 5 }, // also `only` or `skip`, lists of queues
    worker: parseJobsConfig(env), // its name, its lease, the build it runs
    host: { logger: LOGGER, clock: CLOCK },
    alerts: OWNER_ALERTS, // left out: a job set aside is a line in the log
})

// every other process: it writes, reads, resumes, prunes and closes, and touches no Redis
JobsModule.register({ isGlobal: true, mode: "client", connection: entityManagerToken("core"), schema: "public" })
```

`JobsPruneModule.register({ stores })` is the prune alone, over several databases.

## A job

```ts
export const RECEIPT_JOB = defineJob<ReceiptPayload>({
    name: "receipt.send",
    queue: "receipt",
    ladder: "background", // 4 starts, 5, 10 and 20 seconds apart; "waited" is 5 starts, minutes apart
    guard: isReceiptPayload,
    onceKey: ({ orderId }) => `receipt:${orderId}`, // the same order is one job
    next: [],
    effects: [{ name: "mail", settle: "person" }],
})

// the producer, inside the transaction of the change; false when the job was there already
await outbox.write(tx, RECEIPT_JOB.queue, payload, { correlationId, job: RECEIPT_JOB.name, dedupeKey: RECEIPT_JOB.onceKey(payload) })

// the processor
@Injectable()
export class ReceiptProcessor extends FencedProcessor {
    readonly queue = RECEIPT_JOB.queue
    readonly job = RECEIPT_JOB.name
    readonly definition = RECEIPT_JOB

    constructor(@InjectJobClaims() private readonly claims: JobClaims, @InjectJobEffects() private readonly effects: Effects, private readonly mail: ReceiptMail) {
        super()
    }

    async process(job: ClaimedJob): Promise<void> {
        const { orderId } = payloadOf(job, RECEIPT_JOB)
        const act = actOf(this.claims, this.effects, job, "send", RECEIPT_JOB, "mail")
        await act("customer", () => this.mail.send(orderId))
        await completedIn(this.claims, job, (tx) => this.mail.recordSent(tx, orderId)) // the last write and "done" are one transaction
    }
}
```

`write` also takes `notBefore`, `serialKey` (its jobs run one after the other, in the order they were written) and `workspaceId` (one busy workspace does not hold up the others).

## What happens when something fails

- **Redis is away or lost its data.** The rows wait in the outbox. A job that was handed over and is not done is handed over again.
- **A worker dies.** Its lease runs out and another worker starts the job again. The row counts the starts, so a job that kills its worker ends set aside instead of coming back for ever.
- **A job runs longer than its lease.** The lease is renewed while it runs. If it is lost all the same, every guarded write of that worker answers `JOBS_FENCED_OUT` and changes nothing.
- **A worker dies between an outside act and its result.** The intent is in the ledger. The effect's `settle` says what comes next: `repeatable` acts again under the same key, `confirm` reads whether it happened (`Effects.once` takes the read), `person` sets the job aside until a person decides. For an act that has neither a key nor a read, no package can tell; `person` says so instead of guessing.
- **A job cannot go on.** It is set aside with the class and the text of its failure, and `FlowAlerts` is told. If the worker dies before that, or the alert fails, the next delivery tells it. A new build takes up what another build set aside, and a sweep every 15 minutes takes up failures that pass, a bounded number of times.
- **The database was restored from a backup.** `JobClosureService.closeSent` ends the rows that were handed over before it and says whose they were; `closeSentInto(process.stdout)` is the same with one line a job, for a command.

## The database

SQL does not travel with a package. Each file in `migrations/` becomes one migration of the app, with `@@schema@@` and `@@appRole@@` filled in and nothing else changed; it needs the function `set_updated_at()` in the same schema. Two functions of the copy are the app's to write, `job_workspace_inert` and `job_belongs`; they start with a body that changes nothing.

At its start the package reads the version of the schema. It does not start on a database that lacks what it needs (`JOBS_CONFIG_SCHEMA_OUTDATED`, with the files to add) or that has moved on without it (`JOBS_CONFIG_SCHEMA_TOO_NEW`). Migrate first, then start the new version.

## Its errors

`JobsError` and `QueueError` carry a code of `JOBS_ERROR_CODES` or `QUEUE_ERROR_CODES`; `JOBS_ERROR_KINDS` and `QUEUE_ERROR_KINDS` map them for the transport of the app, and `JOBS_MESSAGES` has a text for every code in Vietnamese and English for its message catalog.

## What it measures

`host.metrics` takes the token of a `JobsMetrics`. `pickedUp` is the wait of a job before its first start and `backlog` the read of what stands at the broker. Three more are optional: `settled` hears how each start ended (done, retried, parked, or lost to another worker) with its seconds and its cause, never its payload; `running` runs the work of a start, as inside a span of a trace; `state` hands over the read of how the queues and schedules stand in the database. A measure that fails is a line in the log and nothing to the job.

## Proofs

`npm run proof` starts a real Postgres and Redis in Docker and proves the cases above on them, among them a lost broker, a killed worker, a job longer than its lease, two workers at once, a job set aside and run again, and a database without the migration.
