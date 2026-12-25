// The ingest of customer installs (monitor-ingest.ts, infra/vps/monitor/ingest.yaml) rendered without a server: off by default; turned on, one
// gateway server per app that asks the app's verify URL and passes only the verified instance on (an extra_label to vmagent, a tenant to
// Alloy), Prometheus's remote-write receiver only with the metrics pipeline, the app's streams kept 30 days in Loki, one instance dashboard
// and three alert rules per app, and the logs safety net dropping obvious PII. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { gatewayConfig, INSTANCE_ID, loadIngestApps, logsPipeline, piiPattern } from "./monitor-ingest.js"
import { loadMonitorComponents, monitorDir, monitorImages, renderMonitor, selectComponents, SWARM_NAME_MAX, swarmConfigName } from "./monitor.js"
import { loadVpsPolicy, parseServer } from "./policy.js"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")
const policy = loadVpsPolicy(infraDir)
const components = loadMonitorComponents(policy, infraDir)
const dir = monitorDir(policy, infraDir)
const exampleFile = join(infraDir, "..", ".config.example", "vps", "server.example.yaml")
const server = parseServer(policy, { ...(parse(readFileSync(exampleFile, "utf8")) as Record<string, unknown>), ingress: { mode: "edge" } }, join(infraDir, "vps", "example.yaml"), join(infraDir, "vps"))
const INGEST = { ingest: true, "ingest-metrics": true, "ingest-logs": true }

const render = (toggles: Record<string, boolean> = {}): Readonly<Record<string, string>> => {
    const selected = selectComponents(components, toggles)
    return renderMonitor(policy, dir, components, selected, monitorImages(components, selected, infraDir), { target: { kind: "server", server }, alertBots: [] }).files
}

interface Service { command?: string[]; networks: string[]; image: string; configs?: { target: string }[] }
const servicesOf = (files: Readonly<Record<string, string>>): Partial<Record<string, Service>> => (parse(files["stack.yml"] ?? "") as { services: Partial<Record<string, Service>> }).services

void test("the ingest is off by default: no gateway, no pipeline, and Prometheus takes no remote write", () => {
    const files = render()
    const services = servicesOf(files)
    for (const name of ["ingest", "ingest-metrics", "ingest-logs"]) assert.equal(services[name], undefined, `${name} is off`)
    assert.equal(services.prometheus?.command?.includes("--web.enable-remote-write-receiver"), false)
    assert.equal(Object.keys(files).some((rel) => rel.startsWith("ingest/")), false)
    assert.throws(() => selectComponents(components, { "ingest-metrics": true }), /ingest-metrics needs ingest/)
})

void test("turned on: the gateway answers the app's host on the edge network, verifies, and hands only the verified instance on", () => {
    const files = render(INGEST)
    const services = servicesOf(files)
    const gateway = services.ingest
    assert.ok(gateway !== undefined)
    assert.deepEqual(gateway.networks, ["internal", "edge"])
    assert.match(gateway.image, /^nginx:1\.30\.9-alpine@sha256:[0-9a-f]{64}$/)
    assert.match(services["ingest-metrics"]?.image ?? "", /^victoriametrics\/vmagent:v1\.158\.0@sha256:[0-9a-f]{64}$/)
    assert.deepEqual(services["ingest-metrics"]?.networks, ["internal"], "the pipelines are reachable from the gateway only, never the edge")
    assert.deepEqual(services["ingest-logs"]?.networks, ["internal"])
    assert.ok(services.prometheus?.command?.includes("--web.enable-remote-write-receiver"), "the receiver runs with the metrics pipeline")
    assert.ok(services.prometheus?.command?.includes("--storage.tsdb.retention.time=30d"))
    const conf = files["ingest/nginx.conf"] ?? ""
    assert.match(conf, /server_name ingest\.monitor\.starci\.org;/)
    assert.match(conf, /set \$ingest_verify "https:\/\/license\.nivo\.vn\/monitor\/verify";/)
    assert.match(conf, /auth_request_set \$ingest_instance \$upstream_http_x_nivo_instance;/)
    assert.match(conf, /proxy_pass http:\/\/\$ingest_metrics\/api\/v1\/write\?extra_label=nivo_instance=\$ingest_id;/)
    assert.match(conf, /proxy_set_header X-Scope-OrgID nivo\.\$ingest_id;/)
    assert.match(conf, /proxy_set_header Authorization "";/, "the token never reaches a pipeline")
    assert.match(conf, /proxy_cache_valid 200 60s;/)
    assert.match(conf, /limit_req_zone \$http_authorization zone=nivo_logs:10m rate=2r\/s;/)
    assert.match(conf, /client_max_body_size 4m;/)
    assert.match(conf, /default_server;\n {4}location = \/healthz/)
    assert.equal(gateway.configs?.at(0)?.target, "/etc/nginx/nginx.conf")
})

