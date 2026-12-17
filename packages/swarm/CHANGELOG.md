# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.2.1 - 2026-12-17

- Require `@starci/common@1.0.4`.

## 0.2.0 - 2026-12-17

- `SwarmJobs.watch(options, handler)` over `GET /events`: typed `added`, `changed`, `finished` (once per job) and `removed` events for this package's jobs, first list then the stream from just before it, re-reads on service events and on a timer (tasks emit no events), reconnect with capped exponential backoff and jitter and a list after every gap, handler errors to `onError` as `SWARM_HANDLER_FAILED`, per-job ordered calls, `stop()` and `state()`; the module stops every watch at application shutdown.
- `wait` holds a watch on its one service and wakes on an update or a removal (a removal rejects with `SWARM_NOT_FOUND`); polling stays the fallback.
- Breaking: `EngineTransport` gains `stream` (a custom transport must implement it). New options `timers` and `random`; `FakeSwarmClock` also holds the watch timers (`schedule`, `tick`, `pending`, `holdSleeps`) and `FakeSwarmEngine` serves `GET /events`.
- The operator allowlist gains `GET /v1.44/events`. Not yet run against a real Swarm.

## 0.1.0 - 2026-12-17

- Docker Swarm for a StarCi back end: a NestJS module over the Engine API v1.44 with one-off jobs under secure defaults, versioned secrets, secret rotation and restart under the service version index, and an in-memory engine. Not yet run against a real Swarm.
