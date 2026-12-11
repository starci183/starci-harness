import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse, stringify } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"

/**
 * The ingest of the shared monitor (contexts/project/monitoring.md "Ingest from customer installs"): the installs of a registered app
 * (ops/vps/monitor/ingest.yaml) push their own metrics (Prometheus remote write) and logs (Loki push) to one public name, and every series and
 * stream they push is stored under the instance id the app's own verify URL answered for the push's Bearer token, never a value the client sent.
 *
 * Three components of the monitoring stack (components.yaml), each its own toggle:
 * - `ingest`, nginx: the only public door. Each push asks its app's verify URL through `auth_request` (the answer cached per token and signal:
 *   200 for 60s, 401/403 for 10s, a stale 200 served while the verify URL is down), checks the instance id's shape, caps each token's request
 *   rate and body, and passes the verified id on: to ingest-metrics as `extra_label=<label>=<id>`, to ingest-logs as `X-Scope-OrgID: <app>.<id>`.
 *   The client's own Authorization, X-Scope-OrgID and query string never reach a pipeline.
 * - `ingest-metrics`, vmagent: appends the verified label and writes on to Prometheus's remote-write receiver (turned on only with it), with a
 *   queue on its volume. A series the client sent with the label already carries it twice and Prometheus refuses it as a duplicate label: the
 *   client's value is never stored.
 * - `ingest-logs`, Alloy: `loki.source.api` reads the gateway's tenant, one pipeline per app drops the client's own label, sets it from the
 *   tenant, keeps only that app's tenants, caps each instance's lines per second, drops a line that still holds an obvious token, e-mail or phone
 *   number (the install scrubs first; this is the safety net), and pushes to Loki, where the app's streams keep their own retention.
 *
 * Verified against the pinned images on a local docker network on 2026-12-11 (a spoofed label, an unknown token, a bad id, a wrong host, a
 * second app's tenant, PII lines and a flood). Nothing here reaches a server.
 */

/** The shape of an instance id: what the gateway accepts from a verify answer, and what a tenant `<app>.<id>` can carry unambiguously. */
export const INSTANCE_ID = /^[A-Za-z0-9_-]{1,64}$/

/** The port the gateway listens on (the host file's edge forwards the app's name to `<stack>_ingest:8080`). */
export const INGEST_PORT = 8080
/** The port of ingest-metrics (vmagent) and of ingest-logs' Loki push listener (Alloy loki.source.api). */
export const INGEST_METRICS_PORT = 8429
export const INGEST_LOGS_PORT = 3500
/** The Retry-After seconds of the gateway's 503 when an app's verify door answers neither 200 nor 401/403 and no cached answer is left. */
export const VERIFY_RETRY_SECONDS = 30
/** The oldest client timestamp Loki takes from the ingest: an install's backlog after a day-long outage still lands. */
export const LOGS_MAX_AGE = "24h"
/** Loki's chunk age with the ingest: out-of-order lines are taken up to half of it (30m) behind a stream's newest line. */
export const LOGS_CHUNK_AGE = "1h"

/**
 * The lines the logs pipeline drops as a safety net, case-insensitive (RE2): an e-mail address, a Bearer token, a JWT, a `key: value` secret,
 * a Vietnamese phone number (+84 / 84 / 0 then 9 digits of a mobile range). The install's own scrub runs first, on the customer's server.
 */
export const PII_PATTERN = String.raw`(?i)([a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}|bearer\s+[a-z0-9._~+/=-]{12,}|eyJ[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}|(api[_-]?key|secret|passw(or)?d|token)["']?\s*[:=]\s*["']?[^\s"']{8,}|(^|[^0-9])(\+?84|0)[35789][0-9]{8}([^0-9]|$))`

