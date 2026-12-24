---
slots: [be.app.worker, be.transport.message, be.feature.jobs]
---
# Background work

Which process runs work no request triggers. Jobs are jobs.md and queues.md, schedules BE-QUEUES-3.

## BE-BACKGROUND-1 App kinds (`api`, `worker`, `server`, `cli`, `client-cli`) and Lego Box assembly

Features under `be/src/features/*` stay single-purpose Lego blocks grouped by trigger kind (`api`, `webhooks`, `realtime`,
`jobs`, `reactors`, `saga`, `cli`, `client-cli`; BE-ARCHITECTURE-6). Each app under `be/apps/<app>` declares its
`appKinds.be` kind in `hfs.json` — one of the preset kinds (`api`, `worker`, `cli`, `client-cli`) or `kind: "server"`
with an explicit `transports: [...]` list for custom 24/7 Lego assembly:

- **`kind: "api"`** (`be/apps/<api-app>`): serves request/response and push doors only (HTTP, GraphQL, Webhooks,
  Realtime). It writes queue outbox rows (`QueueModule.register({ isGlobal: true, outboxOnly: true, schema })`) and never composes
  BullMQ processors or workers (`features/jobs/*`), outbox relays, BullMQ schedulers, message consumers, reactors, sagas,
  or background timers.
- **`kind: "worker"`** (`be/apps/<worker-app>`): the dedicated background queue and message daemon required in split
  deployments whenever a service runs queues, fenced jobs, message consumers, sagas, or reactors. It composes `QueueModule`
  (`outboxOnly: false`), `JobsModule` (`requestsOnly: false`), BullMQ `QueueSchedulerDefinition`s (`everyMs` or `cron`),
  and all queue, reactor, and saga feature modules in a compose group (`compose/jobs.ts`), in the same change that adds
  them.
- **`kind: "server"`** (`be/apps/<server-app>`, with explicit `transports: [...]`): a custom 24/7 Lego assembly that
  composes exactly the transports it declares (such as HTTP/GraphQL/Webhooks/Realtime doors together with `jobs`, outbox
  relays, and `@starci/bus` message consumers in a single 1-Core deployment). Every composed feature stays in its own
  single-purpose trigger-kind folder under `be/src/features/*`, so moving from a 1-Core `server` to split `api` + `worker`
  (or separate services) is an app-composition change only, with zero feature rewrite.
- **`kind: "cli"`** (`be/apps/cli`): the ops command-line app invoked by cluster-scheduled container jobs (`k8s CronJob`
  or Swarm `replicated-job`) for periodic batch and maintenance work (BE-QUEUES-3, BE-CLI-1); never a host crontab.
- **`kind: "client-cli"`** (`be/apps/<client-cli>`): a standalone published client command-line app (BE-CLI-5).

Recurring queue work is owned by BullMQ schedulers in the `worker` app (or a `server` app declaring the `jobs` transport;
BE-QUEUES-3).

Why: keeping features as single-purpose Lego blocks while each app declares either a strict preset (`api`, `worker`, `cli`,
`client-cli`) or an explicit `server` transport list prevents accidental background loops in `api` replicas, lets
multi-service stacks scale doors and workers independently, and lets 1-Core deployments assemble a single 24/7 process
without violating feature isolation.

Enforced by: `background-unowned`, `feature-not-composed` (R46, R31), R250, R268.

## BE-BACKGROUND-2 Every background method has a runner

A processor, step, scheduler, or sweep, and every method it reaches, is background work whose runner a `worker` app or a
`server` app declaring that transport composes (or, for periodic batch maintenance, a `be/apps/cli` sub-command invokes).
A sweep or reconcile method that no job or CLI command calls is a finding even when tested; a `retry*` or `replay*` name
does not make a method background.

Why: a unit-tested sweep that nothing schedules gives a false impression of durable recovery.

- When adding a recurring queue sweep → a BullMQ `QueueSchedulerDefinition` in the `worker` (or `server` with `jobs`
  transport), a job whose step delegates the sweep, and its queue module in that app's jobs group, in one change.
- When adding periodic batch maintenance → a `cli` sub-command in `be/apps/cli` scheduled by the cluster (`k8s CronJob`
  or Swarm `replicated-job`), in one change.

Enforced by: `background-unowned` (R46).
