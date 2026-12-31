# Jobs, events and flows

For work that runs later, repeats or crosses services. Also read [be](be.md).

The machinery is in `@starci/jobs`, `@starci/bus` and `@starci/steps` (a command on one machine that must survive a kill): read the package before using it. An app writes no outbox, claim, retry loop or timer of its own.

## In this order

1. In `hfs.json`: `redis` in `sides.be.backing` for jobs, and each pattern used in `sides.be.patterns`.
2. `starci app add <job|queue|saga|reactor|job-progress> <name>`.
3. The package's migrations become migrations of the app, in the change that adds or raises it, applied before the new code starts.
4. Prove it with the integration specs `<pattern>/<scenario>`, on the real database and broker: `starci test integration --spec <file>`.

## Choosing

- Same database, needed now: call the other service in the same transaction. No event or queue.
- Slow, external or worth retrying: a job, enqueued with the manager of the transaction that makes the change. Its payload is ids; its once key makes one request one job.
- Another context must react: an event on the bus. A job never travels on the bus.
- A clock: a queue scheduler in the worker, whose job picks who is due and enqueues one job each. Housekeeping of the installation (pruning, backups) is a cluster CronJob running the app's cli. Never two roads for one kind of schedule.
- A flow moves forward only. An undo is a compensation that a person presses; a later failure never runs it. A step that only informs never blocks the answer to a customer.

## Twice, late, out of order

- Every delivery can come again. The service claims it in its own transaction, under the sender's id or the fact's business identity (order id, receipt id), never a transport message id.
- Events come in any order, and a failed one comes back after newer ones: read the current state, or carry the row's revision and ignore the older.
- A copy of another context's facts is upserted under that guard and can be rebuilt by replay.
- `nack(false)` drops an event for good: only for one that can never be handled.
- A new consumer is added to the event's `consumers`; it gets nothing published before.

## Acting outside

Every act (provider call, mail, paid model call, index write) goes through `Effects.once`, and you choose what an unknown outcome means. That choice is where money is paid twice:

- `repeatable` only when doing it again harms nothing.
- `confirm` when a declared read can tell whether it happened.
- `person` otherwise: the job stops until somebody says.

Say `notMade` only when you know nothing left the process. A timeout, a reset or a 3xx is not that.

## Failure

- Let it throw to the runner. The job's ladder is `waited` when a person is waiting, else `background`.
- What it needs is full: throw `JobNotNow` before the first act. It costs no try.
- A job set aside reaches a person only if the app binds `FlowAlerts`; unbound, it is one log line.
- A job whose failure shows on its owner's screen declares `resume: 'person'`. The button calls `JobRetries` in the transaction that resets the app's row; the service first proves the job belongs to that person, because the door checks no right.
- A customer whose run stopped unanswered gets one honest line, once, promising nothing.

## Cannot be undone

- After restoring a database from a backup, before anything starts: `cli queues close-sent`, and for events `owed.close()`. Without them, jobs and events already acted on run again. What was closed is listed: somebody must deal with it.
- Redis of the queue runs with its append-only file on a named volume.
- Never change a job or outbox row by hand. `cli queues resume [--job <id>]` resumes.
- On a server that serves customers, any of these needs the owner's yes.
