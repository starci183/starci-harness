# @starci/jobs

Background jobs of a StarCi NestJS back end, on the app's own Postgres and BullMQ. A job is written in the transaction of the change that needs it, held by one worker at a time, tried again on a ladder, set aside when it cannot go on, and followed until its work is done.

| the package has | the app has |
|---|---|
| the outbox and the relay that follows a job until it is **done**, not only handed over | its jobs: a declaration (`defineJob`) and a processor each |
| the claim, the renewed lease and the fence: a worker that lost its job can no longer write | its tables and functions, as copies of the files in `migrations/` |
| the retries, setting a job aside, handing it back after a new build, by the sweep or by a person | whom to tell when a job is set aside, is given up or runs very long (`FlowAlerts`) |
| the ledger of outside acts, so that a mail is not sent twice because a worker died after sending it | its logger, clock, timer, correlation and metrics, each with a default |
| where each job stands, read and pushed to who may see it | the hub that carries it between its processes, and who may see what |
| the order inside a serial key, the limit and the fair turn of a workspace, the prune, the closing after a restore | how long finished jobs are kept |

## Registering

```ts
// the process that runs jobs
JobsModule.register({
    isGlobal: true,
    connection: entityManagerToken("core"), // the token of an EntityManager
    schema: "public",
    redis: { host: "redis", port: 6379, db: 0, password, prefix: "queue" },
    relay: { intervalMs: 200, batch: 200 }, // how long an empty outbox is left alone, and how many rows one look hands over
    queues: { concurrency: 5 }, // also `only` or `skip`, lists of queues; the sweep of parked jobs is worked by every process
    worker: parseJobsConfig(env), // its name, its lease, the build it runs
    host: { logger: LOGGER, clock: CLOCK },
    alerts: OWNER_ALERTS, // left out: a job set aside is a line in the log
})

// every other process: it writes, reads, resumes, prunes and closes, and touches no Redis
JobsModule.register({ isGlobal: true, mode: "client", connection: entityManagerToken("core"), schema: "public" })
// the one that closes jobs after a restore also names `closedJobs: STAFF_ITEMS`, how the staff hear of them
```

The one command that prunes an app with jobs in several databases names the further ones in its client: `alsoPrunes: [{ connection, schema }]`. There is one door to the prune in a process, and it covers them all.