const SIZE = /^[1-9][0-9]*[km]$/
const signal = z.strictObject({ rate: z.number().int().min(1).max(1000), burst: z.number().int().min(0).max(10_000), body: z.string().regex(SIZE, "a size in k or m (4m)") })
const appSchema = z.strictObject({
    host: z.string().regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/, "a host name"),
    // an https URL with nothing nginx would read as syntax (quotes, $, ;, braces, spaces)
    verify: z.string().regex(/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?\/[A-Za-z0-9._~/-]*$/, "an https URL"),
    header: z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,62}$/, "an HTTP header name"),
    label: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/, "a Prometheus label name"),
    alertStack: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,62}$/).optional(),
    metrics: signal,
    logs: signal.extend({ lines: z.number().int().min(1).max(100_000), lineBurst: z.number().int().min(1).max(1_000_000), retention: z.string().regex(/^[1-9][0-9]*h$/, "hours: 720h") }),
})
const fileSchema = z.strictObject({ schema: z.literal("starci/monitor-ingest@1"), apps: z.record(z.string().regex(/^[a-z][a-z0-9]{0,30}$/, "a short app id: letters and digits"), appSchema) })

/** One registered app of the ingest. */
export type IngestApp = z.infer<typeof appSchema> & { readonly id: string }

/** Reads and checks ops/vps/monitor/ingest.yaml (beside components.yaml): every app, a host and a label used once. */
export const loadIngestApps = (dir: string): IngestApp[] => {
    const file = join(dir, "ingest.yaml")
    if (!existsSync(file)) throw new Refusal("OPS_INVALID", `the ingest runs but ${file} registers no app`)
    const parsed = fileSchema.safeParse(parse(readFileSync(file, "utf8")))
    if (!parsed.success) throw new Refusal("OPS_INVALID", `${file} is invalid: ${z.prettifyError(parsed.error)}`)
    const apps = Object.entries(parsed.data.apps).map(([id, app]) => ({ ...app, id }))
    for (const key of ["host", "label"] as const) {
        const seen = new Set<string>()
        for (const app of apps) {
            if (seen.has(app[key])) throw new Refusal("OPS_INVALID", `${file}: two apps share the ${key} ${app[key]}; each app has its own`)
            seen.add(app[key])
        }
    }
    if (apps.length === 0) throw new Refusal("OPS_INVALID", `${file} registers no app`)
    return apps
}

/** What the ingest adds to the rendered stack. */
export interface IngestRender {
    /** The registered apps (none while the gateway is off). */
    readonly apps: readonly IngestApp[]
    /** Files of the stack: the gateway's nginx.conf, the logs pipeline, one instance dashboard per app. */
    readonly files: Readonly<Record<string, string>>
    /** The dashboards among them, mounted into Grafana. */
    readonly dashboards: readonly string[]
    /** The alert groups Prometheus adds (with ingest-metrics on). */
    readonly alerts: readonly unknown[]
}

