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

### When a caller needs a result

After the transaction that wrote the job commits, call `observeJob` with the original definition, payload and workspace. It reads once and never enqueues, retries or waits on a worker. The definition's `ladder` still controls retries. The caller chooses independently how to continue.

```ts
const request = { definition: RENDER_JOB, payload, workspaceId }
const receipt = await observeJob(states, { ...request, mode: "background" })
// Or, for a caller that needs the output
const answer = await observeJob(states, {
    ...request,
    mode: "waited",
    readResult: id => reports.readAuthorizedResult(workspaceId, id),
})
```

- `accepted` confirms an existing queue record. It makes no claim about the business result.
- `pending` gives the caller a job id. Persist it with the waiting step, release the worker, then recheck immediately, on notification and during recovery. Supply the saved `jobId` on each further waited read, even after a restart. Make resumption conditional on the same step still waiting for that id. The caller owns the deadline, durable wakeup and cancellation.
- `done` calls the supplied result reader for one job. Use a read-only, authorized lookup that also handles uncertain outcomes. Only a confirmed application result should advance a dependent step. A read failure propagates so the caller can retry the read alone.
- `parked` can resume. `closed` needs reconciliation. `missing` includes a pruned record or a mismatch of workspace, job, queue or once key. None of these grants permission to repeat an outside action.

The caller must authorize access first. A once key must identify one logical request throughout its lifetime. Keep the job and its output until the caller has consumed them.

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

The client gets `snapshot` first (`{ jobs, cut }`), then `job` for each change, and `beat` when a read found none. A frame holds ids, keys, numbers and times, never a payload or the text of an error: `{ id, jobId, root, queue, job, state, rev, resumeCount, progress, nextTryAt }`, `waitsFor` on a `parked` job that only a person starts again, and `parkedSince` on one that stands. It replaces what the client has of that job.

- **A list page reads its states and follows only what is still open on the screen.** One stream takes 1 to 20 chains; more is refused by name, never cut. A whole workspace cannot be followed. `JobStates.byRoots(principalId, roots)` answers the same frames once.
- **Access that ends closes the stream at the next read, at most 15 seconds later.** The same read makes good every frame that was lost, so a hub that is away costs a screen up to 15 seconds and a job nothing: a frame goes out after the commit, and no job waits for it, fails with it or runs again because of it.
- **While the hub is slower than the jobs, only the newest state of a job goes out.** A `running` between two others may not be seen; the last state (`done`, `parked`, `closed`) goes first and is sent until the hub takes it.
- A chain of more than 500 jobs is `cut`: those that are not over come first, then the newest.
- A job that was handed back is `queued` until a worker has it again. The gauge `starci_jobs_parked` still counts it until then.
- A retry says when it is due in `nextTryAt`; the time may have passed.
- `parkedSince` is the first time the job was set aside. It stays while the sweep or a new build tries the job again, in every state of it, and goes when the job is done or a person hands it back. `JobStateRow` and `JobClaims.awaitingFix()` have it too; the `parkedAt` of the latter is the last time.

## A person starts a stopped job again

`resume` in the declaration says who hands a stopped job back WITHOUT being asked. A person may start every stopped job, whatever stands there, and this is the one door for it:

| `resume` | without being asked |
|---|---|
| `"sweep"`, or left out | a new build, and the sweep three times at most for a failure that may pass |
| `{ sweep: "unlimited", longestPauseMinutes: 30 }` | the same, and the sweep without a limit. The pauses are 5, 10, 20 minutes and so on up to the longest, where they stay; the sweep looks every 15 minutes, so a job may wait that much longer. People are told once, not at every try. Whole minutes from 5 to 10080, or the process does not start |
| `"person"` | nobody. For a job whose failure stands on the screen of the person who can start it again |

```ts
// inside the transaction that also sets the app's own row from "failed" to "queued"
const answer = await this.jobs.retry(tx, RECEIPT_JOB, { orderId }, { by: memberId }) // @InjectJobRetries() jobs: JobRetries
// for a place that knows only the job, such as the item an alert made
const other = await this.jobs.retryById(tx, jobId, { by: memberId })
```