Every key in Redis starts with the prefix, the name of the database and the schema, so registrations over several databases may share a Redis and a prefix. Only two servers whose databases have the same name and schema need a prefix each.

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
        await act("customer", () => outsideWork(() => this.mail.send(orderId))) // without it the act does not compile; see "An act failed before it was made"
        await completedIn(this.claims, job, (tx) => this.mail.recordSent(tx, orderId)) // the last write and "done" are one transaction
    }
}
```

`write` also takes `notBefore`, `serialKey` (its jobs run one after the other, in the order they were written) and `workspaceId` (one busy workspace does not hold up the others: of one queue it has about 200 jobs at the broker, the rest waits in the outbox until these end). The order of a serial key is strict: a job of it with a later `notBefore` holds back those written after it.

## Following a job

A screen can show where a job stands without asking again and again. The declaration says who may follow it, from the ids of its payload:

```ts
export const RECEIPT_JOB = defineJob<ReceiptPayload>({
    // ...
    // the owner of the job, and the first job of its chain; two texts of 1 to 200 characters
    progress: { topic: ({ workspaceId, orderId }) => ({ principalId: workspaceId, root: orderId }) },
})
```

Nothing changes for the producer: the outbox finds the declaration by the queue and the name. A process that writes a job without having loaded its declaration writes a job nobody can follow until a worker has claimed it. Two declarations of one job must share the same `progress`, or the process does not start (`JOBS_DECLARATION_DUPLICATE`). A job without `progress` sends nothing and is followed by nobody.

Two ports, both tokens at `JobsModule.register`, in both modes:

| option | what the app gives | without it |
|---|---|---|
| `hub` (`JobFrameHub`) | `publish(topic, frame)` and `subscribe(topic)`: what already carries its live pages between its processes. Name it in every process that writes, runs or follows jobs | who follows reads every 15 seconds |
| `followAccess` (`JobFollowAccess`) | `mayFollow({ caller, principalId, roots })`: whether this caller may see these chains | nobody may follow, and the log says why |

The door is one call, and a guard that refuses before the stream begins:

```ts
@Sse("stream")
stream(@Principal() caller: Caller, @Query() { roots }: FollowQuery): Promise<Observable<JobFollowMessage>> {
    return this.follow.follow({ caller, principalId: caller.workspaceId, roots }) // follow: JobFollow, by the app's own injector of JOB_FOLLOW
}
// in the guard of this door: await this.follow.assertMayFollow({ caller, principalId, roots })
```

The `platform/jobs/index.ts` that `starci app add job` writes does not pass the follow names on: add those your door imports, when you write it. `follow` refuses by itself too. The guard is there for the answer: behind an interceptor Nest has sent its 200 before the promise is refused, and the client would come back for ever instead of getting its 403. Both refuse with `JOBS_FOLLOW_REFUSED` (403) or `JOBS_FOLLOW_INVALID` (400); an app that has not given `JOBS_ERROR_KINDS` and `QUEUE_ERROR_KINDS` to its errors module answers 500 instead.

The client gets `snapshot` first (`{ jobs, cut }`), then `job` for each change, and `beat` when a read found none. A frame holds ids, keys, numbers and times, never a payload or the text of an error: `{ id, jobId, root, queue, job, state, rev, resumeCount, progress, nextTryAt }`. It replaces what the client has of that job.

- **A list page reads its states and follows only what is still open on the screen.** One stream takes 1 to 20 chains; more is refused by name, never cut. A whole workspace cannot be followed. `JobStates.byRoots(principalId, roots)` answers the same frames once.
- **Access that ends closes the stream at the next read, at most 15 seconds later.** The same read makes good every frame that was lost, so a hub that is away costs a screen up to 15 seconds and a job nothing: a frame goes out after the commit, and no job waits for it, fails with it or runs again because of it.
- **While the hub is slower than the jobs, only the newest state of a job goes out.** A `running` between two others may not be seen; the last state (`done`, `parked`, `closed`) goes first and is sent until the hub takes it.
- A chain of more than 500 jobs is `cut`: those that are not over come first, then the newest.
- A job that was handed back is `queued` until a worker has it again. The gauge `starci_jobs_parked` still counts it until then.
- A retry says when it is due in `nextTryAt`; the time may have passed.

## What happens when something fails

- **Much work is finished.** Redis keeps the finished deliveries of a queue for an hour and at most 1000 of them, the failed ones for a day and at most 200. So what finished work takes has an upper end, and you have to reckon it, for a full Redis takes no job at all: the number of queues, times the count, times the size of a payload. 1000 finished jobs take about 2.6 MB when the payload is a few ids and about 11 MB when it is 8 KB; 200 failed ones 1.4 and 3.2 MB. Give a queue with large payloads a lower `completedCount` in `retention`, or put an id in the payload and the rest in the database. `completedCount` and `failedCount` are 1 or more. What came of a job is read in the database, which keeps it for days.
- **Redis is away or lost its data.** The rows wait in the outbox. A job that was handed over and is not done is handed over again. No question to Redis is waited for longer than 8 seconds, so a process starts and stops without it, and none holds a transaction open meanwhile. A stop takes up to 20 seconds then, so give the process a grace period of 30: `docker stop` kills after 10. After the close no connection is left that would keep the process alive, so a command of a cli ends by itself.
- **The database lost its last commits, Redis did not.** Whether a job is over is read in the database only. A job Redis calls finished and the database calls open runs again.
- **A worker dies.** Its lease runs out and another worker starts the job again. The row counts the starts, so a job that kills its worker ends set aside instead of coming back for ever.
- **A job runs longer than its lease.** The lease is renewed while it runs. If it is lost all the same, every guarded write of that worker answers `JOBS_FENCED_OUT` and changes nothing. A `withFence` inside the fence of the same job is a savepoint of the open transaction: call several of them one after the other, never side by side.
- **A job never ends.** Its lease is renewed for as long as it runs. After twenty leases (twenty minutes with the usual one) `FlowAlerts` is told `flow-long`, once in the life of the job, and `jobs.still-running` is an error in the log then and after as many more: how long is too long only the app knows.
- **A worker dies between an outside act and its result.** The intent is in the ledger. The effect's `settle` says what comes next: `repeatable` acts again under the same key, `confirm` reads whether it happened (`Effects.once` takes the read), `person` sets the job aside until a person decides. For an act that has neither a key nor a read, no package can tell; `person` says so instead of guessing.
- **The answer of an outside act is lost.** A timeout or a broken connection does not say whether the request was taken, so the intent stays and is settled the same way. The same holds when the other side answered and only the result could not be written: a `person` act then throws `JOBS_EFFECT_OUTCOME_UNKNOWN` with the error of the database as its cause.
- **An act failed before it was made.** Its intent is taken back, and the ladder may act again, only when the error SAYS so: `notMade: true` on it or on one of its causes, the outermost word first (`ActFailure`). What an error shows by itself never counts, for it does not say whose it is: the database of the app that refuses a connection after the payment reads like a provider that is away. A `confirm` act is looked up in any case. An act must answer what `outsideCall` or `outsideWork` gave (an `OutsideAnswer`, whose `value` the act may read), so one that leaves both out does not compile; only an effect whose type says `settle: "confirm"` may answer as it is, for its read tells. The types cannot see what else stands inside: keep a write of the app out of it. Four helpers say the word:
  - `outsideCall(() => fetch(url, { method: "POST", redirect: "error" }))` round the ONE request and nothing else. A connection that was never opened and a refusal (4xx but 408, 409 and 425, or a mail server's) are `true`, everything else is `false`. `fetch` does not throw on a status: throw an error with that `status` inside. The client must neither try again nor follow a redirect by itself, for its last error says nothing of its first request.
  - `outsideWork(() => mailer.send(order))` round an operation of the app that makes the request in one of its layers and does work of its own beside it, such as a line in its database. What its error shows is never read, only a word: the layer that makes the request puts it in `outsideCall`, and that word comes up with the error. Without one the act was perhaps made. When in doubt, take this one.
  - `beforeActing(() => read())` round what the act needs before the request; better still, do it before the act.
  - `throw notMade(error)` where the integration knows more than the status, such as a 503 that the provider's own page calls a refusal. That word counts inside `outsideCall` too.
  - Without a word a failed `person` act goes to a person, even when the provider was only away for a moment. A `person` act is ONE outside call: one that must do more says `notMade: false` once something has left. A `repeatable` act may have several requests inside one `outsideCall`, for it is made again after a failure in any case; each of them must bear being made twice.
- **A job never ends, and its process closes.** The process waits a few seconds for its jobs and then lets go of them: the `signal` that `process(job, signal)` gets fires, the claim is no longer renewed, and the process ends. Once the claim has run out another worker starts the job, whether the handler returned after the signal or threw: nobody can tell a job that ended from one that stopped halfway. A deploy costs the job no try: a start that a stop has let go of is given back, unless the database is away in that moment. A killed process gives nothing back, and neither does a stop once a job was claimed twenty times, so a job that itself makes its process stop ends set aside. From the first moment of a stop nothing is set aside, for what fails then may have been cut off by it. A handler that wakes up late can no longer write a step, end the job or set it aside; what it does outside the package in that moment, such as a send, is held only by the key of its act (`actOf`), so give the `signal` to what takes long.
- **A provider is away for a moment.** A connection that is refused, breaks or takes too long, of `fetch` as well, is tried again by the ladder of the job; any other failure sets it aside at once. An error of your own is a defect of the data unless it says `failureClass: "transient"`.
- **A job cannot go on.** It is set aside with the class and the text of its failure, and `FlowAlerts` is told. If the worker dies before that, or the alert fails, the next delivery tells it. A new build takes up what another build set aside, and a sweep every 15 minutes takes up failures that pass, three times at most. The alert says whether that will happen (`triedAgain`), and when the last of these tries has failed too, a second one, `flow-given-up`, says that nothing tries the job any more. `FlowAlerts.raise` may be called twice for one alert: `kind`, `jobId` and `resumeCount` name it, for `flow-long` `kind` and `jobId`.
- **Nobody works a queue.** While its jobs wait, `queue.follow.no-worker` is an error in the log.
- **Two builds run side by side.** A job without a processor, and the tick of a schedule this process did not register, wait up to 15 minutes for a process that has it; for a tick they count from when this process first saw it, however long it was due. After that the job is set aside; one that is resumed has the 15 minutes again. The schedule is removed from Redis, for the app no longer has it.
- **The database was restored from a backup.** Nothing runs a second time by itself. A job that was handed over before the backup may have run since, so the step after a restore, `JobClosureService.closeSent(report)`, closes it, and what it stood for never happens unless a person sees to it. **The app must turn each closed job into something its staff see**; the package cannot, for it does not know who they are. The report gets, before the commit, each job with its `queue`, `job`, `workspaceId`, `createdAt`, `dedupeKey` and, in `belongs`, the ids of its payload and what your function `job_belongs` adds. Write the item for staff with the `tx` the report gets: then no job is closed without its item. An id alone says nothing to a person, so `job_belongs` answers whose the job is, such as the conversation of an event, for every job whose payload does not name it. `JobStates.byJobId(id)` has the whole payload. For a command there is `closeSentInto(process.stdout)`, which writes a line for each as well: name `closedJobs` at `JobsModule.register`, the token of your `ClosedJobItems`, whose `write(jobs, tx)` tells the staff. While you have not, it closes nothing and fails with `JOBS_CONFIG_CLOSED_JOBS`; try it once before you need it. A person who names a closed job for a resume, by its `id`, has it run again.

## The database

SQL does not travel with a package. Each file in `migrations/` becomes one migration of the app, with `@@schema@@` and `@@appRole@@` filled in and nothing else changed; it needs no function of the app. Two functions of the copy are the app's to write, `job_workspace_inert` and `job_belongs`; they start with a body that changes nothing.

**A database that already has functions of these names**, from a copy the app made before it had the package: `create or replace` is not enough, and the migration that adopts the package holds two things more.

- A function with the same parameters and another answer is dropped in the same migration, before the part `functions of the queue`; otherwise Postgres stops with "cannot change return type of existing function". `job_complete(uuid, bigint, timestamptz)` is one: it answers where the job stands as well. A build of the app that still runs reads only the columns it knows.
- A function with other parameters stays beside the new one, and the old build still calls it: `job_fail` with four parameters is one. It goes in a LATER migration, once no process of the old build is left.

`select oid::regprocedure, pg_get_function_result(oid) from pg_proc where pronamespace = '<schema>'::regnamespace`, on the database of the app and on an empty one with the package's file, names them all. Run the migration on a copy of the real schema before you land it: only that shows what the app's own copy differs in. The tables are the app's to bring over as well: the file creates them and changes none.

At its start the package reads the version of the schema. It does not start on a database that lacks what it needs (`JOBS_CONFIG_SCHEMA_OUTDATED`, with the files to add, or with the functions the role of the app may not call) or that has moved on without it (`JOBS_CONFIG_SCHEMA_TOO_NEW`). Migrate first, then start the new version. Only a start checks: a migration that shuts older versions out goes in after the last process of them has stopped.

Leases are instants on the clock of the process that gives them, so the clocks of the workers have to agree. Each worker compares its own with that of the database at the start and every 15 minutes; more than 30 seconds apart is an error in the log (`jobs.clock.skewed`).

## Its errors

`JobsError` and `QueueError` carry a code of `JOBS_ERROR_CODES` or `QUEUE_ERROR_CODES`; `JOBS_ERROR_KINDS` and `QUEUE_ERROR_KINDS` map them for the transport of the app; give both to its errors module, or a refusal answers 500 instead of its own status. And `JOBS_MESSAGES` has a text for every code in Vietnamese and English for its message catalog.

## What it measures

`host.metrics` takes the token of a `JobsMetrics`. `pickedUp` is the wait of a job before its first start and `backlog` the read of what stands at the broker; the next tick of a schedule counts only once it is due, so a queue with nothing to do says 0. Four more are optional: `settled` hears how each start ended (done, retried, parked, or lost to another worker) with its seconds and its cause, never its payload; `running` runs the work of a start, as inside a span of a trace; `state` hands over the read of how the queues and schedules stand in the database. `longRunning` hands over the read of the jobs of this process that have run for twenty leases, the oldest of each kind; a queue the process works in which no job does is there without a `job` and with 0, so a queue that is missing is one nobody measures. A measure that fails is a line in the log and nothing to the job.

A job of a queue that no process works, because its job was removed or because every process skips it, will never run. `state` counts these rows, parked, unsent or waiting, under the one name `UNWORKED_QUEUES` (`platform.jobs.unworked`), so an alert by queue rings for them too. The broker says who works a queue; while it does not answer within a second that entry is missing and the others stand. Every process says the same number: read several as `max by (queue)`, never as a sum. Which queues they are: `select kind, count(*) from <schema>.jobs where status = 'failed_awaiting_fix' group by kind` for the parked ones; for those the relay handed over, the log has `queue.follow.no-worker` with the queue.

Who works a queue is asked with `CLIENT LIST`. Some managed Redis servers refuse it. The jobs run as ever, but that entry is missing then and `queue.follow.no-worker` is never logged; `queue.workers.not-told` says so once for each process.

## Proofs

`npm run proof` starts a real Postgres and Redis in Docker and proves the cases above on them, among them a lost broker, a killed worker, a job longer than its lease, two workers at once, a job set aside and run again, and a database without the migration; and for who follows a job: a hub that is away, slow or silent, a process killed between the commit and the frame, a stream that opens while jobs change, and chains of others.