void test("the logs pipeline drops the client's own label, sets it from the tenant, caps and scrubs; Loki keeps the app's streams 30 days", () => {
    const files = render(INGEST)
    const alloy = files["ingest/logs.alloy"] ?? ""
    assert.match(alloy, /listen_port {4}= 3500/)
    assert.match(alloy, /regex {2}= "nivo_instance"\n {4}action = "labeldrop"/)
    assert.match(alloy, /regex {9}= "nivo\[\.\]\(\[A-Za-z0-9_-\]\{1,64\}\)"\n {4}target_label {2}= "nivo_instance"/)
    assert.match(alloy, /by_label_name {7}= "nivo_instance"/)
    assert.match(alloy, /rate {16}= 500/)
    assert.ok(alloy.includes(piiPattern(monitorDir(policy, infraDir))))
    assert.match(alloy, /url = "http:\/\/starci-monitor_loki:3100\/loki\/api\/v1\/push"/)
    const loki = parse(files["loki.yaml"] ?? "") as { limits_config: { retention_period: string; retention_stream: { selector: string; period: string }[] } }
    assert.equal(loki.limits_config.retention_period, "168h", "the server's own logs keep 7 days")
    assert.deepEqual(loki.limits_config.retention_stream, [{ selector: '{nivo_instance=~".+"}', priority: 1, period: "720h" }])
    const noLogs = render({ ingest: true, "ingest-metrics": true })
    assert.equal(noLogs["ingest/logs.alloy"], undefined)
    assert.doesNotMatch(noLogs["ingest/nginx.conf"] ?? "", /loki\/api\/v1\/push/, "with logs off the gateway takes no log push")
    assert.doesNotMatch(noLogs["loki.yaml"] ?? "", /retention_stream/)
})

void test("each app gets its instance dashboard and its silent, crash-loop and disk alerts", () => {
    const files = render(INGEST)
    const board = JSON.parse(files["grafana/dashboards/nivo-instance.json"] ?? "{}") as { uid: string; templating: { list: { name: string; definition: string }[] }; panels: { title: string; targets: { expr: string }[] }[] }
    assert.equal(board.uid, "nivo-instance")
    assert.equal(board.templating.list.at(0)?.name, "instance")
    assert.equal(board.templating.list.at(0)?.definition, 'label_values(up{nivo_instance!=""}, nivo_instance)')
    assert.doesNotMatch(files["grafana/dashboards/nivo-instance.json"] ?? "", /__INGEST_/)
    for (const title of ["Targets up", "Pods ready", "CPU used", "Memory used", "Disk used", "API latency (p50, p95, p99)", "API error rate (5xx)", "Logs"]) assert.ok(board.panels.some((panel) => panel.title === title), title)
    const grafana = servicesOf(files).grafana
    assert.ok(grafana?.configs?.some((config) => config.target === "/etc/grafana/dashboards/nivo-instance.json"))
    const rules = (parse(files["alerts.yml"] ?? "") as { groups: { name: string; rules: { alert: string; expr: string; for: string; labels: Record<string, string> }[] }[] }).groups.find((group) => group.name === "ingest-nivo")?.rules ?? []
    assert.deepEqual(rules.map((rule) => rule.alert), ["IngestInstanceSilent", "IngestPodCrashLooping", "IngestDiskFull"])
    assert.match(rules[0]?.expr ?? "", /\[10m\]/)
    assert.match(rules[2]?.expr ?? "", /> 0\.85$/)
    assert.equal(rules[0]?.labels.stack, "ingest-nivo", "no alertStack: held behind the null receiver, Grafana only")
})