| answer | what it means |
|---|---|
| `started` | this press started it: the same payload, the steps and acts it has done kept, every start of its ladder. A job that waited between two tries starts now |
| `running` | a worker holds it, or it waits for its turn, as after another press |
| `done` | it is over |
| `needs-outcome` | the answer of an act was lost, and nothing was started. Ask the person whether it was made, and press again with `outcome: "made"` or `"notMade"` (any other text is refused, `JOBS_RETRY_OUTCOME_INVALID`); the word holds for every lost act of the job |
| `no-lost-act` | the person said `made`, and no act is lost any more; nothing was started |
| `unknown-job` | there is none: never written, or done and pruned since. Write it with `outbox.write(tx, ...)` if the app's own row says that the work is not done; its `true` means that this press wrote it, `false` that another one did |

- **It checks no right.** Prove first that the job belongs to the workspace of the person, above all with `retryById`, which takes any id.
- **Call it before you write the app's own row.** A worker locks the job first and then that row, inside its fence; the other way round the two can wait for each other until the database ends one.
- **It is part of the caller's transaction.** Rolled back, it has started nothing. A process that dies after the commit loses nothing: the relay of any worker hands the job over.
- **A person may press as often as they like.** Neither the three tries of the sweep nor the starts a deploy gives back become fewer by it.
- **What still runs from before a press does nothing more.** The old delivery is over at its claim. A worker that lost the job can announce no act, and an answer that comes late to an act a person has spoken of is not kept; `jobs.act.answered-late` is in the log then.
- **An act that was refused throws.** What an act answers is kept and played back, so a step that answers `{ refused: true }` reads that refusal again after every press. Throw it, with `outsideCall` or `notMade`: then the job stops, and the press makes the act again.
- **The key of an act for the other side** is the first argument of the act: `act("customer", (key) => outsideCall(() => send(key)))`. It stays the same over the tries of a job, so a request that comes twice is one. After a press a refused act has a new one, for under the old key the other side may answer with the old refusal. An act that was perhaps made keeps its key until a person says that it was not. Two acts keep it in any case: a `confirm` act, whose read tells, and a `repeatable` one that was refused after a try nobody knows the end of. If the other side repeats its refusal under a key, it repeats it for these after every press; nothing is made twice.
- **When a person says `made`** the act is over and its answer is not known: the step reads what the third argument gives, `act("customer", call, () => "unknown")`, or null.
- **A screen draws the button from the app's own row, or from the frame of a job with `progress`** (the stream and `JobStates.byRoots`): `waitsFor: "person"` waits for a press, `"outcome"` first for the word on the lost act. Without it on a `parked` job a new build or the sweep may start it as well; the button works all the same. The alert of the job says the same.
- `cli queues resume --job <id>` is a word of the staff and asks nothing: it starts a job with a lost act as if that had not been made. A product uses the door above.
- A row that a worker has claimed keeps `"person"` until it is done, though the declaration changes. A change to `"person"` holds for it from the next press on.

The `platform/jobs` that `starci app add job` writes has no `InjectJobRetries()`: add it beside the other decorators with your first button, for the token `JOB_RETRIES`.

## What happens when something fails

