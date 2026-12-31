# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.2.0 - 2027-01-01

- Removed: names of the entry that no app and no package imports: `assertJobsSchema`, `JOBS_SCHEMA_VERSION`, `DEFAULT_RETENTION`, `QUEUE_WORKER_REGISTRY`, `PARKED_JOBS_SWEEP_JOB`. Everything the README names stays.

## 0.1.8 - 2026-12-31

- Changed: requires @starci/nest-kit 0.2.12. The code is as it was.
  App follow-up: none.

## 0.1.7 - 2026-12-30

- Changed: Jobs uses @starci/nest-kit 0.2.11.
  App follow-up: none.

## 0.1.6 - 2026-12-30

- Added: `findDelivery` of `@starci/jobs/testing` answers what the delivery carries, as `data`: a test can tell which delivery brings which job.

## 0.1.5 - 2026-12-29

- Added: `@starci/jobs/testing`, what a test world may do to the broker without a queue library of its own: read and promote delayed deliveries, give one up, lose a prefix or a database that the call names, pause, add, find, count, schedule and remove. Production code never imports it.
- Added: a producer can use `observeJob` after its commit to get an acknowledgement, or to follow one job to its result in the app. The read returns at once and never runs a worker.
- Fixed: a workspace whose id is all zeros was taken for no workspace. Its jobs were handed over after it was closed, it had no limit at the broker, and the jobs of nobody waited behind its own.
- Fixed: a worker that had lost its claim could overwrite the receipt of its successor, or remove an intent that waited for a decision. Both writes now check the token of the job. The first receipt stays, another answer is a conflict, and the same stored answer is accepted again.

App follow-up: add `migrations/0004_nobody.sql` and `migrations/0005_receipt.sql`, in that order, as migrations of the app for every jobs store, in the change that raises the package, and migrate before the new version starts. A process of 0.1.2 goes on beside them. Drain the old workers before you rely on the check of the receipt: they send no token. npm never had 0.1.3 or 0.1.4.

## 0.1.2 - 2026-12-26

- Added: a job whose work finds, before it did anything, that what it needs is full throws `new JobNotNow({ afterMs, reason })`. It waits and asks again, and the start costs no try. The try is given back in the statement that ends the claim, under its token; the steps it recorded stay; a tick can do it too. A start that has begun an outside act is refused (`JOBS_NOT_NOW_REFUSED`) and counts as any failure, unless the act itself says that it was not made: `throw notMade(new JobNotNow(...))` inside it.
- Added: how long a job has found no room is seen. `JobStateRow.putBack` answers since when and why, `JobsQueueState` has `putBack` and `putBackOldestSeconds`, `settled` the outcome `put-back`, and the log `jobs.delivery.put-back`. `@starci/monitor` 0.1.3 makes gauges of the two numbers.
- Added: since when a stopped job stands. `parkedAt` is the last time it was set aside, and every try of the sweep that fails moves it; `parkedSince` is the first time, kept while the sweep or a new build tries the job again, and gone when the job is done or a person hands it back. `ParkedJob`, `JobStateRow` and the frame of a followed job have it.
- Fixed: a Redis that lost its data cut the wait of every job short that waited for its next try. The relay handed all of them over again at once, and each started before its time. It leaves such a job alone until it is due.

App follow-up: add `migrations/0003_not_now.sql` as a migration of the app, in the same change that raises the package, and migrate first. A process of 0.1.1 goes on beside it. A test database made with the build 0.1.2-dev.1 must be made anew: its migration 3 lacks the column `parked_since`, and the package does not refuse it. It makes `job_state`, `job_state_by_id`, `jobs_state_for` and `job_awaiting_fix` again and grants them to the role of the app; a further role that may call them needs its grant again. A double of `JobClaims` gets `putBack`, one of `JobsQueueState` the number `putBack`. Replace each counted retry for want of room by `JobNotNow`.
