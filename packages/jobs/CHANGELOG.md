# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.1.2 - 2026-12-26

- Added: a job whose work finds, before it did anything, that what it needs is full throws `new JobNotNow({ afterMs, reason })`. It waits and asks again, and the start costs no try. The try is given back in the statement that ends the claim, under its token; the steps it recorded stay; a tick can do it too. A start that has begun an outside act is refused (`JOBS_NOT_NOW_REFUSED`) and counts as any failure, unless the act itself says that it was not made: `throw notMade(new JobNotNow(...))` inside it.
- Added: how long a job has found no room is seen. `JobStateRow.putBack` answers since when and why, `JobsQueueState` has `putBack` and `putBackOldestSeconds`, `settled` the outcome `put-back`, and the log `jobs.delivery.put-back`. `@starci/monitor` 0.1.3 makes gauges of the two numbers.
- Added: since when a stopped job stands. `parkedAt` is the last time it was set aside, and every try of the sweep that fails moves it; `parkedSince` is the first time, kept while the sweep or a new build tries the job again, and gone when the job is done or a person hands it back. `ParkedJob`, `JobStateRow` and the frame of a followed job have it.
- Fixed: a Redis that lost its data cut the wait of every job short that waited for its next try. The relay handed all of them over again at once, and each started before its time. It leaves such a job alone until it is due.

App follow-up: add `migrations/0003_not_now.sql` as a migration of the app, in the same change that raises the package, and migrate first. A process of 0.1.1 goes on beside it. A test database made with the build 0.1.2-dev.1 must be made anew: its migration 3 lacks the column `parked_since`, and the package does not refuse it. It makes `job_state`, `job_state_by_id`, `jobs_state_for` and `job_awaiting_fix` again and grants them to the role of the app; a further role that may call them needs its grant again. A double of `JobClaims` gets `putBack`, one of `JobsQueueState` the number `putBack`. Replace each counted retry for want of room by `JobNotNow`.
