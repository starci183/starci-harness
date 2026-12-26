# Changelog

## 0.1.0 - 2026-12-26
## 0.1.1 - 2026-12-26

- Added: a person starts a stopped job again by one door, `JobRetries` (`@InjectJobRetries()` in the app's `platform/jobs`, token `JOB_RETRIES`, in both modes). `retry(tx, JOB, payload, { by, outcome })` finds the job by its once key, `retryById(tx, jobId, ...)` by its id. It runs in the transaction of the caller, two presses start the job once, and it answers what became of the press. It works on every stopped job, whatever `resume` its declaration has, and on one that waits between two tries: that one starts now, with its whole ladder.
- Added: an act that was refused, or that a person says was not made, is made again under a key the other side has not seen. `act` gets that key: `act("customer", (key) => outsideCall(...))`. A person who says that a lost act was made ends it; `made`, the third argument of an act, says what the step reads then.
- Added: the frame and the alert of a stopped job say `waitsFor` (`person` or `outcome`) when nobody but a person starts it again.
- Added: `resume: { sweep: "unlimited", longestPauseMinutes }` for a job that no outage may end. The sweep hands it back without a limit while its failure may pass, and people are told once. A pause that is not whole minutes from 5 to 10080 is refused at the start (`JOBS_CONFIG_INVALID`).
- Fixed: the sweep counted every resume of a job, so three presses of a person used up its three tries. It counts its own since a person last started the job.
- Fixed: a stop gave no start back once a job had been claimed twenty times in its life, so after a few presses a deploy cost the job a try. It counts from the last time the job was handed back.
- Fixed: a delivery from before a resume is over at its claim. It could claim the job of the newer one, which then had to wait for it.

App follow-up: add `migrations/0002_retry.sql` as a migration of the app, in the same change that raises the package, and migrate first. It only adds, so a process of 0.1.0 goes on beside it. While both run, one narrow case is open: a 0.1.0 worker that lost its claim and is refused only after a new start of the job can take away the intent of that start, and its act may be made once more. Then move each button "try again" to `jobs.retry` and delete the app's own count of rounds; an act that is refused must throw, not answer the refusal, for an answer is kept and played back. The door checks no right and comes before the app's own row: the README says how.

## 0.1.0 - 2026-12-25

- First version: the background jobs of a StarCi back end as a package instead of a copy in every app. It has the outbox and its relay over BullMQ, which follows a job until it is done; the claim, the renewed lease and the fence; the retry ladders; setting a job aside, telling people when that happens, when the machine gives it up and when it runs very long, and handing it back; the ledger of outside acts; serial keys, workspace limits and fair turns; the prune and the closing after a restore.
- Where a job stands is read and pushed. `JobStateRow` answers its progress and its next try, `JobStates.byRoots` the jobs of a chain, and `JobFollow` is the one call of a door that follows them: what stands now, then each change, over the hub the app names (`JobsModule.register({ hub, followAccess })`). Only the app says who may follow; without its word nobody does. No job waits for the hub or fails with it.
- `migrations/0001_jobs.sql` is what its database needs. The package reads the version at its start and refuses a database that lacks it.
- Finished jobs are kept in Redis by age and by count (1000 done, 200 failed for each queue; `completedCount` and `failedCount` of `retention`), and BullMQ's list of events is short. By age alone a busy hour had no upper end. The count holds for one queue: the README says how to reckon what all of them take, and a queue with large payloads needs a lower one.
- The tick of a schedule a process does not have waits 15 minutes from when that process first saw it, not from when it was due: after a time in which nothing ran, an older build no longer removes the schedule of a newer one at once.
- `backlog` leaves out the next tick of a schedule until it is due. It said 1 for every queue with a schedule and nothing to do.
- An act counts as not made only when its error says so (`notMade`). A refused connection or a 4xx by itself no longer does: it may be the app's own database, and a paid call was made again. `outsideCall` reads those facts round the one request, where it is known whose they are, `outsideWork` goes round an operation that does work of its own beside the request, and reads no facts at all. An act that leaves both out does not compile (`EffectCall`, `Act`). A result that could not be written after the answer is reported as an outcome nobody knows.
- A Redis that refuses `CLIENT LIST` works jobs and keeps schedules as any other. What it cannot say is missing and told once as `queue.workers.not-told`; it was counted as a queue somebody works, or stopped the relay before it looked at the schedules.

App follow-up: an app with a `platform/queue` and `platform/jobs` of its own adopts the package in one change: it brings its tables to version 1 with a migration, keeps the thin `platform/jobs`, and deletes its copies. A new app gets all of this from `starci app add queue` or `add job`.
