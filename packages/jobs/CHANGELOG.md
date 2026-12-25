# Changelog

## 0.1.0 - 2026-12-25

- First version: the background jobs of a StarCi back end as a package instead of a copy in every app. It has the outbox and its relay over BullMQ, which follows a job until it is done; the claim, the renewed lease and the fence; the retry ladders; setting a job aside, telling people when that happens, when the machine gives it up and when it runs very long, and handing it back; the ledger of outside acts; serial keys, workspace limits and fair turns; the prune and the closing after a restore.
- `migrations/0001_jobs.sql` is what its database needs. The package reads the version at its start and refuses a database that lacks it.

App follow-up: an app with a `platform/queue` and `platform/jobs` of its own adopts the package in one change: it brings its tables to version 1 with a migration, keeps the thin `platform/jobs`, and deletes its copies. A new app gets all of this from `starci app add queue` or `add job`.
