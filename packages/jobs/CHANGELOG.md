# Changelog

## 0.1.0 - 2026-12-25

- First version: the background jobs of a StarCi back end as a package instead of a copy in every app. It has the outbox and its relay over BullMQ, which follows a job until it is done; the claim, the renewed lease and the fence; the retry ladders; setting a job aside, telling people when that happens, when the machine gives it up and when it runs very long, and handing it back; the ledger of outside acts; serial keys, workspace limits and fair turns; the prune and the closing after a restore.
- `migrations/0001_jobs.sql` is what its database needs. The package reads the version at its start and refuses a database that lacks it.
- Finished jobs are kept in Redis by age and by count (1000 done, 200 failed for each queue; `completedCount` and `failedCount` of `retention`), and BullMQ's list of events is short. By age alone a busy hour had no upper end. The count holds for one queue: the README says how to reckon what all of them take, and a queue with large payloads needs a lower one.
- The tick of a schedule a process does not have waits 15 minutes from when that process first saw it, not from when it was due: after a time in which nothing ran, an older build no longer removes the schedule of a newer one at once.
- `backlog` leaves out the next tick of a schedule until it is due. It said 1 for every queue with a schedule and nothing to do.
- A Redis that refuses `CLIENT LIST` works jobs and keeps schedules as any other. What it cannot say is missing and told once as `queue.workers.not-told`; it was counted as a queue somebody works, or stopped the relay before it looked at the schedules.

App follow-up: an app with a `platform/queue` and `platform/jobs` of its own adopts the package in one change: it brings its tables to version 1 with a migration, keeps the thin `platform/jobs`, and deletes its copies. A new app gets all of this from `starci app add queue` or `add job`.