void test("the PII safety net drops an e-mail, a Bearer token, a JWT, a secret and a Vietnamese phone, and keeps an ordinary line", () => {
    const pattern = new RegExp(piiPattern(monitorDir(policy, infraDir)).replace("(?i)", ""), "i")
    for (const line of ["user me@example.com signed in", "Authorization: Bearer abcdefghijklmnop123", "jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.x", 'api_key="sk_live_1234567890"', "call 0912345678", "zalo +84912345678"])
        assert.match(line, pattern, line)
    for (const line of ["GET /api/orders/12345678901 200 12ms", "order 0.912345678 total", "worker started in 0123ms", "retry 3 of 5"]) assert.doesNotMatch(line, pattern, line)
})

void test("the registry refuses a second app on the same host, a verify URL that is no https, and a malformed instance never passes the gateway", () => {
    const scratch = mkdtempSync(join(tmpdir(), "ingest-"))
    try {
        const app = (host: string, label: string, verify = "https://license.example.vn/monitor/verify"): string =>
            `    host: ${host}\n    verify: ${verify}\n    header: X-Instance\n    label: ${label}\n    metrics: {rate: 1, burst: 1, body: 1m}\n    logs: {rate: 1, burst: 1, body: 1m, lines: 1, lineBurst: 1, retention: 24h}\n`
        writeFileSync(join(scratch, "ingest.yaml"), `schema: starci/monitor-ingest\napps:\n  one:\n${app("a.example.org", "one_instance")}  two:\n${app("a.example.org", "two_instance")}`)
        assert.throws(() => loadIngestApps(scratch), /share the host a\.example\.org/)
        writeFileSync(join(scratch, "ingest.yaml"), `schema: starci/monitor-ingest\napps:\n  one:\n${app("a.example.org", "one_instance", "http://license.example.vn/verify")}`)
        assert.throws(() => loadIngestApps(scratch), /an https URL/)
        writeFileSync(join(scratch, "ingest.yaml"), `schema: starci/monitor-ingest\napps:\n  one:\n${app("a.example.org", "one_instance", 'https://x.vn/a";b')}`)
        assert.throws(() => loadIngestApps(scratch), /an https URL/)
        writeFileSync(join(scratch, "ingest.yaml"), `schema: starci/monitor-ingest\napps:\n  one:\n${app("a.example.org", "one_instance")}  two:\n${app("b.example.org", "two_instance")}`)
        const apps = loadIngestApps(scratch)
        const conf = gatewayConfig(apps, "s", { metrics: true, logs: true })
        assert.equal((conf.match(/^ {4}server_name /gm) ?? []).length, 2)
        assert.match(conf, /proxy_cache_key "two\|\$ingest_signal\|\$http_authorization";/)
        const alloy = logsPipeline(apps, "s")
        assert.match(alloy, /forward_to = \[loki\.relabel\.one\.receiver, loki\.relabel\.two\.receiver\]/)
    } finally {
        rmSync(scratch, { recursive: true, force: true })
    }
    for (const id of ["inst-a", "A_1", "x".repeat(64)]) assert.match(id, INSTANCE_ID)
    for (const id of ["", "bad id!", "a.b", "x".repeat(65), "a/b"]) assert.doesNotMatch(id, INSTANCE_ID)
})