/** The gateway's nginx.conf: one server per app on its host, a 404 for any other name, the verify subrequests cached. */
export const gatewayConfig = (apps: readonly IngestApp[], stack: string, pipelines: { readonly metrics: boolean; readonly logs: boolean }): string => {
    const lines = [
        "# Written by `starci vps monitor up` (cli/src/harness/vps/monitor-ingest.ts) from ops/vps/monitor/ingest.yaml: the ingest gateway.",
        "worker_processes 1;",
        "pid /tmp/nginx.pid;",
        "events { worker_connections 1024; }",
        "http {",
        "  server_tokens off;",
        "  client_body_temp_path /tmp/body;",
        "  proxy_temp_path /tmp/proxy;",
        // a push is held in memory up to 1m before it is buffered to the tmpfs
        "  client_body_buffer_size 1m;",
        // the embedded DNS of the swarm: the in-stack names and each verify host, read at request time (a verify host down at start stops nothing)
        "  resolver 127.0.0.11 valid=30s ipv6=off;",
        "  resolver_timeout 3s;",
        "  log_format ingest '$time_iso8601 $host $request_method $uri $status $ingest_instance $request_length $request_time';",
        "  map $status $ingest_log { ~^2 0; default 1; }",
        "  access_log /dev/stdout ingest if=$ingest_log;",
        "  error_log /dev/stderr warn;",
        "  proxy_cache_path /var/cache/nginx/verify levels=1:2 keys_zone=verify:10m max_size=64m inactive=10m use_temp_path=off;",
        "  limit_req_status 429;",
        // the instance id the verify answer named, set after auth_request; a missing or malformed one sends the push to the refusal server
        `  map $ingest_instance $ingest_ok { "~${INSTANCE_ID.source}" 1; default 0; }`,
        `  map $ingest_ok $ingest_metrics { 1 "${stack}_ingest-metrics:${String(INGEST_METRICS_PORT)}"; default "127.0.0.1:8081"; }`,
        // only a valid id is ever written into a URI or a header; a refused push carries none
        "  map $ingest_ok $ingest_id { 1 $ingest_instance; default refused; }",
        `  map $ingest_ok $ingest_logs { 1 "${stack}_ingest-logs:${String(INGEST_LOGS_PORT)}"; default "127.0.0.1:8081"; }`,
        "  server { listen 127.0.0.1:8081; location / { return 403 \"the verify answer named no valid instance\\n\"; } }",
        "  server {",
        `    listen ${String(INGEST_PORT)} default_server;`,
        "    location = /healthz { access_log off; return 200 \"ok\\n\"; }",
        "    location / { return 404; }",
        "  }",
    ]
    for (const app of apps) {
        const header = `$upstream_http_${app.header.toLowerCase().replaceAll("-", "_")}`
        lines.push(`  limit_req_zone $http_authorization zone=${app.id}_metrics:10m rate=${String(app.metrics.rate)}r/s;`, `  limit_req_zone $http_authorization zone=${app.id}_logs:10m rate=${String(app.logs.rate)}r/s;`)
        lines.push("  server {", `    listen ${String(INGEST_PORT)};`, `    server_name ${app.host};`)
        if (pipelines.metrics)
            lines.push(
                "    location = /api/v1/write {",
                `      client_max_body_size ${app.metrics.body};`,
                `      limit_req zone=${app.id}_metrics burst=${String(app.metrics.burst)} nodelay;`,
                "      auth_request /_verify/metrics;",
                "      error_page 500 = @verify_down;",
                `      auth_request_set $ingest_instance ${header};`,
                '      proxy_set_header Authorization "";',
                '      proxy_set_header X-Scope-OrgID "";',
                // a variable proxy_pass with a URI replaces the request's URI and query whole: the client's own extra_label never passes
                `      proxy_pass http://$ingest_metrics/api/v1/write?extra_label=${app.label}=$ingest_id;`,
                "    }",
            )
        if (pipelines.logs)
            lines.push(
                "    location = /loki/api/v1/push {",
                `      client_max_body_size ${app.logs.body};`,
                `      limit_req zone=${app.id}_logs burst=${String(app.logs.burst)} nodelay;`,
                "      auth_request /_verify/logs;",
                "      error_page 500 = @verify_down;",
                `      auth_request_set $ingest_instance ${header};`,
                '      proxy_set_header Authorization "";',
                `      proxy_set_header X-Scope-OrgID ${app.id}.$ingest_id;`,
                "      proxy_pass http://$ingest_logs/loki/api/v1/push;",
                "    }",
            )
        lines.push(
            "    location ~ ^/_verify/(metrics|logs)$ {",
            "      internal;",
            "      set $ingest_signal $1;",
            `      set $ingest_verify "${app.verify}";`,
            "      proxy_pass $ingest_verify;",
            "      proxy_method GET;",
            "      proxy_pass_request_body off;",
            '      proxy_set_header Content-Length "";',
            // the app's verify sees the signal and the path, so it can refuse one signal of an instance (logs turned off) and keep the other
            "      proxy_set_header X-Ingest-Signal $ingest_signal;",
            "      proxy_set_header X-Original-URI $request_uri;",
            '      proxy_set_header X-Scope-OrgID "";',
            `      proxy_set_header ${app.header} "";`,
            "      proxy_ssl_server_name on;",
            "      proxy_ssl_verify on;",
            "      proxy_ssl_verify_depth 4;",
            "      proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;",
            "      proxy_cache verify;",
            `      proxy_cache_key "${app.id}|$ingest_signal|$http_authorization";`,
            "      proxy_cache_valid 200 60s;",
            "      proxy_cache_valid 401 403 10s;",
            // a verify door down, lost or slow: a token's last answer (an expired 200 is kept until inactive=10m) still decides its pushes
            "      proxy_cache_use_stale error timeout updating http_404 http_429 http_500 http_502 http_503 http_504;",
            "      proxy_cache_lock on;",
            "      proxy_ignore_headers Cache-Control Expires Set-Cookie Vary;",
            "      proxy_connect_timeout 3s;",
            "      proxy_read_timeout 5s;",
            "    }",
            // auth_request turns a verify answer other than 2xx/401/403 (a 404, a 5xx, a timeout, a host that does not resolve) with no
            // cached answer to fall back on into a 500: the pushes get a 503 with Retry-After instead, which vmagent, Prometheus and Alloy retry
            "    location @verify_down {",
            `      add_header Retry-After ${String(VERIFY_RETRY_SECONDS)} always;`,
            '      return 503 "the verify door did not answer, retry later\\n";',
            "    }",
            "    location / { return 404; }",
            "  }",
        )
    }
    lines.push("}")
    return `${lines.join("\n")}\n`
}

