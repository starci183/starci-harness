# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.2.1 - 2026-12-17

- Require `@starci/common@1.0.4`.

## 0.2.0 - 2026-12-17

- `KubernetesJobs.watch(options, handler)`: a watch of the package's Jobs (list then watch from the list's resource version, bookmarks, reconnect with capped and jittered backoff, re-list and diff on 410 Gone) delivering `added`, `changed`, `finished` (once per Job per watch) and `removed`, with per-Job ordered handler calls, `onError`, `state()` and an idempotent `stop()`; the module stops every watch on destroy.
- `wait` watches the one Job and falls back to polling when no stream can be had; a Job deleted while waiting rejects with `KUBERNETES_NOT_FOUND`.
- `JobStatus.uid`, the code `KUBERNETES_HANDLER_FAILED`, the options `timer` and `random`, and the RBAC capability `jobs:watch` (Jobs `get`, `list`, `watch` without pods).

## 0.1.0 - 2026-12-17

- Kubernetes for a StarCi back end: a NestJS module over @kubernetes/client-node 1.4.0 that runs one-off Jobs with secure defaults, writes Secret keys, restarts workloads, and returns least-privilege RBAC.