void test("every config of the rendered stack has a swarm name of at most 64 characters (the daemon refuses a longer one at deploy)", () => {
    const stack = parse(render(INGEST)["stack.yml"] ?? "") as { configs: Record<string, { name: string }> }
    for (const config of Object.values(stack.configs)) assert.ok(config.name.length <= SWARM_NAME_MAX, `${config.name} is ${String(config.name.length)} characters`)
    assert.ok(Object.values(stack.configs).some((config) => config.name.startsWith("starci_monitor_grafana_dashboards_nivo_instance") && config.name.length === SWARM_NAME_MAX))
    assert.equal(swarmConfigName("starci_monitor_grafana_dashboards_deployments_json", "54496cba5d22"), "starci_monitor_grafana_dashboards_deployments_json_54496cba5d22", "a name that fits is unchanged")
})

void test("the read-only gateway gets its two writable folders as swarm tmpfs mounts (swarm ignores the short tmpfs key)", () => {
    const stack = parse(render(INGEST)["stack.yml"] ?? "") as { services: Record<string, { read_only?: boolean; tmpfs?: unknown; volumes?: unknown[] }> }
    const gateway = stack.services.ingest
    assert.equal(gateway?.read_only, true)
    assert.equal(gateway.tmpfs, undefined)
    assert.deepEqual(
        gateway.volumes?.map((volume) => (volume as { type: string; target: string }).target),
        ["/tmp", "/var/cache/nginx"],
    )
})

void test("a verify door that answers neither 200 nor 401/403 gives the pushes a 503 with Retry-After, unless the token's last answer is cached", () => {
    const conf = render(INGEST)["ingest/nginx.conf"] ?? ""
    // both push locations hand auth_request's 500 (a 404, a 5xx, a timeout of the verify door) to the 503 location
    assert.equal((conf.match(/auth_request \/_verify\/(?:metrics|logs);\n {6}error_page 500 = @verify_down;/g) ?? []).length, 2)
    assert.match(conf, /location @verify_down \{\n {6}add_header Retry-After 30 always;\n {6}return 503 "[^"]*";\n {4}\}/)
    // a cached answer (an expired 200 is kept until the cache's inactive=10m) still decides while the door is lost, failing or slow
    assert.match(conf, /proxy_cache_use_stale error timeout updating http_404 http_429 http_500 http_502 http_503 http_504;/)
    assert.match(conf, /proxy_cache_valid 200 60s;\n {6}proxy_cache_valid 401 403 10s;\n/, "an unexpected status is never cached")
})

void test("the logs keep their clients' timestamps, and Loki takes them inside sane bounds: a day back, 10 minutes ahead, 30 minutes out of order", () => {
    const files = render(INGEST)
    assert.match(files["ingest/logs.alloy"] ?? "", /loki\.source\.api "ingest" \{\n(?:.*\n)*? {2}use_incoming_timestamp = true\n/)
    const loki = parse(files["loki.yaml"] ?? "") as { limits_config: Record<string, unknown>; ingester?: Record<string, unknown> }
    assert.equal(loki.limits_config.unordered_writes, true)
    assert.equal(loki.limits_config.reject_old_samples, true)
    assert.equal(loki.limits_config.reject_old_samples_max_age, "24h")
    assert.equal(loki.limits_config.creation_grace_period, "10m")
    assert.equal(loki.ingester?.max_chunk_age, "1h", "out-of-order lines are taken up to max_chunk_age/2 = 30m, Prometheus's window")
    assert.match(files["prometheus.yml"] ?? "", /out_of_order_time_window: 30m/)
    const noLogs = parse(render({ ingest: true, "ingest-metrics": true })["loki.yaml"] ?? "") as { limits_config: Record<string, unknown>; ingester?: unknown }
    assert.equal(noLogs.limits_config.reject_old_samples_max_age, "168h", "without the logs ingest the server's own logs keep their week")
    assert.equal(noLogs.ingester, undefined)
})