- **Much work is finished.** Redis keeps the finished deliveries of a queue for an hour and at most 1000 of them, the failed ones for a day and at most 200. So what finished work takes has an upper end, and you have to reckon it, for a full Redis takes no job at all: the number of queues, times the count, times the size of a payload. 1000 finished jobs take about 2.6 MB when the payload is a few ids and about 11 MB when it is 8 KB; 200 failed ones 1.4 and 3.2 MB. Give a queue with large payloads a lower `completedCount` in `retention`, or put an id in the payload and the rest in the database. `completedCount` and `failedCount` are 1 or more. What came of a job is read in the database, which keeps it for days.
- **Redis is away or lost its data.** The rows wait in the outbox. A job that was handed over and is not done is handed over again. No question to Redis is waited for longer than 8 seconds, so a process starts and stops without it, and none holds a transaction open meanwhile. A stop takes up to 20 seconds then, so give the process a grace period of 30: `docker stop` kills after 10. After the close no connection is left that would keep the process alive, so a command of a cli ends by itself.
- **The database lost its last commits, Redis did not.** Whether a job is over is read in the database only. A job Redis calls finished and the database calls open runs again.
- **A worker dies.** Its lease runs out and another worker starts the job again. The row counts the starts, so a job that kills its worker ends set aside instead of coming back for ever.
- **A job runs longer than its lease.** The lease is renewed while it runs. If it is lost all the same, every guarded write of that worker answers `JOBS_FENCED_OUT` and changes nothing.
- **A fenced block is opened inside another one.** `withFence`, `finish`, `fenced`, `fencedOr` and `finishScoped` know the open block they are called from, so no caller has to know who is above it:
  - The same job and token: it joins that transaction as a savepoint, also when a block of another job stands between. It is committed with the outermost block. An error nobody catches rolls everything back; one the outer work catches undoes the inner block alone.
  - Another job or another token, or a block that starts after the outer work is over: a transaction of its own, which commits by itself. A token that is no longer the job's is refused at once.
  - `finish` and `finishScoped` join as well, so the job is over exactly when the outermost block is committed. Put it last: after it every block of the job is refused with `JOBS_FENCED_OUT`, for the job is over.
  - Side by side in one block (`Promise.all`) they are refused with `JOBS_FENCE_PARALLEL`, and so is a step or a progress written beside one. All of them share one connection, so the failure of one would undo what another was told is written. Wait for one before the next starts. A plain `tx.query` beside an open inner block cannot be seen and is undone with it: do not write one there.
  - A step or a progress written from a timer counts as well: it is refused while an inner block is open. Catch it there, for a rejection nobody handles ends the process.
  - After a statement of a block has failed, let the error out. The database takes nothing more in that transaction, and a block that swallows the error can end without one though nothing was written.
  - One the outer work did not wait for is waited for, and then the whole is refused with the same code. If it waits for a row the outer block holds, on a connection of its own, only the lock timeout of the database ends that.
  - `fencedOr(manager, work)` uses `manager` only where no job is running. Inside a plain transaction of your own in a job it would still commit by itself and could wait for rows yours holds: open the fenced block first, and write everything inside it.
