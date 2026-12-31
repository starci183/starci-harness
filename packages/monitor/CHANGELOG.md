# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.2.0 - 2027-01-01

- Removed: names of the entry that no app and no package imports: `MONITOR_ERROR_KINDS`. Everything the README names stays.

## 0.1.4 - 2026-12-29

- Added: the server entry point exports `scrubText`, the bounded scrubber the error reports already use.

App follow-up: none. Code that keeps a scrubber of its own can import this one from `@starci/monitor`.

## 0.1.3 - 2026-12-26

- Added: `starci_jobs_put_back` and `starci_jobs_put_back_oldest_seconds`, how many jobs of a queue wait without spending a try because what they need is full, and how long the oldest has. `@starci/jobs` 0.1.2 counts them; a queue that does not has neither series. `starci_jobs_duration_seconds` has the outcome `put-back`.

App follow-up: none.