/** The logs pipeline: the gateway's Loki pushes, one pipeline per app (its tenant made its label, its lines capped and scrubbed), to Loki. */
export const logsPipeline = (apps: readonly IngestApp[], stack: string): string => {
    const lines = [
        "// Written by `starci vps monitor up` (cli/src/harness/vps/monitor-ingest.ts) from ops/vps/monitor/ingest.yaml: the logs of the",
        "// installs, pushed through the ingest gateway with X-Scope-OrgID <app>.<instance>, one pipeline per app, to the stack's Loki.",
        'loki.source.api "ingest" {',
        "  http {",
        '    listen_address = "0.0.0.0"',
        `    listen_port    = ${String(INGEST_LOGS_PORT)}`,
        "  }",
        // the client's own line timestamps are kept (Loki judges them: lokiWithIngest's out-of-order window, old-sample and future limits)
        "  use_incoming_timestamp = true",
        `  forward_to = [${apps.map((app) => `loki.relabel.${app.id}.receiver`).join(", ")}]`,
        "}",
    ]
    for (const app of apps) {
        lines.push(
            `loki.relabel "${app.id}" {`,
            `  forward_to = [loki.process.${app.id}.receiver]`,
            "  rule {",
            `    regex  = "${app.label}"`,
            '    action = "labeldrop"',
            "  }",
            "  rule {",
            '    source_labels = ["__tenant_id__"]',
            `    regex         = "${app.id}[.]([A-Za-z0-9_-]{1,64})"`,
            `    target_label  = "${app.label}"`,
            "  }",
            "  rule {",
            `    source_labels = ["${app.label}"]`,
            '    regex         = ".+"',
            '    action        = "keep"',
            "  }",
            "  rule {",
            '    regex  = "__tenant_id__"',
            '    action = "labeldrop"',
            "  }",
            "}",
            `loki.process "${app.id}" {`,
            "  forward_to = [loki.write.loki.receiver]",
            "  stage.limit {",
            `    rate                = ${String(app.logs.lines)}`,
            `    burst               = ${String(app.logs.lineBurst)}`,
            `    by_label_name       = "${app.label}"`,
            "    max_distinct_labels = 100000",
            "    drop                = true",
            "  }",
            "  stage.drop {",
            `    expression          = \`${PII_PATTERN}\``,
            '    drop_counter_reason = "pii"',
            "  }",
            "}",
        )
    }
    lines.push('loki.write "loki" {', "  endpoint {", `    url = "http://${stack}_loki:3100/loki/api/v1/push"`, "  }", "}")
    return `${lines.join("\n")}\n`
}

/** Loki's config with the apps' streams kept for their own retention, and room for their pushes. */
export const lokiWithIngest = (text: string, apps: readonly IngestApp[]): string => {
    const header = text.split("\n").filter((line) => line.startsWith("#")).join("\n")
    const config = parse(text) as { limits_config?: Record<string, unknown>; ingester?: Record<string, unknown> }
    const limits = config.limits_config ?? {}
    config.limits_config = {
        ...limits,
        // the pushes carry their clients' own timestamps (logsPipeline use_incoming_timestamp): a line more than a day old, or more than
        // 10 minutes ahead of the server's clock, is refused; inside a stream Loki takes out-of-order lines up to max_chunk_age/2 behind its
        // newest line, 30 minutes, the window Prometheus keeps for the metrics (prometheus.yml out_of_order_time_window)
        unordered_writes: true,
        reject_old_samples: true,
        reject_old_samples_max_age: LOGS_MAX_AGE,
        creation_grace_period: "10m",
        retention_stream: [...((limits.retention_stream as unknown[] | undefined) ?? []), ...apps.map((app) => ({ selector: `{${app.label}=~".+"}`, priority: 1, period: app.logs.retention }))],
    }
    config.ingester = { ...config.ingester, max_chunk_age: LOGS_CHUNK_AGE }
    return `${header}\n${stringify(config, { lineWidth: 0 })}`
}