- **A job never ends.** Its lease is renewed for as long as it runs. After twenty leases (twenty minutes with the usual one) `FlowAlerts` is told `flow-long`, once in the life of the job, and `jobs.still-running` is an error in the log then and after as many more: how long is too long only the app knows.
- **A worker dies between an outside act and its result.** The intent is in the ledger. The effect's `settle` says what comes next: `repeatable` acts again under the same key, `confirm` reads whether it happened (`Effects.once` takes the read), `person` sets the job aside until a person decides. For an act that has neither a key nor a read, no package can tell; `person` says so instead of guessing.
- **The answer of an outside act is lost.** A timeout or a broken connection does not say whether the request was taken, so the intent stays and is settled the same way. The same holds when the other side answered and only the result could not be written: a `person` act then throws `JOBS_EFFECT_OUTCOME_UNKNOWN` with the error of the database as its cause.
- **An act failed before it was made.** Its intent is taken back, and the ladder may act again, only when the error SAYS so: `notMade: true` on it or on one of its causes, the outermost word first (`ActFailure`). What an error shows by itself never counts, for it does not say whose it is: the database of the app that refuses a connection after the payment reads like a provider that is away. A `confirm` act is looked up in any case. An act must answer what `outsideCall` or `outsideWork` gave (an `OutsideAnswer`, whose `value` the act may read), so one that leaves both out does not compile; only an effect whose type says `settle: "confirm"` may answer as it is, for its read tells. The types cannot see what else stands inside: keep a write of the app out of it. Four helpers say the word:
  - `outsideCall(() => fetch(url, { method: "POST", redirect: "error" }))` round the ONE request and nothing else. A connection that was never opened and a refusal (4xx but 408, 409 and 425, or a mail server's) are `true`, everything else is `false`. `fetch` does not throw on a status: throw an error with that `status` inside. **The client must not follow a redirect,** and `fetch` does unless it is told: `redirect: "error"`, or `"manual"` and a thrown error with the status for a 3xx. A POST that was taken and answered with a redirect to a server that is away fails with the very error of a POST that never left; nothing on it tells them apart, so the act would be made twice. A client that tries again by itself hides its first request the same way: switch that off too.
  - `outsideWork(() => mailer.send(order))` round an operation of the app that makes the request in one of its layers and does work of its own beside it, such as a line in its database. What its error shows is never read, only a word: the layer that makes the request puts it in `outsideCall`, and that word comes up with the error. Without one the act was perhaps made. When in doubt, take this one.
  - `beforeActing(() => read())` round what the act needs before the request; better still, do it before the act.
  - `throw notMade(error)` where the integration knows more than the status, such as a 503 that the provider's own page calls a refusal. That word counts inside `outsideCall` too.
  - Without a word a failed `person` act goes to a person, even when the provider was only away for a moment. A `person` act is ONE outside call: one that must do more says `notMade: false` once something has left. A `repeatable` act may have several requests inside one `outsideCall`, for it is made again after a failure in any case; each of them must bear being made twice.
- **A job never ends, and its process closes.** The process waits a few seconds for its jobs and then lets go of them: the `signal` that `process(job, signal)` gets fires, the claim is no longer renewed, and the process ends. Once the claim has run out another worker starts the job, whether the handler returned after the signal or threw: nobody can tell a job that ended from one that stopped halfway. A deploy costs the job no try: a start that a stop has let go of is given back, unless the database is away in that moment. A killed process gives nothing back, and neither does a stop once a job was claimed twenty times since it was last handed back, so a job that itself makes its process stop ends set aside. From the first moment of a stop nothing is set aside, for what fails then may have been cut off by it. A handler that wakes up late can no longer write a step, end the job or set it aside; what it does outside the package in that moment, such as a send, is held only by the key of its act (`actOf`), so give the `signal` to what takes long.
- **A provider is away for a moment.** A connection that is refused, breaks or takes too long, of `fetch` as well, is tried again by the ladder of the job; any other failure sets it aside at once. An error of your own is a defect of the data unless it says `failureClass: "transient"`.
- **What a job needs is full.** A processor that finds out, before it has done anything, that there is no room throws `new JobNotNow({ afterMs, reason })`. The job waits `afterMs` (a second at least, an hour at most) and asks again, and the start costs it no try: the row gives it back in the statement that ends the claim, under its token, so a worker that lost the job gives nothing back. The steps it recorded stay, it keeps its place among the jobs of its serial key, and nobody is told. It works for a tick as well.
  - A start that has begun an outside act is not put back, for its act could be made twice: it fails with `JOBS_NOT_NOW_REFUSED`, which names the act, counts, and is tried again on the ladder. Ask for the room before the first act.
  - When the act itself is the question, and the other side answers that it is full, say so inside it: `throw notMade(new JobNotNow({ afterMs, reason }))`. The act was not made, so its intent is taken back and the job waits.
  - A job that never finds room waits for ever, and only this shows it: `JobStateRow.putBack` has since when each start was put back and the reason of the last one, `state` of the metrics how many jobs of a queue wait so and how long the oldest has, and the log has `jobs.delivery.put-back`. Set an alert on that age, over a window of some minutes (`max_over_time(...[4m])`): the job is in no number while it runs to ask again. A failure between, or a worker that dies, begins the time again.
- **A job cannot go on.** It is set aside with the class and the text of its failure, and `FlowAlerts` is told. If the worker dies before that, or the alert fails, the next delivery tells it. A new build takes up what another build set aside, and a sweep every 15 minutes takes up failures that pass, three times at most since a person last started the job, or without a limit where the declaration says so. The alert says whether that will happen (`triedAgain`), and when the last of these tries has failed too, a second one, `flow-given-up`, says that nothing tries the job any more. `FlowAlerts.raise` may be called twice for one alert: `kind`, `jobId` and `resumeCount` name it, for `flow-long` `kind` and `jobId`.
- **Nobody works a queue.** While its jobs wait, `queue.follow.no-worker` is an error in the log.
- **Two builds run side by side.** A job without a processor, and the tick of a schedule this process did not register, wait up to 15 minutes for a process that has it; for a tick they count from when this process first saw it, however long it was due. After that the job is set aside; one that is resumed has the 15 minutes again. The schedule is removed from Redis, for the app no longer has it.
- **The database was restored from a backup.** Nothing runs a second time by itself. A job that was handed over before the backup may have run since, so the step after a restore, `JobClosureService.closeSent(report)`, closes it, and what it stood for never happens unless a person sees to it. **The app must turn each closed job into something its staff see**; the package cannot, for it does not know who they are. The report gets, before the commit, each job with its `queue`, `job`, `workspaceId`, `createdAt`, `dedupeKey` and, in `belongs`, the ids of its payload and what your function `job_belongs` adds. Write the item for staff with the `tx` the report gets: then no job is closed without its item. An id alone says nothing to a person, so `job_belongs` answers whose the job is, such as the conversation of an event, for every job whose payload does not name it. `JobStates.byJobId(id)` has the whole payload. For a command there is `closeSentInto(process.stdout)`, which writes a line for each as well: name `closedJobs` at `JobsModule.register`, the token of your `ClosedJobItems`, whose `write(jobs, tx)` tells the staff. While you have not, it closes nothing and fails with `JOBS_CONFIG_CLOSED_JOBS`; try it once before you need it. A person who names a closed job for a resume, by its `id`, has it run again.

## The database

SQL does not travel with a package. Each file in `migrations/` becomes one migration of the app, with `@@schema@@` and `@@appRole@@` filled in and nothing else changed; it needs no function of the app. `0001_jobs.sql` is version 1, `0002_retry.sql` version 2, `0003_not_now.sql` version 3, `0004_nobody.sql` version 4, `0005_receipt.sql` version 5. Version 5 keeps the first accepted receipt. Drain old workers before relying on claim checks at settlement or withdrawal. An older package supplies no token and can still fill or withdraw an open intent. A process of a version before runs on the later ones as well, so migrate first and raise the package after. Version 3 drops `job_state`, `job_state_by_id` and `jobs_state_for` and makes them again with two more columns in the answer; it grants them to the role of the app again, and a further role you had granted them to yourself needs its grant again too. Version 4 marks the rows of no workspace with the largest uuid instead of the nil one, so a workspace whose id is all zeros has its room, its turn and its closing like any other; it makes one index again. Two functions of the copy are the app's to write, `job_workspace_inert` and `job_belongs`; they start with a body that changes nothing.

**A database that already has functions of these names**, from a copy the app made before it had the package: `create or replace` is not enough, and the migration that adopts the package holds two things more.

- A function with the same parameters and another answer is dropped in the same migration, before the part `functions of the queue`; otherwise Postgres stops with "cannot change return type of existing function". `job_complete(uuid, bigint, timestamptz)` is one: it answers where the job stands as well. A build of the app that still runs reads only the columns it knows.
- A function with other parameters stays beside the new one, and the old build still calls it: `job_fail` with four parameters is one. It goes in a LATER migration, once no process of the old build is left.

`select oid::regprocedure, pg_get_function_result(oid) from pg_proc where pronamespace = '<schema>'::regnamespace`, on the database of the app and on an empty one with the package's file, names them all. Run the migration on a copy of the real schema before you land it: only that shows what the app's own copy differs in. The tables are the app's to bring over as well: the file creates them and changes none.

At its start the package reads the version of the schema. It does not start on a database that lacks what it needs (`JOBS_CONFIG_SCHEMA_OUTDATED`, with the files to add, or with the functions the role of the app may not call) or that has moved on without it (`JOBS_CONFIG_SCHEMA_TOO_NEW`). Migrate first, then start the new version. Only a start checks: a migration that shuts older versions out goes in after the last process of them has stopped.

Leases are instants on the clock of the process that gives them, so the clocks of the workers have to agree. Each worker compares its own with that of the database at the start and every 15 minutes; more than 30 seconds apart is an error in the log (`jobs.clock.skewed`).

## Its errors

`JobsError` and `QueueError` carry a code of `JOBS_ERROR_CODES` or `QUEUE_ERROR_CODES`; `JOBS_ERROR_KINDS` and `QUEUE_ERROR_KINDS` map them for the transport of the app; give both to its errors module, or a refusal answers 500 instead of its own status. And `JOBS_MESSAGES` has a text for every code in Vietnamese and English for its message catalog.

## What it measures

`host.metrics` takes the token of a `JobsMetrics`. `pickedUp` is the wait of a job before its first start and `backlog` the read of what stands at the broker; the next tick of a schedule counts only once it is due, so a queue with nothing to do says 0. Four more are optional: `settled` hears how each start ended (done, retried, put back for want of room, parked, or lost to another worker) with its seconds and its cause, never its payload; `running` runs the work of a start, as inside a span of a trace; `state` hands over the read of how the queues and schedules stand in the database. `longRunning` hands over the read of the jobs of this process that have run for twenty leases, the oldest of each kind; a queue the process works in which no job does is there without a `job` and with 0, so a queue that is missing is one nobody measures. A measure that fails is a line in the log and nothing to the job.

A job of a queue that no process works, because its job was removed or because every process skips it, will never run. `state` counts these rows, parked, unsent or waiting, under the one name `UNWORKED_QUEUES` (`platform.jobs.unworked`), so an alert by queue rings for them too. The broker says who works a queue; while it does not answer within a second that entry is missing and the others stand. Every process says the same number: read several as `max by (queue)`, never as a sum. Which queues they are: `select kind, count(*) from <schema>.jobs where status = 'failed_awaiting_fix' group by kind` for the parked ones; for those the relay handed over, the log has `queue.follow.no-worker` with the queue.

Who works a queue is asked with `CLIENT LIST`. Some managed Redis servers refuse it. The jobs run as ever, but that entry is missing then and `queue.follow.no-worker` is never logged; `queue.workers.not-told` says so once for each process.

## In a test world

`@starci/jobs/testing` is what a test world may do to the broker, without a queue library of its own. Production code never imports it: the structure rules allow it in `src/tests/world` alone. Every function takes the broker first, `{ redisUrl, prefix }`: `redis://host:port[/database]` (or `rediss:`, no query) and the key prefix every queue of the world starts with. It opens its own connection, tries once, and has closed it when it answers or throws.

| function | what it does |
|---|---|
| `delayedDeliveryIds(broker, queues)` | the ids still delayed, scheduled ticks included |
| `promoteDueDeliveries(broker, queues, { upTo, due })` | makes wait now: the delayed ids in `due`, and the ticks whose score is not after `upTo`. Answers how many it promoted; one a worker took first is not counted |
| `giveUpDelivery(broker, queue)` | a foreign consumer refuses the next delivery on its last try, so it lies there as failed. Answers its id; `JOBS_TEST_NO_DELIVERY` when nothing waits, or the queue is paused |
| `loseBroker(broker, loss)` | the Redis loses what it held. See below |
| `pauseQueue`, `resumeQueue` | no worker takes a delivery, and they do again |
| `addDelivery`, `findDelivery`, `removeDelivery`, `deliveryState`, `deliveryCounts` | one delivery by its id, with what it carries (`data`), and how many stand in each state |
| `setSchedule`, `schedulesOf`, `removeSchedule` | the schedules of a queue, with ticks as the package reads them |
| `workersOf(broker, queue)` | the connections of its workers: a new id after a restart |
| `endDeliveryLocks(broker, queue)` | the locks of the running deliveries end now, so the broker takes their worker for silent. Answers how many |
| `removeQueue(broker, queue)` | the queue goes with all it holds |

A loss names what goes, or nothing goes:

```ts
await loseBroker(broker, { prefix: broker.prefix }) // the keys under "<prefix>:" alone, found with SCAN
await loseBroker(broker, { database: 3 })           // the whole database, only when the address says 3
```

A missing name, both names, another prefix than the broker's or another number than the address's is `JOBS_TEST_LOSS_REFUSED`. A Redis that lacks the database is `JOBS_TEST_BROKER_UNREACHABLE`, and no other database is touched. The codes are `JOBS_TEST_ERROR_CODES`, the error `JobsTestError`.

## Proofs

`npm run proof` starts a real Postgres and Redis in Docker and proves the cases above on them, among them a lost broker, a killed worker, a job longer than its lease, two workers at once, a job set aside and run again, every case of a person's press, a job that finds no room, and a database without a migration; and for who follows a job: a hub that is away, slow or silent, a process killed between the commit and the frame, a stream that opens while jobs change, and chains of others.
