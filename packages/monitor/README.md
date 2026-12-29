# @starci/monitor

Monitoring from inside a StarCi app. One registration measures HTTP, GraphQL, the database, the calls to others, the jobs and Node itself, serves them to Prometheus on a port of their own, and sends errors and traces when the app is told where to.

Nothing here can fail or slow what it watches: no call of the port throws or waits for a server, and an error tracker or a collector that is away costs a request nothing.

## Installation

```bash
npm install @starci/monitor
```

The Nest packages are optional peers: a back end has them, a front end does not need them.

## A back end

Use `scrubText(text, keep?)` from `@starci/monitor` for bounded diagnostics in internal logs. It reads up to 4,000 characters, filters common credentials and personal identifiers, then keeps up to 1,000 characters by default plus an ellipsis when truncated. Free text can still identify a person. Keep customer messages out of logs.

`currentCorrelationId` below is the app's own: the skeleton has it in `platform/logging/correlation.policy.ts`, and the app exports it from that entry (`export { currentCorrelationId } from "./correlation.policy"`) when it wires it here.

```ts
// where the app is put together, once for each process
MonitorModule.register({
    isGlobal: true,
    ...parseMonitorConfig(env, { app: "shop" }),
    metrics: [ORDERS_PLACED],
    peers: { payments: ["api.payments.example"] },
    correlationId: currentCorrelationId,
})
```

```ts
// orders-metrics.policy.ts, beside the code it measures
export const ORDERS_PLACED = counter({ name: "shop_orders_placed_total", help: "Orders placed, by outcome", labels: { outcome: ["ok", "refused"] } })

// where it happens
constructor(@InjectMonitor() private readonly monitor: Monitor) {}
this.monitor.count(ORDERS_PLACED, { outcome: "ok" })
```

An app whose lint asks for its own injectors declares `InjectMonitor` itself over the token, as `injector<Monitor>(MONITOR)`; every other app takes the one of the package.

| Option of `register` | Means |
|---|---|
| `app`, `env`, `version`, `commit` | who speaks: on the build gauge, on errors and on spans |
| `serve`, `errors`, `traces` | the port of `/metrics`, the address of the error tracker, that of the collector; absent, the part is off and nothing leaves the process |
| `metrics` | every metric the app declares; one that is missing here is not recorded and is named once in the log |
| `peers` | names for the hosts the app calls; any other host is `other` |
| `vitals` | the pages of each front end, in the process that takes their web vitals |
| `correlationId` | the app's own correlation id, put on errors and spans; the package makes none |
| `accountOf` | the internal id of the account of a request, the one thing of a person that goes on an error |
| `logger` | the token of the app's logger; else Nest's |

### Settings

`parseMonitorConfig(env, given)` reads them through the app's own reader. A wrong value refuses the start with `MONITOR_CONFIG_INVALID`.

| Setting | Means | Absent |
|---|---|---|
| `APP_ENV`, `APP_BUILD_VERSION`, `APP_COMMIT` | environment, release, commit | `unknown`, `unversioned`, `unknown` |
| `METRICS_PORT` | the port of `/metrics`, never that of the app | no listener |
| `GLITCHTIP_DSN` | the error tracker, any that takes the Sentry protocol; a secret | no error is sent |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | base address of an OTLP collector over HTTP | no trace, and OpenTelemetry is not loaded |
| `OTEL_TRACES_SAMPLER_ARG` | the share of traces kept | `0.1` |
| `OTEL_SERVICE_NAME` | the name of the process on its traces | the app |

### The port

- `count`, `set`, `observe` record; `read(gauge, read)` is asked only when the metrics are.
- `outbound(peer, operation, work)` names a call to somebody else. Calls by `fetch` and `node:http` are measured without it.
- `report(cause, { event })` sends an error the app caught and goes on from.
- `sharedMetrics` holds the names more than one app has: sign-ins, mails, payments, webhooks, calls of a language model.
- `traceFields()` gives the app's logger the trace and the span of the moment.

### Labels

A label brings the closed list of its values. The start is refused (`MONITOR_METRIC_INVALID`) for a label without a list, one that says a person or an id, one Prometheus writes itself (`job`, `instance`, `le`, `quantile`), and a metric of more than 1,000 series. While running, a value outside the list is recorded as `other`.

### Jobs and events

`JOBS_METRICS` (`@starci/monitor/jobs`) and `BUS_METRICS` (`@starci/monitor/bus`) are tokens of small ports. `@starci/jobs` takes the first as `host.metrics`, `@starci/bus` the second as `metrics`; a queue or a bus of an app's own calls the same methods. `starci_jobs_long_running_seconds` has a sample for every queue a process works: with `job_type="none"` and 0 while no job of it runs very long, so a queue without the series is not wired. A process that only writes jobs has none. `starci_jobs_put_back_oldest_seconds` is how long a job has found no room at any start: such a job spends no try and is never set aside, so an alert on this age is the only thing that tells of it.

### Errors

What a request, a GraphQL field or a job did not catch is sent once, with its stack, `<app>@<version>`, the route template and the correlation id. A refusal (`DomainError`, an `HttpException` below 500) is none. In the browser a GraphQL error or a 4xx answer is none either, nobody caught it or `reportBrowserError` was given it, and it is left out of the causes of a fault. E-mails, phone numbers, tokens and long numbers are taken out of the message; a name in a sentence cannot be told from another word, so write none. The error that ends the process is sent before it ends; a listener to `uncaughtException` of the app is taken to keep the process alive. One that ends it itself (it waits for the output, then exits) sets `Symbol.for("starci.ends-process")` to true on the function, or that error is lost.

### Traces

`traceparent` is taken from a caller and handed on only to hosts inside the app's own network.

## A front end

```ts
// src/instrumentation-client.ts
startBrowserMonitor(() => monitorConfig())
// src/instrumentation.ts
export const register = () => startNextMonitor(serverMonitorConfig)
export const onRequestError = reportRequestError
```

`reportBrowserError(cause, { event })` sends what the app caught itself, in `error.tsx` and `global-error.tsx`. The tracker's client loads only with a `dsn`, and the web vitals only with `vitals`. They go to `POST /monitor/vitals` of the process that names `vitals`: it answers 204 to everybody, reads no cookie, takes 1 KB at most and 300 a minute for each process. No cookie, storage, page text or replay is read.

Source maps are not sent, so an error of the browser names the built file and its place in it. A back end started with `node --enable-source-maps` names the source already.

## Specs

`createTestMonitor()` of `@starci/monitor/testing` is a `Monitor` that remembers: `counted`, `observed`, `reported`, `scrape`. It throws on a value outside a list.
