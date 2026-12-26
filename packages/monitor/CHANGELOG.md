# Changelog

## 0.1.2 - 2026-12-26

- Fixed: the query of an address in an error text is taken out whole before a credential in it is masked; a credential that was not the last parameter left the parameters behind it in the text.
- Fixed: the line of a metrics port that cannot be taken names the error's code (`code`, such as `EADDRINUSE` or `EACCES`), and an error of another realm is no longer written as `unknown failure`.
- Fixed: the browser sends no event for a refusal of the back end nobody caught (an error named `CombinedGraphQLErrors`, a `ServerError` with a 4xx status), and leaves one out of the causes of a fault it does send.
- Fixed: the error that ends a process was sent in passing, so it never left, where the only listener to `uncaughtException` ends the process itself. Such a listener now says so with `Symbol.for("starci.ends-process")` set to true on the function.

App follow-up: none.

## 0.1.1 - 2026-12-26

- Added: `starci_jobs_long_running_seconds`, how long the oldest job past twenty of its leases has run, by queue and job; 0 with the job `none` for a queue in which no job runs that long. The port `JobsMetrics` has `longRunning(read)` for it, which `@starci/jobs` calls; a queue of the app's own that has a double of the port adds the method.

App follow-up: none.
App follow-up: none. `@starci/jobs` works with 0.1.0 as well, which only lacks this gauge.

## 0.1.0 - 2026-12-25

- Added: `MonitorModule` and `parseMonitorConfig`. One registration measures requests, GraphQL fields, statements of the database, calls to others, errors and Node itself, and serves them on a port of their own.
- Added: `counter`, `gauge`, `histogram` and `sharedMetrics`, declarations with closed labels, and the port `Monitor` that records them.
- Added: `./jobs` and `./bus`, the ports by which a queue and an event bus say how they stand.
- Added: errors to a tracker that takes the Sentry protocol, each once and without anything of a person but the internal account id; traces over OTLP, off until an address is set.
- Added: `./browser` and `./next` for a front end, `./testing` for specs.
- App follow-up: none.
