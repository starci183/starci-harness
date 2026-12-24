---
slots: [be.feature.jobs, be.queues, be.platform.queue, be.domain.messages]
---
# Queues and schedules

How work that runs later or on a schedule is started: a typed producer writes the queue outbox in the caller's
transaction, `platform/queue` relays committed rows to BullMQ on Redis, and a job runs them (jobs.md). An app using it
declares `queue` in `sides.be.patterns` and Redis in `sides.be.backing`.

## BE-QUEUES-1 A queue is a typed producer that writes the outbox in the caller's transaction

`modules/queues/<queue>/` holds `<queue>.contracts.ts` (the `<QUEUE>_QUEUE` name, a `<Queue>Job` enum of job names,
one documented `<Job>Payload` interface per job carrying ids only and its `is<Job>Payload` guard), `<queue>.jobs.ts` (the
`defineJob` declaration of each job, whose once key is the dedupe key: BE-JOBS-9), `<queue>.queue.ts`, `<queue>.decorators.ts` (`Inject<Queue>Queue`), module files and `index.ts`. The producer
class has one `enqueue<Job>(payload, tx: EntityManager)` per job, each a single `QueueOutbox.write(tx, queue, payload,
{ job, dedupeKey })`. Only a domain service calls a producer, inside its transaction, with that transaction's manager; a job enqueues its next job
the same way, in the transaction that finishes it (BE-JOBS-9), and no other code writes the outbox.

Why: the job row commits with the change that caused it, and the dedupe key makes the same request one job.

```ts
/** Enqueues the run of a queued generation in the caller's transaction: the job exists exactly when its row does. */
enqueueGenerate(payload: GeneratePayload, tx: EntityManager): Promise<void> {
    return this.outbox.write(tx, GENERATE_JOB.queue, payload, {
        job: GENERATE_JOB.name,
        dedupeKey: GENERATE_JOB.onceKey(payload),
    })
}
```

Enforced by: `queue-producer-shape`, `outbox-write-tx` (R154, R152).

## BE-QUEUES-2 `platform/queue` alone speaks to the broker; the job id is the outbox id

Only `platform/queue` imports BullMQ or Redis for the queue. An `api` app composes
`QueueModule.register({ isGlobal: true, outboxOnly: true, schema })` so it writes outbox rows in its domain transactions without
starting relays, workers, or schedulers; a `worker` app composes `QueueModule` (`outboxOnly: false`) to run the outbox
relay, BullMQ workers, and `QueueSchedulerDefinition` schedulers (BE-BACKGROUND-1). `schema` is the schema that holds the
outbox and its functions in the database. The BullMQ transport wraps the
explicit `correlationId` and the business `payload` in an envelope with `schema: "starci/queue"`. It rejects a missing
or mismatched marker before delivery. Business fields, including any `schema` of the job itself, stay inside `payload`.

The relay in the worker reads committed outbox rows and adds each job
with the outbox id as job id, marking the row sent only after Redis confirmed the job durably, so a relay that crashes
in between re-adds harmlessly. The pause between a job's tries is its declared ladder (BE-JOBS-7); `queue.policy.ts` holds the broker's attempt ceiling above every
ladder and per-workspace limits. `retention.policy.ts` selects Redis ages in seconds for completed and failed deliveries and PostgreSQL days for completed rows by queue name (`jobs.kind`). The first queue or job scaffold takes the defaults and per-kind overrides from `package.json` under `starci.jobRetention` (schema `starci/job-retention`, `default` and `kinds`, each window has positive integer `completedSeconds`, `failedSeconds` and `doneDays`). An installed policy owns subsequent edits. A scheduler and an outbox delivery use the same policy. BullMQ cleans the queue’s finished sets when another job finishes. Batch database retention runs via `cli queues prune` (BE-JOBS-6), invoking `job_prune_by_kind` to lock a bounded batch of done rows and remove only matching sent outbox rows and settled effects while keeping waiting, unclaimed, retrying, parked and unresolved work. A job that fails in a way a retry cannot fix, or runs out of its ladder, is a dead
letter, parked as `failed_awaiting_fix` and handed back by a new build, the bounded sweep or a person (BE-JOBS-7), never kept as a
bare broker dead letter. `QueueRedelivery` hands a resumed job back under its new delivery id. Redis runs with append-only persistence on a named
volume.

Why: the relay is at least once; a deterministic job id makes it effectively once.

Enforced by: `infra-import-owner` (R90).

## BE-QUEUES-3 A schedule fires once per deployment

A recurring queue trigger is a BullMQ `QueueSchedulerDefinition` registered in the `worker` app, declaring `queue`,
`job`, a literal `id`, and either a literal positive `everyMs` or a literal `cron` expression. A schedule
owned by a data row, such as one agent's next run, is a BullMQ job scheduler keyed by that row, written with the row and
removed with it. The job runs through the same processor as any enqueued job and is judged like any other, so a
scheduled job that fails for good is a dead letter too (BE-JOBS-7). Periodic batch and maintenance work, the retention of the job
table included (`cli queues prune`, which runs `job_prune_by_kind` in bounded batches), runs as a cluster-scheduled container
job (a k8s `CronJob` or a Swarm `replicated-job`) invoking `be/apps/cli` (BE-CLI-1). No in-process scheduler or cron library,
no cron decorator, no `setInterval`, and no host crontab.

R268 reads a scheduler of this pattern as declared by its source: a `QueueSchedulerDefinition` (or an `addScheduler(...)`
argument or `schedulers` element) with `queue`, `job`, a literal `id`, and a literal positive `everyMs` or literal
`cron` expression needs no `jobs.<id>` entry, which is for an external cron command. A key or schedule the rule cannot
read statically, or a raw timer, is still a finding.

Why: one Redis-backed BullMQ job scheduler fires once for the whole deployment regardless of worker replica count, where
an in-process timer fires once per replica; keyed schedulers wake only what is due, and a cluster-scheduled
command keeps batch work out of long-running processes, with an exit code and bounds of its own.

Enforced by: R268, R250 (hfs), `infra-import-owner` (R90).

## BE-QUEUES-4 The queue is proven on real infrastructure

An app declaring `queue` proves `enqueue-atomic-with-transaction`, `relay-job-id-is-outbox-id` and
`scheduler-fires-once` in specs titled `queue/<scenario>: ...`: in integration specs on the local db service and
Redis.

Why: atomicity and once-only firing are runtime facts.

Enforced by: R155.
