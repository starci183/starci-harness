---
slots: [be.app.worker, be.transport.message, be.feature.jobs]
---
# Background work

Which process runs work no request triggers. Jobs are jobs.md and queues.md, schedules BE-QUEUES-3.

## BE-BACKGROUND-1 A worker app owns background work; an api app serves doors only

An app of `kind: "api"` (`be/apps/<api-app>`) serves request/response and push doors only (HTTP, GraphQL, Webhooks,
Realtime). It writes queue outbox rows (`QueueModule.register({ isGlobal: true, outboxOnly: true })`) and never composes
BullMQ processors or workers (`features/jobs/*`), outbox relays, BullMQ schedulers, message consumers, reactors, sagas,
or background timers.

An app of `kind: "worker"` (`be/apps/<worker-app>`) is the dedicated background queue and message daemon required
whenever a service runs queues, fenced jobs, message consumers, sagas, or reactors. It composes `QueueModule`
(`outboxOnly: false`), `JobsModule` (`requestsOnly: false`), BullMQ `QueueSchedulerDefinition`s (`everyMs` or `cron`),
and all queue, reactor, and saga feature modules in a compose group (`compose/jobs.ts`), in the same change that adds
them. Recurring queue work is owned by BullMQ schedulers in the worker (BE-QUEUES-3), and periodic batch or maintenance
work runs as cluster-scheduled container jobs invoking `be/apps/cli` (BE-JOBS-6, BE-CLI-1); never a host crontab.

Why: separating request doors from background daemons keeps request latency isolated, prevents duplicate in-process
background loops across API replicas, lets APIs and workers scale independently, and ensures every processor has a
composed runner.

Enforced by: `background-unowned`, `feature-not-composed` (R46, R31), R250, R268.

## BE-BACKGROUND-2 Every background method has a runner

A processor, step, scheduler, or sweep, and every method it reaches, is background work whose runner a worker app
composes (or, for periodic batch maintenance, a `be/apps/cli` sub-command invokes). A sweep or reconcile method that no
job or CLI command calls is a finding even when tested; a `retry*` or `replay*` name does not make a method background.

Why: a unit-tested sweep that nothing schedules gives a false impression of durable recovery.

- When adding a recurring queue sweep → a BullMQ `QueueSchedulerDefinition` in the worker, a job whose step delegates
  the sweep, and its queue module in the worker app's jobs group, in one change.
- When adding periodic batch maintenance → a `cli` sub-command in `be/apps/cli` scheduled by the cluster (`k8s CronJob`
  or Swarm `replicated-job`), in one change.

Enforced by: `background-unowned` (R46).