/** The alert rules of each app's instances: silent for 10 minutes, a pod in a crash loop, a disk over 85% full. */
export const ingestAlerts = (apps: readonly IngestApp[]): unknown[] =>
    apps.map((app) => {
        const label = app.label
        const labels = { severity: "warning", app: app.id, ...(app.alertStack === undefined ? { stack: `ingest-${app.id}` } : { stack: app.alertStack }) }
        return {
            name: `ingest-${app.id}`,
            rules: [
                {
                    alert: "IngestInstanceSilent",
                    // seen in the last day, no `up` sample in the last 10 minutes: its install stopped pushing (or lost its token)
                    expr: `group by (${label}) (max_over_time(up{${label}!=""}[1d])) unless group by (${label}) (max_over_time(up{${label}!=""}[10m]))`,
                    for: "1m",
                    labels,
                    annotations: { summary: `${app.id} instance {{ $labels.${label} }} has pushed no metric for 10 minutes`, threshold: "no up sample for 10m" },
                },
                {
                    alert: "IngestPodCrashLooping",
                    expr: `max by (${label}, namespace, pod) (kube_pod_container_status_waiting_reason{reason="CrashLoopBackOff", ${label}!=""}) > 0 or sum by (${label}, namespace, pod) (increase(kube_pod_container_status_restarts_total{${label}!=""}[15m])) > 3`,
                    for: "5m",
                    labels,
                    annotations: { summary: `${app.id} instance {{ $labels.${label} }}: pod {{ $labels.namespace }}/{{ $labels.pod }} is crash-looping`, threshold: "CrashLoopBackOff or 3 restarts in 15m, for 5m" },
                },
                {
                    alert: "IngestDiskFull",
                    expr: `max by (${label}, mountpoint) (1 - node_filesystem_avail_bytes{fstype!~"tmpfs|overlay|squashfs|ramfs", ${label}!=""} / node_filesystem_size_bytes{fstype!~"tmpfs|overlay|squashfs|ramfs", ${label}!=""}) > 0.85`,
                    for: "10m",
                    labels,
                    annotations: { summary: `${app.id} instance {{ $labels.${label} }}: {{ $labels.mountpoint }} is {{ $value | humanizePercentage }} full`, threshold: "85% used for 10m" },
                },
            ],
        }
    })

/** The token of the instance dashboard template the app's label replaces (the template's other `{{...}}` are Grafana's own legends). */
const LABEL_TOKEN = /__INGEST_LABEL__/g
const APP_TOKEN = /__INGEST_APP__/g

/** One instance dashboard per app from grafana/dashboards/ingest-instance.json: uid and title `<app>-instance`, its variable `instance`. */
export const instanceDashboard = (template: string, app: IngestApp): string => template.replace(LABEL_TOKEN, app.label).replace(APP_TOKEN, app.id)

/** Renders what the ingest adds, given which of its components run. */
export const renderIngest = (dir: string, stack: string, on: (name: string) => boolean): IngestRender => {
    if (!on("ingest")) return { apps: [], files: {}, dashboards: [], alerts: [] }
    const apps = loadIngestApps(dir)
    const metrics = on("ingest-metrics")
    const logs = on("ingest-logs")
    const files: Record<string, string> = { "ingest/nginx.conf": gatewayConfig(apps, stack, { metrics, logs }) }
    if (logs) files["ingest/logs.alloy"] = logsPipeline(apps, stack)
    const dashboards: string[] = []
    if (metrics && on("grafana")) {
        const template = readFileSync(join(dir, "grafana", "dashboards", "ingest-instance.json"), "utf8")
        for (const app of apps) {
            const rel = `grafana/dashboards/${app.id}-instance.json`
            files[rel] = instanceDashboard(template, app)
            dashboards.push(rel)
        }
    }
    return { apps, files, dashboards, alerts: metrics ? ingestAlerts(apps) : [] }
}
